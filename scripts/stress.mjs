// Mede as views no Obsidian real com bases grandes e muito aninhadas (dados em Vault/_stress/, apagada no fim).
// Uso: npm run build && npm run stress [-- 500 2000 5000]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { runInApp } from "./obsidian.mjs";

const DIR = "_stress";
const VIEWS = ["table", "kanban", "tree", "calendar", "gantt", "dashboard"];
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (!sizes.length) sizes.push(500, 2000, 5000);
const MAX_DEPTH = 12;

/** Determinístico: ~1 projeto a cada 40 itens, atividades, itens soltos e ramos com até MAX_DEPTH níveis. */
function generate(n) {
  let x = 20261218;
  const rnd = (k) => (x = (x * 16807) % 2147483647) % k;
  const pick = (list) => list[rnd(list.length)];
  const pad = (v) => String(v).padStart(2, "0");
  const items = [];
  let deepest = 0;
  const add = (type, parent, depth) => {
    const month = rnd(12);
    const day = `${month < 6 ? 2026 : 2027}-${pad(month < 6 ? month + 7 : month - 5)}-${pad(1 + rnd(20))}`;
    const end = `${day.slice(0, 8)}${pad(Number(day.slice(8)) + rnd(8))}`;
    const dated = type === "meeting" || rnd(5) > 0;
    const id = `${{ project: "prj", activity: "act", meeting: "mtg", task: "tsk" }[type]}-s${items.length}`;
    items.push({
      id, type, parent_id: parent, title: `${type} ${items.length} com um nome de tamanho comum`,
      status: type === "project" ? "doing" : pick(["todo", "todo", "doing", "blocked", "done"]),
      start: !dated ? null : type === "meeting" ? `${day}T09:00` : day, end: !dated ? null : type === "meeting" ? `${day}T10:00` : end,
      note: null, event_id: null, created: "2026-07-01T10:00:00", updated: "2026-07-01T10:00:00", deleted: false,
    });
    deepest = Math.max(deepest, depth);
    return { id, depth };
  };
  while (items.length < n) {
    const project = add("project", null, 0);
    const pool = [project];
    for (let i = 0; i < 3; i++) pool.push(add("activity", project.id, 1));
    for (let i = 0; i < 35 && items.length < n; i++) {
      // metade das vezes continua do último: é o que cria os ramos fundos
      const last = pool[pool.length - 1];
      const under = rnd(2) && last.depth < MAX_DEPTH ? last : pick(pool.filter((p) => p.depth < MAX_DEPTH));
      pool.push(add(rnd(8) ? "task" : "meeting", under.id, under.depth + 1));
    }
    if (items.length < n) add("task", null, 0);
  }
  return { items, deepest, projects: items.filter((i) => i.type === "project").length };
}

mkdirSync(`Vault/${DIR}`, { recursive: true });
for (const v of VIEWS) writeFileSync(`Vault/${DIR}/${v}.md`, `\`\`\`items\nview: ${v}\nscope: all\n${v === "table" ? "columns: [title, type, status, start, end]\n" : ""}\`\`\`\n`);

writeFileSync(`Vault/${DIR}/base.base`, "views:\n" + ["table", "gantt", "calendar"].map((t) => `  - type: work-items-${t}\n    name: ${t}\n    order: [note.title, note.status, note.start]\n`).join(""));

