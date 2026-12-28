// Smoke das views no Obsidian real (o app precisa estar aberto com o vault Vault/).
// Usa dados próprios em Vault/_smoke/: a pasta de dados e as configurações do usuário não são alteradas.
// Uso: npm run build && npm run smoke
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { runInApp } from "./obsidian.mjs";

const DIR = "_smoke";
const VIEWS = ["table", "kanban", "tree", "calendar", "gantt"];
const PROJECT = "prj-pesquisa-de-usabilidade-app";

// ---------- dados ----------
mkdirSync(`Vault/${DIR}`, { recursive: true });
const sample = readFileSync("samples/items.jsonl", "utf8").trim().split("\n").map((l) => JSON.stringify({ ...JSON.parse(l), note: null }));
const extra = (id, parent_id) => JSON.stringify({ id, type: "task", parent_id, title: id, status: "todo", start: null, end: null, tags: [], note: null, event_id: null, created: "2026-12-01T10:00:00", updated: "2026-12-01T10:00:00", deleted: false });
writeFileSync(`Vault/${DIR}/items.jsonl`, [...sample, extra("tsk-ciclo-a", "tsk-ciclo-b"), extra("tsk-ciclo-b", "tsk-ciclo-a")].join("\n") + "\n");
for (const v of VIEWS) writeFileSync(`Vault/${DIR}/${v}.md`, `\`\`\`items\nview: ${v}\nscope: ${v === "table" ? "all" : PROJECT}\n\`\`\`\n`);
writeFileSync(`Vault/${DIR}/Projeto smoke.md`, "Texto que não pode mudar.\n");

// ---------- roda dentro do Obsidian ----------
async function inApp(DIR, VIEWS, PROJECT) {
  const app = window.app;
  const plugin = app.plugins.plugins["work-items"];
  const results = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, fn, ms = 4000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) {
      const v = await fn();
      if (v) return v;
    }
    throw new Error(`não aconteceu: ${what}`);
  };
  const assert = (ok, what) => {
    if (!ok) throw new Error(what);
  };
  const check = async (name, fn) => {
    try {
      results.push({ name, ok: true, info: (await fn()) ?? "" });
    } catch (e) {
      results.push({ name, ok: false, info: String(e?.message ?? e) });
    }
  };
  const path = `${DIR}/items.jsonl`;
  const disk = async (id) => {
    const l = (await app.vault.adapter.read(path)).split("\n").find((x) => x.includes(`"id":"${id}"`));
    return l ? JSON.parse(l) : null;
  };
  const real = { folder: plugin.settings.dataFolder, saveData: plugin.saveData, capture: Element.prototype.setPointerCapture, tables: plugin.tables };
  const back = app.workspace.activeLeaf;
  let leaf = null;
  let root = null;
  const show = async (view) => {
    const file = await until(`nota ${view}`, () => app.vault.getFileByPath(`${DIR}/${view}.md`), 8000);
    await leaf.openFile(file, { state: { mode: "preview" } });
    root = await until(`bloco ${view}`, () => leaf.view.containerEl.querySelector(`.markdown-preview-view .wi-view-${view}`));
    assert(!root.querySelector(".wi-error"), `erro no bloco: ${root.textContent}`);
  };
  const ptr = (el, type, x, y) =>
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: "mouse", button: 0, clientX: x, clientY: y }));
  const center = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  /** Pressiona em `el`, anda até (x, y) em passos e solta. */
  const drag = async (el, x, y) => {
    const [x0, y0] = center(el);
    ptr(el, "pointerdown", x0, y0);
    for (let i = 1; i <= 5; i++) {
      ptr(document, "pointermove", x0 + ((x - x0) * i) / 5, y0 + ((y - y0) * i) / 5);
      await sleep(16);
    }
    ptr(document, "pointerup", x, y);
  };
  const q = (id, sel = "") => root.querySelector(`[data-id="${id}"]${sel}`);
  /** Rola até a linha; o conteúdo dela é criado ao chegar perto da tela. */
  const reveal = (id) =>
    until(`linha ${id} preenchida`, () => {
      q(id)?.scrollIntoView({ block: "center" });
      return q(id)?.childElementCount;
    });
  const blockOf = (el) => [...plugin.mounted].find((m) => m.containerEl === el);
  const addDays = (d, n) => {
    const [y, m, dd] = d.split("-").map(Number);
    const t = new Date(y, m - 1, dd + n);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  };

  try {
    plugin.saveData = async () => {};
    plugin.tables = {};
    Element.prototype.setPointerCapture = function (id) {
      if (id !== 77) real.capture.call(this, id); // ponteiro sintético não pode ser capturado
    };
    plugin.settings.dataFolder = DIR;
    await plugin.switchDataFolder();
    const store = plugin.store;
    leaf = app.workspace.getLeaf("tab");
    app.workspace.setActiveLeaf(leaf, { focus: true });

    for (const v of VIEWS)
      await check(`${v}: desenha a amostra`, async () => {
        await show(v);
        let ms = Infinity;
        for (let i = 0; i < 3; i++) {
          const child = blockOf(root);
          const t = performance.now();
          child.render();
          void root.offsetHeight; // conta também o layout
          ms = Math.min(ms, performance.now() - t);
        }
        assert(ms < 200, `redesenho em ${ms.toFixed(0)} ms (limite 200)`);
        return `${ms.toFixed(0)} ms`;
      });

    await show("table");
    await check("tabela: ciclo de pais aparece com aviso", async () => {
      await reveal("tsk-ciclo-a");
      assert(q("tsk-ciclo-a") && q("tsk-ciclo-b"), "itens do ciclo não aparecem");
      assert(q("tsk-ciclo-a", " .wi-orphan"), "sem ⚠");
    });
    await check("tabela: editar o nome grava no disco", async () => {
      await reveal("act-recrutamento");
      q("act-recrutamento", " .wi-title-name").focus();
      const field = await until("campo do nome", () => q("act-recrutamento", " textarea"));
      field.value = "Recrutamento (smoke)";
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await until("gravação", async () => (await disk("act-recrutamento")).title === "Recrutamento (smoke)");
    });
    await check("tabela: mudar o status grava no disco", async () => {
      await reveal("act-recrutamento");
      const sel = q("act-recrutamento", " .wi-status-select");
      sel.value = "blocked";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await until("gravação", async () => (await disk("act-recrutamento")).status === "blocked");
    });
    await check("tabela: não redesenha com campo focado; aplica ao sair", async () => {
      await reveal("act-planejamento");
      q("act-planejamento", " .wi-title-name").focus();
      const field = await until("campo do nome", () => q("act-planejamento", " textarea"));
      store.update("act-recrutamento", { title: "Mudou por baixo" });
      await sleep(200);
      assert(field.isConnected && document.activeElement === field, "o campo perdeu o foco");
      field.blur();
      await until("redesenho", () => q("act-recrutamento").textContent.includes("Mudou por baixo"));
    });
    await check("tabela: adicionar dentro de um item", async () => {
      await reveal("act-planejamento");
      q("act-planejamento", " .wi-add-inside").click();
      const input = await until("linha nova", () => root.querySelector(".wi-draft-title"));
      input.value = "Criada no smoke";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const item = await until("item novo", () => store.index.all().find((i) => i.title === "Criada no smoke"));
      assert(item.parent_id === "act-planejamento", `pai errado: ${item.parent_id}`);
      await until("gravação", () => disk(item.id));
      root.querySelector(".wi-draft-title")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await check("tabela: arrastar para dentro de outro item", async () => {
      await reveal("tsk-ciclo-b");
      await sleep(100);
      const target = q("tsk-ciclo-b").previousElementSibling.previousElementSibling;
      await drag(q("tsk-ciclo-b", " .wi-col-handle"), ...center(target));
      await until("gravação", async () => (await disk("tsk-ciclo-b")).parent_id === target.dataset.id);
      assert(!document.querySelector(".wi-drag-ghost, .wi-drop-line, .wi-drag-active"), "sobrou marca do arraste");
    });

    await check("disco: edição externa antes da nossa gravação não se perde", async () => {
      const line = JSON.stringify({ ...(await disk("tsk-ciclo-a")), id: "tsk-de-fora", title: "De fora", parent_id: null });
      await store.flush();
      await app.vault.adapter.write(path, (await app.vault.adapter.read(path)) + line + "\n");
      store.update("act-planejamento", { status: "blocked" });
      await store.flush();
      assert(await disk("tsk-de-fora"), "o item de fora sumiu do arquivo");
      assert((await disk("act-planejamento")).status === "blocked", "a edição daqui não foi gravada");
      await until("item de fora na tela", () => q("tsk-de-fora"));
      await reveal("tsk-de-fora");
    });
    await check("disco: edição externa sem nada pendente chega à tela", async () => {
      await sleep(50);
      await app.vault.adapter.write(path, (await app.vault.adapter.read(path)).replace('"title":"De fora"', '"title":"De fora 2"'));
      await store.checkExternal();
      await until("título novo", () => q("tsk-de-fora").textContent.includes("De fora 2"));
    });

    await check("tabela longa: linhas longe da tela ficam vazias; selecionar tudo pega todas", async () => {
      const rows = () => [...root.querySelectorAll("tr[data-id]")];
      blockOf(root).render();
      assert(rows().some((r) => !r.childElementCount), "todas as linhas foram preenchidas");
      root.querySelector("th .wi-check").click();
      const count = root.querySelector(".wi-bulk-count").textContent;
      assert(count === `${rows().length} selecionados`, `seleção: ${count} de ${rows().length}`);
      const last = rows().pop().dataset.id;
      await reveal(last);
      assert(q(last, " .wi-check").checked, "a caixa da última linha não veio marcada");
      root.querySelector("th .wi-check").click();
      return `${rows().length} linhas`;
    });
    await check("tabela longa: editar no fim não tira a rolagem do lugar", async () => {
      const id = [...root.querySelectorAll("tr[data-id]")].pop().dataset.id;
      await reveal(id);
      await sleep(100);
      const top = q(id).getBoundingClientRect().top;
      const old = q(id);
      store.update(id, { status: "doing" });
      await until("redesenho", () => !old.isConnected);
      await sleep(100);
      const moved = Math.abs(q(id).getBoundingClientRect().top - top);
      assert(q(id).childElementCount, "a linha à vista ficou vazia");
      assert(moved < 3, `a linha andou ${moved.toFixed(0)} px`);
    });
    await check("bloco escondido não se redesenha; atualiza ao voltar", async () => {
      const old = q("act-recrutamento");
      const cover = app.workspace.getLeaf("tab");
      app.workspace.setActiveLeaf(cover, { focus: true });
      try {
        await until("nota escondida", () => !root.isShown());
        store.update("act-recrutamento", { title: "Mudou escondido" });
        await sleep(200);
        // o Obsidian pode tirar a aba escondida da página: vale se a linha ainda é a mesma no bloco
        assert(root.contains(old), `redesenhou escondido (bloco na página: ${root.isConnected})`);
      } finally {
        cover.detach();
        app.workspace.setActiveLeaf(leaf, { focus: true });
      }
      await until("redesenho ao voltar", () => root.isShown() && !root.contains(old));
      await reveal("act-recrutamento");
      assert(q("act-recrutamento").textContent.includes("Mudou escondido"), "voltou desatualizado");
    });
    const head = (col, sel) => root.querySelector(`th.wi-col-${col} ${sel}`);
    const visible = () => [...root.querySelectorAll("tr[data-id]")].map((r) => r.dataset.id);
    /** Clica e espera a tabela ser refeita. */
    const redrawn = async (act) => {
      const old = root.querySelector(".wi-table");
      act();
      await until("redesenho", () => !old.isConnected);
    };
    const clearHead = () => {
      for (const s of blockOf(root).tabStates) s?.popover?.close();
      plugin.tables = {};
      blockOf(root).render();
    };
    await check("cabeçalho: ordenar mantém os filhos sob o pai; o terceiro clique volta", async () => {
      const before = visible().join();
      await redrawn(() => head("title", ".wi-th-sort").click());
      assert(root.querySelector("th.wi-col-title").getAttribute("aria-sort") === "ascending", "sem indicação da ordem");
      const roots = store.index.roots().map((i) => i.id);
      const titles = visible().filter((id) => roots.includes(id)).map((id) => store.get(id).title);
      const want = [...titles].sort(new Intl.Collator("pt", { numeric: true }).compare);
      assert(titles.length > 1 && titles.join("|") === want.join("|"), "raízes fora de ordem");
      const ids = visible();
      for (const id of ids) {
        const p = store.index.parentOf(store.get(id));
        if (p && ids.includes(p.id)) assert(ids.indexOf(p.id) < ids.indexOf(id), `${id} saiu de dentro do pai`);
      }
      assert(!root.querySelector(".wi-drag-handle"), "a alça de arraste continua");
      await redrawn(() => head("title", ".wi-th-sort").click());
      assert(root.querySelector("th.wi-col-title").getAttribute("aria-sort") === "descending", "não inverteu");
      await redrawn(() => head("title", ".wi-th-sort").click());
      assert(visible().join() === before, "não voltou à ordem do bloco");
    });
    await check("cabeçalho: filtro por texto traz os pais, e a janela continua aberta", async () => {
      const total = visible().length;
      head("title", ".wi-th-filter").click();
      const input = await until("janela", () => document.querySelector(".wi-filter-pop input"));
      assert(document.activeElement === input, "o campo não recebeu o foco");
      await redrawn(() => {
        input.value = "planejamento";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      assert(input.isConnected && document.activeElement === input, "a janela fechou ou perdeu o foco");
      const n = visible().length;
      assert(n > 0 && n < total, `linhas: ${n} de ${total}`);
      assert(root.querySelector(".wi-row.wi-context"), "sem o pai como contexto");
      assert(root.querySelector(".wi-filter-note"), "sem o aviso de filtro");
      const box = input.closest(".wi-filter-pop").getBoundingClientRect();
      assert(box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, "janela fora da tela");
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      assert(!document.querySelector(".wi-filter-pop"), "Esc não fechou");
      root.querySelector("th .wi-check").click();
      const picked = parseInt(root.querySelector(".wi-bulk-count").textContent);
      assert(picked === n - root.querySelectorAll(".wi-context").length, `selecionou ${picked}: os pais de contexto entraram`);
      root.querySelector("th .wi-check").click();
      await redrawn(() => root.querySelector(".wi-filter-note button").click());
      assert(visible().length === total, "limpar não trouxe tudo de volta");
    });
    await check("cabeçalho: item criado com filtro ligado não some", async () => {
      head("status", ".wi-th-filter").click();
      const label = [...document.querySelectorAll(".wi-filter-pop .wi-filter-option")].find((l) => l.textContent === "Fazendo");
      await redrawn(() => label.querySelector("input").click());
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      assert(!document.querySelector(".wi-filter-pop"), "clicar fora não fechou");
      assert(visible().every((id) => store.get(id).status === "doing" || q(id).matches(".wi-context")), "linha fora do filtro");
      root.querySelector(".wi-add-btn").click();
      const input = await until("linha nova", () => root.querySelector(".wi-draft-title"));
      input.value = "Criada com filtro";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const item = await until("item novo", () => store.index.all().find((i) => i.title === "Criada com filtro"));
      root.querySelector(".wi-draft-title")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await until("linha do item novo", () => q(item.id));
      assert(item.status === "todo", "o teste precisa de um item fora do filtro");
      clearHead();
    });
    await check("cabeçalho: arrastar a borda muda só aquela coluna; duplo clique volta", async () => {
      const width = (c) => root.querySelector(`th.wi-col-${c}`).getBoundingClientRect().width;
      root.querySelector("th.wi-col-status").scrollIntoView({ block: "center" });
      const [title, status, end] = ["title", "status", "end"].map(width);
      const edge = head("status", ".wi-th-resize");
      const [x, y] = center(edge);
      await redrawn(() => void drag(edge, x + 60, y));
      assert(Math.abs(width("status") - status - 60) < 2, `status foi de ${status} para ${width("status")}`);
      assert(Math.abs(width("title") - title) < 2 && Math.abs(width("end") - end) < 2, "outra coluna mudou");
      assert(!root.matches(".wi-drag-active"), "sobrou marca do arraste");
      await redrawn(() => head("status", ".wi-th-resize").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
      assert(Math.abs(width("status") - status) < 1 && Math.abs(width("title") - title) < 1, "não voltou ao padrão");
    });
    clearHead();
    await check("exportação para PDF: todas as linhas saem", async () => {
      const page = document.body.createDiv("print");
      const block = new (blockOf(root).constructor)(page.createDiv(), plugin, "view: table\nscope: all", `${DIR}/table.md`, null);
      try {
        block.load();
        await until("tabela", () => page.querySelector("tr[data-id]"));
        assert([...page.querySelectorAll("tr[data-id]")].every((r) => r.childElementCount), "há linhas vazias");
      } finally {
        block.unload();
        page.remove();
      }
    });

    await check("quadro: arrastar o cartão muda o status", async () => {
      await show("kanban");
      const card = root.querySelector('[data-status="todo"] .wi-card');
      const id = card.dataset.id;
      const dt = new DataTransfer();
      const col = root.querySelector('[data-status="doing"]');
      card.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      col.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      await until("gravação", async () => (await disk(id)).status === "doing");
      await until("cartão na coluna", () => root.querySelector(`[data-status="doing"] [data-id="${id}"]`));
    });

    await check("cronograma: arrastar a barra move início e fim", async () => {
      await show("gantt");
      const bar = [...root.querySelectorAll('.wi-gantt-row[data-id^="act-"] .wi-gantt-bar')].pop();
      const id = bar.closest("[data-id]").dataset.id;
      const old = store.get(id);
      bar.scrollIntoView({ block: "center", inline: "center" });
      await sleep(100);
      const [x, y] = center(bar);
      await drag(bar, x + 30, y); // zoom de semana: 10 px por dia
      await until("gravação", async () => (await disk(id)).start === addDays(old.start, 3) && (await disk(id)).end === addDays(old.end, 3));
    });
    await check("cronograma: esticar a borda muda só o fim", async () => {
      await sleep(150);
      const bar = [...root.querySelectorAll('.wi-gantt-row[data-id^="act-"] .wi-gantt-bar')].pop();
      const id = bar.closest("[data-id]").dataset.id;
      const old = store.get(id);
      const h = bar.querySelector(".wi-handle-end");
      const [x, y] = center(h);
      await drag(h, x + 20, y);
      await until("gravação", async () => (await disk(id)).end === addDays(old.end, 2));
      assert(store.get(id).start === old.start, "o início mudou");
    });

    await check("calendário: arrastar a barra muda o dia", async () => {
      await show("calendar");
      const bar = root.querySelector('.wi-cal-bar.wi-type-task:not(.wi-cont-before):not(.wi-cont-after)');
      const id = bar.dataset.id;
      const old = store.get(id);
      bar.scrollIntoView({ block: "center" });
      await sleep(100);
      const w = bar.closest(".wi-cal-week").getBoundingClientRect().width / 7;
      const [x, y] = center(bar);
      const dir = x + w < bar.closest(".wi-cal-week").getBoundingClientRect().right ? 1 : -1;
      await drag(bar, x + dir * w, y);
      const key = old.end ? "end" : "start";
      await until("gravação", async () => (await disk(id))[key] === addDays(old[key], dir));
    });

    await check("nota: vincular, renomear, apagar o vínculo; o texto não muda", async () => {
      const note = await until("nota do projeto", () => app.vault.getFileByPath(`${DIR}/Projeto smoke.md`), 8000);
      const p = store.create({ type: "project", title: "Qualquer", status: "doing" });
      await store.moveProjectToNote(p.id, note.path);
      await store.flush();
      assert(!(await disk(p.id)), "a linha continua no JSONL");
      assert(store.get(p.id).title === "Projeto smoke", "não assumiu o nome da nota");
      try {
        store.update(p.id, { title: "Projeto smoke 2" });
        await store.flush();
        assert(app.vault.getFileByPath(`${DIR}/Projeto smoke 2.md`), "a nota não foi renomeada");
        const removed = store.remove(p.id);
        store.restore(removed);
        await store.flush();
        await until("vínculo de volta", () => app.metadataCache.getFileCache(note)?.frontmatter?.item_id === p.id);
      } finally {
        store.unlinkProjectNote(p.id);
        await store.flush();
        await app.fileManager.renameFile(note, `${DIR}/Projeto smoke.md`);
      }
      const text = await app.vault.read(note);
      assert(!text.includes("item_id"), "sobrou item_id na nota");
      assert(text.includes("Texto que não pode mudar."), "o texto mudou");
      assert((await disk(p.id)).status === "doing", "o projeto não voltou para o JSONL");
    });
  } catch (e) {
    results.push({ name: "preparo", ok: false, info: String(e?.stack ?? e) });
  } finally {
    leaf?.detach();
    if (back) app.workspace.setActiveLeaf(back);
    await plugin.store.flush();
    plugin.tables = real.tables;
    plugin.settings.dataFolder = real.folder;
    await plugin.switchDataFolder();
    delete plugin.saveData;
    Element.prototype.setPointerCapture = real.capture;
  }
  return results;
}

const results = await runInApp(inApp, [DIR, VIEWS, PROJECT]);
for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.info ? ` — ${r.info}` : ""}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