async function inApp(DIR, VIEWS) {
  const app = window.app;
  const plugin = app.plugins.plugins["work-items"];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, fn, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) {
      const v = await fn();
      if (v) return v;
    }
    throw new Error(`não aconteceu: ${what}`);
  };
  /** Aponta o plugin para outra pasta de dados. */
  const useData = async (folder) => {
    await plugin.store.flush();
    plugin.dataFolder = folder;
    plugin.openStore();
    await plugin.ready;
    plugin.emitChange();
  };
  const folder = plugin.dataFolder;
  const back = app.workspace.activeLeaf;
  const out = [];
  let leaf = null;
  try {
    plugin.saveData = async () => {};
    const t0 = performance.now();
    await useData(DIR);
    out.push({ what: "abrir a base", ms: performance.now() - t0 });
    leaf = app.workspace.getLeaf("tab");
    app.workspace.setActiveLeaf(leaf, { focus: true });
    for (const v of VIEWS) {
      const file = await until(v, () => app.vault.getFileByPath(`${DIR}/${v}.md`));
      await leaf.openFile(file, { state: { mode: "preview" } });
      const root = await until(v, () => leaf.view.containerEl.querySelector(`.markdown-preview-view .wi-view-${v}`));
      const block = [...plugin.mounted].find((m) => m.containerEl === root);
      const measure = () => {
        let best = null;
        for (let i = 0; i < 2; i++) {
          const a = performance.now();
          block.render();
          const b = performance.now();
          void root.offsetHeight;
          const c = performance.now();
          if (!best || c - a < best.ms) best = { ms: c - a, js: b - a, layout: c - b };
        }
        return { ...best, nodes: root.querySelectorAll("*").length };
      };
      out.push({ what: v, ...measure() });
      if (v === "table") {
        // o clique do usuário até a tela mudar: gravação em memória, espera de 50 ms e redesenho
        const id = root.querySelector("tr[data-id]").dataset.id;
        const old = root.querySelector("tr[data-id]");
        const a = performance.now();
        plugin.store.update(id, { status: "blocked" });
        const mem = performance.now() - a;
        await until("redesenho", () => !old.isConnected);
        void root.offsetHeight;
        out.push({ what: "table: mudar um status", ms: performance.now() - a, js: mem });
        root.querySelector(".wi-toggle-all")?.click();
        await sleep(50);
        out.push({ what: "table: tudo recolhido", ...measure() });
      }
    }
    // no Bases: refazer tudo e, depois, um passo de rolagem
    await leaf.openFile(await until("base", () => app.vault.getFileByPath(`${DIR}/base.base`)));
    for (const v of ["table", "gantt"]) {
      const c = leaf.view.controller;
      c.selectView(v);
      const view = await until(`base ${v}`, () => c.view?.type === `work-items-${v}` && c.view.rows.length && c.view);
      const best = (run) => {
        let ms = Infinity;
        for (let i = 0; i < 3; i++) {
          const a = performance.now();
          run(i);
          void view.scrollEl.offsetHeight;
          ms = Math.min(ms, performance.now() - a);
        }
        return ms;
      };
      out.push({ what: `base ${v}`, ms: best(() => c.notifyView()), nodes: leaf.view.containerEl.querySelectorAll("*").length });
      out.push({
        what: `base ${v}: rolar`,
        ms: best((i) => {
          view.scrollEl.scrollTop = 1000 * (i + 1);
          view.updateVirtualDisplay();
        }),
      });
    }
    leaf.view.controller.selectView("calendar");
    const cal = await until("base calendar", () => leaf.view.containerEl.querySelector(".wi-cal-scroll :is(.wi-cal-bar, .wi-cal-plan)")?.closest(".wi-cal-scroll"));
    const row = cal.querySelector(".wi-cal-week").offsetHeight;
    // o pior de cada tipo de passo: é o que se sente ao rolar
    const worst = (weeks) => {
      let ms = 0;
      for (let i = 0; i < 12; i++) {
        const a = performance.now();
        cal.scrollTop += row * weeks;
        cal.dispatchEvent(new Event("scroll"));
        void cal.offsetHeight;
        ms = Math.max(ms, performance.now() - a);
      }
      return ms;
    };
    out.push({ what: "base calendar: 1 semana", ms: worst(1), nodes: cal.querySelectorAll("*").length });
    out.push({ what: "base calendar: 1 tela", ms: worst(-5) });
    const c = leaf.view.controller;
    c.viewContainerEl.querySelector(".wi-cal-today").click(); // a rolagem parou anos atrás, onde não há nada
    await sleep(100);
    for (const [mode, sel] of [["week", ".wi-time-day"], ["year", ".wi-year"], ["list", ".wi-list"]]) {
      c.viewContainerEl.querySelector(`.wi-cal-modes [data-mode="${mode}"]`).click();
      await until(`modo ${mode}`, () => c.viewContainerEl.querySelector(sel));
      const block = [...plugin.mounted].find((m) => c.viewContainerEl.contains(m.containerEl));
      let ms = Infinity;
      for (let i = 0; i < 3; i++) {
        const a = performance.now();
        block.render();
        void block.containerEl.offsetHeight;
        ms = Math.min(ms, performance.now() - a);
      }
      out.push({ what: `base calendar: ${mode}`, ms, nodes: block.containerEl.querySelectorAll("*").length });
    }
    // o modo fica gravado na base, e o próximo tamanho a reabre
    c.viewContainerEl.querySelector('.wi-cal-modes [data-mode="month"]').click();
    await until("de volta ao mês", () => c.viewContainerEl.querySelector(".wi-cal-scroll"));
  } catch (e) {
    out.push({ what: `ERRO ${e?.message ?? e}`, ms: 0 });
  } finally {
    leaf?.detach();
    if (back) app.workspace.setActiveLeaf(back);
    await plugin.store.flush();
    await useData(folder);
    delete plugin.saveData;
  }
  return out;
}

const n0 = (v) => (v === undefined ? "" : String(Math.round(v)));
for (const n of sizes) {
  const { items, deepest, projects } = generate(n);
  writeFileSync(`Vault/${DIR}/items.jsonl`, items.map((i) => JSON.stringify(i)).join("\n") + "\n");
  console.log(`\n${n} itens, ${projects} projetos, até ${deepest} subníveis`);
  console.log(`${"".padEnd(26)}${"total ms".padStart(9)}${"js".padStart(8)}${"layout".padStart(8)}${"elementos".padStart(11)}`);
  for (const r of await runInApp(inApp, [DIR, VIEWS], 60))
    console.log(`${r.what.padEnd(26)}${n0(r.ms).padStart(9)}${n0(r.js).padStart(8)}${n0(r.layout).padStart(8)}${n0(r.nodes).padStart(11)}`);
}
rmSync(`Vault/${DIR}`, { recursive: true, force: true });
