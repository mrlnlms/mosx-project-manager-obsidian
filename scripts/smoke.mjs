// Smoke das views no Obsidian real (o app precisa estar aberto com o vault Vault/).
// Usa dados próprios em Vault/_smoke/: a pasta de dados e as configurações do usuário não são alteradas.
// Uso: npm run build && npm run smoke
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { runInApp } from "./obsidian.mjs";

const DIR = "_smoke";
const VIEWS = ["table", "kanban", "tree", "calendar", "gantt", "dashboard"];
const PROJECT = "prj-pesquisa-de-usabilidade-app";

// ---------- dados ----------
mkdirSync(`Vault/${DIR}`, { recursive: true });
const sample = readFileSync("samples/items.jsonl", "utf8").trim().split("\n").map((l) => JSON.stringify({ ...JSON.parse(l), note: null }));
const extra = (id, parent_id) => JSON.stringify({ id, type: "task", parent_id, title: id, status: "todo", start: null, end: null, note: null, event_id: null, created: "2026-12-01T10:00:00", updated: "2026-12-01T10:00:00", deleted: false });
writeFileSync(`Vault/${DIR}/items.jsonl`, [...sample, extra("tsk-ciclo-a", "tsk-ciclo-b"), extra("tsk-ciclo-b", "tsk-ciclo-a")].join("\n") + "\n");
for (const v of VIEWS) writeFileSync(`Vault/${DIR}/${v}.md`, `\`\`\`items\nview: ${v}\nscope: ${v === "table" ? "all" : PROJECT}\n\`\`\`\n`);
const baseViews = `views:
  - type: work-items-table
    name: Todos
    order: [note.title, note.type, note.status, note.start, note.end]
    columnSize: {note.title: 420}
  - type: work-items-table
    name: Fazendo
    filters: 'status == "Fazendo"'
    order: [note.title, note.status]
  - type: work-items-table
    name: Grupos
    groupBy: {property: note.status, direction: ASC}
    order: [note.title, note.status]
  - type: work-items-kanban
    name: Quadro
    filters: 'type == "Tarefa"'
    order: [note.title]
  - type: work-items-calendar
    name: Calendário
    order: [note.title]
  - type: work-items-gantt
    name: Gantt
    zoom: month
    order: [note.title]
  - type: work-items-dashboard
    name: Início
    order: [note.title]
  - type: table
    name: Nativa
    order: [file.name]
`;
writeFileSync(`Vault/${DIR}/itens.base`, baseViews);
writeFileSync(`Vault/${DIR}/notas.base`, "views:\n  - type: table\n    name: Notas\n");
writeFileSync(`Vault/${DIR}/base-em-nota.md`, `---\nitem_id: act-recrutamento\n---\n\n\`\`\`base\nfilters: 'path.contains("Recrutamento") && item_id != this.item_id'\n${baseViews}\`\`\`\n`);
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
  const real = { folder: plugin.settings.dataFolder, saveData: plugin.saveData, capture: Element.prototype.setPointerCapture, tables: plugin.tables, hub: plugin.hub, hubViews: plugin.settings.hubViews };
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
    plugin.hub = null;
    plugin.tables = {};
    Element.prototype.setPointerCapture = function (id) {
      if (id !== 77) real.capture.call(this, id); // ponteiro sintético não pode ser capturado
    };
    plugin.settings.dataFolder = DIR;
    plugin.settings.hubViews = "menu";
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
    await check("cabeçalho: ordenar pela janela do filtro", async () => {
      head("title", ".wi-th-filter").click();
      const [up, down] = await until("janela", () => { const b = document.querySelectorAll(".wi-filter-sort button"); return b.length && b; });
      const state = () => root.querySelector("th.wi-col-title").getAttribute("aria-sort");
      await redrawn(() => down.click());
      assert(state() === "descending" && down.matches(".is-active") && !up.matches(".is-active"), "não ordenou de Z a A");
      await redrawn(() => down.click());
      assert(!state() && !down.matches(".is-active"), "clicar de novo não desligou");
      clearHead();
    });
    await check("linha: ⋯ traz só o que não está na tela", async () => {
      const native = app.vault.config.nativeMenus;
      app.vault.setConfig("nativeMenus", false); // o menu nativo não aparece no DOM
      try {
        await reveal("act-recrutamento");
        q("act-recrutamento", " .wi-menu-btn").click();
        const menu = await until("menu", () => document.querySelector(".menu"));
        const titles = [...menu.querySelectorAll(".menu-item-title")].map((t) => t.textContent);
        assert(titles.join("|") === "Mover para…|Adicionar dependência…|Excluir", `opções: ${titles.join("|")}`);
      } finally {
        document.querySelector(".menu")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        document.querySelector(".menu")?.remove();
        app.vault.setConfig("nativeMenus", native); // undefined remove a chave
      }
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

    /** A janela de item novo, quando abrir. */
    const newItem = async () => {
      const box = await until("janela de item novo", () => document.querySelector(".wi-new-item"));
      const set = (el, value) => {
        el.value = value;
        for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
      };
      // o Obsidian põe outro select ao lado, só para medir a largura
      const [type, status] = [...box.querySelectorAll("select")].filter((e) => e.options.length > 1);
      return { box, set, type, status, title: box.querySelector(".wi-prompt-input"), text: box.querySelector("textarea"), parent: box.querySelector(".wi-new-item-parent"), dates: () => [...box.querySelectorAll('input[type="date"], input[type="datetime-local"]')], create: () => box.querySelector(".mod-cta").click(), close: () => box.querySelector(".modal-header-button").click() };
    };
    await check("início: cartões batem com os itens; clique abre o painel; adicionar abre a janela", async () => {
      await show("dashboard");
      const today = new Date();
      const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      const inside = store.index.subtree(PROJECT).filter((i) => i.type !== "project");
      const count = (key) => Number(root.querySelector(`[data-card="${key}"] .wi-dash-count`).textContent);
      const doing = inside.filter((i) => i.status === "doing").length;
      const late = inside.filter((i) => ["todo", "doing", "blocked"].includes(i.status) && i.end && i.end.slice(0, 10) < day).length;
      assert(count("doing") === doing && count("overdue") === late, `fazendo ${count("doing")}/${doing}, atrasados ${count("overdue")}/${late}`);
      const before = count("today");
      root.querySelector('[data-card="today"] .wi-add-btn').click();
      const form = await newItem();
      form.set(form.title, "Criado no início");
      for (const e of form.dates()) form.set(e, day);
      form.title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const made = await until("item gravado", () => store.index.all().find((i) => i.title === "Criado no início"));
      assert(made.start === day && made.end === day && made.parent_id === PROJECT, "nasceu fora do lugar");
      assert(!document.querySelector(".wi-new-item"), "a janela não fechou");
      const row = await until("linha no cartão", () => count("today") === before + 1 && root.querySelector(`[data-card="today"] [data-id="${made.id}"]`));
      const had = app.workspace.getLeavesOfType("work-items-item").length;
      row.click();
      const title = await until("item no painel", () => {
        const t = app.workspace.getLeavesOfType("work-items-item")[0]?.view.containerEl.querySelector(".wi-item-title");
        return t?.value === "Criado no início" && t;
      });
      title.value = "Renomeado no painel";
      title.dispatchEvent(new Event("change", { bubbles: true }));
      await until("nome no disco", async () => (await disk(made.id))?.title === "Renomeado no painel");
      await until("nome no cartão", () => q(made.id)?.textContent.includes("Renomeado no painel"));
      if (!had) app.workspace.getLeavesOfType("work-items-item")[0].detach();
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
    // ---------- Bases ----------
    const baseFile = await until("arquivo da base", () => app.vault.getFileByPath(`${DIR}/itens.base`), 8000);
    await leaf.openFile(baseFile);
    const c = leaf.view.controller;
    const pick = async (name) => {
      c.selectView(name);
      await until(`base ${name}`, () => c.viewName === name && c.view?.data?.config === c.view.config && c.view.rows.length);
      await sleep(80);
    };
    const entries = () => c.view.data.groupedData.flatMap((g) => g.entries);
    const at = (id) => c.view.rows.find((r) => r.entry.wi.item.id === id);
    /** Rola até a linha: a tabela nativa só mantém no DOM as que estão à vista. */
    const rowOf = (id) =>
      until(`linha ${id} na base`, () => {
        if (at(id)) return at(id);
        c.view.scrollEl.scrollTop = entries().findIndex((e) => e.wi.item.id === id) * c.view.getRowBaseHeight() - 200;
        c.view.updateVirtualDisplay();
        return at(id);
      });
    const cellOf = async (id, prop) => (await rowOf(id)).el.querySelector(`[data-property="${prop}"]`);
    const type = (el, text) => {
      el.focus();
      el.textContent = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    };
    const act = "act-recrutamento";

    await check("base: mostra todos os itens em árvore", async () => {
      await pick("Todos");
      const n = store.index.size;
      assert(c.results.size === n && entries().length === n, `${entries().length} linhas de ${n} itens`);
      assert(entries().find((e) => e.wi.item.id === act).wi.depth === 1, "recuo errado");
      const t = performance.now();
      c.notifyView();
      return `${n} itens, redesenho em ${(performance.now() - t).toFixed(0)} ms`;
    });
    await check("base: título no editor nativo grava no disco e desfaz", async () => {
      const old = store.get(act).title;
      const el = (await cellOf(act, "note.title")).querySelector("[contenteditable]");
      type(el, "Pela base");
      el.blur();
      await until("gravação", async () => (await disk(act)).title === "Pela base");
      await c.view.undoTransaction();
      await until("desfazer", async () => (await disk(act)).title === old);
    });
    await check("base: data pelo teclado grava no disco", async () => {
      const { start } = store.get(act);
      const day = (await cellOf(act, "note.start")).querySelector('[data-segment-type="day"]');
      day.focus();
      day.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      day.blur();
      await until("gravação", async () => (await disk(act)).start !== start);
      await c.view.undoTransaction();
      await until("desfazer", async () => (await disk(act)).start === start);
    });
    await check("base: status pelo menu, com desfazer; valor inválido é recusado", async () => {
      const old = store.get(act).status;
      const native = app.vault.getConfig("nativeMenus");
      app.vault.setConfig("nativeMenus", false);
      try {
        (await cellOf(act, "note.status")).querySelector(".wi-bases-text").click();
        const opt = await until("menu de status", () => [...document.querySelectorAll(".menu .menu-item")].find((m) => m.textContent.includes("Pausado")));
        opt.click();
        await until("gravação", async () => (await disk(act)).status === "paused");
      } finally {
        app.vault.setConfig("nativeMenus", native ?? undefined);
      }
      await c.view.undoTransaction();
      await until("desfazer", async () => (await disk(act)).status === old);
      await c.view.updateProperty(at(act).entry.file, "status", "qualquer");
      assert(store.get(act).status === old, "aceitou um status que não existe");
    });
    await check("base: recolher esconde os filhos", async () => {
      const n = entries().length;
      const toggle = async () => (await rowOf(act)).el.querySelector(".wi-tree-toggle").click();
      await toggle();
      const inside = store.index.subtree(act).length;
      assert(inside > 0 && entries().length === n - inside, `${entries().length} linhas, eram ${n}`);
      await toggle();
      assert(entries().length === n, "não abriu de novo");
    });
    await check("base: botão adicionar dentro cria o filho no fim", async () => {
      (await rowOf(act)).el.querySelector('[aria-label="Adicionar dentro, no fim"]').click();
      const input = await until("linha nova", () => c.view.containerEl.querySelector(".wi-draft-title"));
      assert(document.activeElement === input, "o campo não recebeu o foco");
      const typeSelect = input.closest(".bases-tr").querySelector('[data-property="note.type"] select');
      assert(typeSelect?.value === "task", "o tipo não está na coluna dele");
      typeSelect.focus();
      await sleep(80);
      assert(typeSelect.isConnected && input.isConnected, "ir do nome ao tipo fechou a linha");
      input.focus();
      input.value = "Filho pela base";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const kid = await until("item criado", () => store.children(act).find((i) => i.title === "Filho pela base"));
      assert(store.children(act).at(-1).id === kid.id, "não ficou no fim");
      await sleep(150);
      const again = c.view.containerEl.querySelector(".wi-draft-title");
      assert(again && document.activeElement === again && !again.value, "a linha não ficou aberta para outro");
      again.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await until("linha nova fechada", () => !c.view.containerEl.querySelector(".wi-draft-title"));
      assert(!app.vault.getFiles().some((f) => f.basename === "Filho pela base"), "criou uma nota");
    });
    await check("base: Tab e Shift+Tab mudam o recuo", async () => {
      const kid = store.children(act).at(-1);
      const above = store.children(act).at(-2);
      const tab = async (shiftKey) => {
        const el = (await cellOf(kid.id, "note.title")).querySelector("[contenteditable]");
        el.focus();
        el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true }));
      };
      await tab(false);
      await until("entrou no irmão", () => store.get(kid.id).parent_id === above.id);
      await sleep(200);
      await tab(true);
      await until("voltou", () => store.get(kid.id).parent_id === act);
      await sleep(200);
    });
    await check("base: arrastar para dentro de outro item", async () => {
      const kid = store.children(act).at(-1);
      const above = store.children(act)[0];
      await rowOf(above.id);
      const handle = (await rowOf(kid.id)).el.querySelector(".wi-drag-handle");
      const [, y] = center((await rowOf(above.id)).el);
      const [x] = center(handle);
      await drag(handle, x, y);
      await until("mudou de pai", () => store.get(kid.id).parent_id === above.id);
      await until("camada do arraste removida", () => !document.querySelector(".wi-bases-drag"));
    });
    await check("base: levar o último filho reto para baixo tira um nível", async () => {
      await sleep(100);
      const list = entries();
      // último filho visível, folha, com um item de nível menor logo abaixo
      const i = list.findIndex((e, k) => k && e.wi.depth > 0 && !e.wi.hasKids && list[k + 1]?.wi.depth < e.wi.depth);
      const { item, depth } = list[i].wi;
      const grand = store.index.parentOf(store.index.parentOf(item))?.id ?? null;
      const handle = (await rowOf(item.id)).el.querySelector(".wi-drag-handle");
      const b = handle.closest(".bases-tr").getBoundingClientRect();
      assert(getComputedStyle(handle).opacity === "1", "a alça não está à vista");
      await drag(handle, center(handle)[0], b.bottom + b.height * 0.15);
      await until("saiu do pai", () => (store.get(item.id).parent_id ?? null) === grand);
      await until("recuo novo na tela", () => entries().find((e) => e.wi.item.id === item.id)?.wi.depth === depth - 1);
    });
    await check("base: selecionar tudo e recolher tudo no cabeçalho", async () => {
      await sleep(100); // soltar um arraste engole o clique seguinte
      const head = c.view.theadEl;
      const n = entries().length;
      const sort = c.view.config.getSort().length;
      head.querySelector(".wi-toggle-all").click();
      assert(entries().every((e) => e.wi.depth === 0), "sobrou item aberto");
      head.querySelector(".wi-check-all").click();
      assert(c.view.selectedItems().length === n, "não pegou os recolhidos");
      head.querySelector(".wi-check-all").click();
      head.querySelector(".wi-toggle-all").click();
      assert(entries().length === n && !c.view.selectedItems().length, "não voltou ao que era");
      assert(c.view.config.getSort().length === sort, "o clique ordenou a coluna");
    });
    await check("base: botões da linha à vista, sem repetir", async () => {
      const row = (await rowOf(act)).el;
      for (const l of ["Abrir no painel", "Adicionar dentro, no fim", "Adicionar dentro, no início", "Ações"]) {
        const b = row.querySelector(`[aria-label="${l}"]`);
        assert(b?.getBoundingClientRect().width > 0, `sem o botão ${l}`);
      }
      assert(row.querySelectorAll(".wi-bases-actions").length === 1, "botões repetidos");
      assert(row.querySelector(".wi-bases-actions").firstElementChild.matches(".wi-note-btn") && row.querySelectorAll(".wi-note-btn").length === 1, "a nota não vem antes de adicionar");
    });
    await check("base: status em lote é um desfazer só", async () => {
      await sleep(100); // soltar um arraste engole o clique seguinte
      const ids = store.children(act).slice(0, 2).map((i) => i.id);
      const old = ids.map((id) => store.get(id).status);
      for (const id of ids) (await rowOf(id)).el.querySelector(".wi-check").click();
      assert(leaf.view.containerEl.querySelector(".wi-bulk-count")?.textContent === "2 selecionados", "contagem errada");
      await c.view.setStatus(c.view.selectedItems(), "blocked");
      assert(ids.every((id) => store.get(id).status === "blocked"), "não mudou os dois");
      await c.view.undoTransaction();
      assert(ids.every((id, i) => store.get(id).status === old[i]), "não desfez os dois");
    });
    await check("base: filtro e grupo nativos", async () => {
      await pick("Fazendo");
      const doing = store.index.all().filter((i) => i.status === "doing").length;
      assert(c.results.size === doing, `${c.results.size} de ${doing}`);
      assert(entries().filter((e) => !e.wi.context).length === doing, "linhas a mais ou a menos");
      await pick("Grupos");
      const groups = c.view.data.groupedData;
      assert(groups.length > 2 && groups.every((g) => g.entries.every((e) => e.frontmatter.status === g.key.toString())), "grupo errado");
    });
    const board = async (name, sel) => {
      c.selectView(name);
      return until(`${name} desenhado`, () => c.viewName === name && c.viewContainerEl.querySelector(sel));
    };
    const picker = (el) => el.querySelector(".bases-toolbar-views-menu .text-button-label");
    await check("base: o seletor mostra o nome da visualização", async () => {
      await board("Quadro", ".wi-kanban");
      const label = picker(leaf.view.containerEl);
      assert(label.textContent === "Quadro" && label.getBoundingClientRect().width > 0, label.textContent);
    });
    await check("base quadro: filtro do Bases, arrastar muda o status", async () => {
      await board("Quadro", ".wi-card");
      const ids = [...c.viewContainerEl.querySelectorAll(".wi-card")].map((e) => e.dataset.id);
      assert(ids.length && ids.every((id) => store.get(id).type === "task"), "o filtro não valeu");
      assert(ids.length <= c.results.size, "cartões demais");
      const id = ids.find((x) => store.get(x).status === "todo");
      const card = () => c.viewContainerEl.querySelector(`.wi-card[data-id="${id}"]`);
      const dataTransfer = new DataTransfer();
      const col = c.viewContainerEl.querySelector('[data-status="doing"]');
      card().dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
      col.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
      col.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      await until("status novo", () => store.get(id).status === "doing");
      await until("cartão na outra coluna", () => card()?.closest('[data-status="doing"]'));
      await store.undo?.();
    });
    await check("base quadro: New cria o item, que fica à vista", async () => {
      c.newItemMenu.open();
      const input = await until("cartão novo", () => c.viewContainerEl.querySelector(".wi-card .wi-draft-title"));
      input.value = "Criado no quadro da base";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const made = await until("item gravado", () => store.index.all().find((i) => i.title === "Criado no quadro da base"));
      input.blur();
      await until("cartão do item", () => c.viewContainerEl.querySelector(`.wi-card[data-id="${made.id}"]`));
    });
    await check("base Gantt: árvore, opção de escala e recolhidos que voltam com a visualização", async () => {
      await board("Gantt", ".wi-gantt-body .wi-gantt-row");
      const count = () => c.viewContainerEl.querySelectorAll(".wi-gantt-body .wi-gantt-row").length;
      const n = count();
      assert(n === c.results.size, `${n} linhas de ${c.results.size}`);
      const width = () => parseFloat(c.viewContainerEl.querySelector(".wi-gantt").style.getPropertyValue("--wi-gantt-width"));
      const month = width();
      c.view.config.set("zoom", "week");
      await until("escala nova", () => width() > month * 1.5);
      c.viewContainerEl.querySelector(".wi-gantt-axis .wi-toggle-all").click();
      const folded = count();
      assert(folded < n, "não recolheu");
      await board("Calendário", ".wi-cal");
      await board("Gantt", ".wi-gantt-body .wi-gantt-row");
      assert(count() === folded, `voltou com ${count()} linhas, eram ${folded}`);
    });
    await check("base Gantt: primeira coluna no mesmo lugar da tabela", async () => {
      const textBox = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect();
      };
      const measure = (row, title, head, headName, cell) => {
        const q = (sel) => row.querySelector(sel).getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const c = row.querySelector(cell).getBoundingClientRect();
        const base = c.left;
        const h = head.getBoundingClientRect();
        const out = {
          coluna: base, largura: c.width, altura: r.height, cabecalho: h.height, distancia: r.top - h.bottom,
          alca: q(".wi-drag-handle svg").left - base, seta: q(".wi-tree-toggle").left - base, icone: q(".wi-type-icon").left - base,
          nome: textBox(row.querySelector(title)).left - base, meio: textBox(row.querySelector(title)).top - r.top,
          painel: q('[aria-label="Abrir no painel"]').left - base,
          tituloDaColuna: textBox(head.querySelector(headName)).left - base, recolherTudo: head.querySelector(".wi-toggle-all").getBoundingClientRect().left - base,
        };
        return out;
      };
      await board("Todos", ".wi-bases-title");
      await sleep(150);
      c.view.collapsed().clear();
      c.view.redraw();
      c.view.scrollEl.scrollTop = 0;
      await sleep(150);
      // uma linha com recuo, perto do topo
      const pickId = entries().slice(0, 8).find((e) => e.wi.depth === 1).wi.item.id;
      const first = entries()[0].wi.item.id;
      const table = [first, pickId].map((id) => measure(at(id).el, ".metadata-input-longtext", c.view.theadEl, ".bases-table-header-name", ".bases-td"));
      await board("Gantt", ".wi-gantt-body .wi-gantt-row");
      const all = c.viewContainerEl.querySelector('.wi-toggle-all[aria-label="Expandir tudo"]');
      all?.click();
      await sleep(150);
      c.viewContainerEl.querySelector(".wi-gantt").scrollTop = 0;
      const gantt = [first, pickId].map((id) => measure(c.viewContainerEl.querySelector(`.wi-gantt-row[data-id="${id}"]`), ".wi-gantt-title", c.viewContainerEl.querySelector(".wi-gantt-axis"), ".bases-table-header-name", ".wi-gantt-label"));
      const off = table.flatMap((t, i) => Object.keys(t).filter((k) => Math.abs(t[k] - gantt[i][k]) > 1).map((k) => `linha ${i} ${k}: ${t[k].toFixed(1)} na tabela, ${gantt[i][k].toFixed(1)} no Gantt`));
      assert(!off.length, off.join("; "));
      let g = c.viewContainerEl.querySelector(".wi-gantt");
      const rowEnd = g.querySelector(".wi-gantt-body").firstElementChild.nextElementSibling.getBoundingClientRect().right;
      assert(g.scrollWidth > g.clientWidth || g.getBoundingClientRect().right - rowEnd <= 1, "as linhas param antes da borda");
      const [pre, post] = store.index.all().filter((x) => c.viewContainerEl.querySelector(`.wi-gantt-row[data-id="${x.id}"]`) && x.type === "task" && x.start && x.end && !store.index.children(x.id).length);
      store.addDependency(post.id, pre.id);
      const path = await until("seta", () => c.viewContainerEl.querySelector(`.wi-dep-link[data-to="${post.id}"] .wi-dep-path`));
      const tip = path.getAttribute("marker-end").slice(5, -1);
      assert(path.ownerSVGElement.querySelector(`marker[id="${tip}"]`) && document.querySelectorAll(`marker[id="${tip}"]`).length === 1, "ponta de seta de outro Gantt");
      store.removeDependency(post.id, pre.id);
      await until("seta removida", () => !c.viewContainerEl.querySelector(`.wi-dep-link[data-to="${post.id}"]`));
      g = c.viewContainerEl.querySelector(".wi-gantt");
      const headTop = () => g.querySelector(".wi-gantt-axis").getBoundingClientRect().top;
      const before = headTop();
      g.scrollTop = 600;
      await sleep(150);
      assert(g.scrollTop > 0 && Math.abs(headTop() - before) < 1, "o cabeçalho não ficou ao rolar");
      const mid = [...g.querySelectorAll(".wi-gantt-body .wi-gantt-row")].find((r) => r.getBoundingClientRect().top > before + 200);
      assert(mid.querySelector(".wi-gantt-title"), "linha vazia depois de rolar");
    });
    await check("base: em aba própria o New vem logo após a última linha", async () => {
      await board("Todos", ".bases-tbody .bases-tr");
      const el = leaf.view.containerEl.querySelector(".bases-view");
      const view = [...plugin.mounted].find((m) => m.queryController === c);
      const low = leaf.view.containerEl.querySelector(".wi-bases-foot");
      el.scrollTop = el.scrollHeight;
      await sleep(200);
      const end = Math.max(...view.rows.map((r) => r.el?.isConnected ? r.el.getBoundingClientRect().bottom : 0));
      assert(Math.abs(low.getBoundingClientRect().top - end) <= 2, `vão de ${low.getBoundingClientRect().top - end} px`);
      el.scrollTop = 0;
    });
    await check("base calendário: New abre o dia e a opção de data vale", async () => {
      await board("Calendário", ".wi-cal");
      c.newItemMenu.open();
      const input = await until("campo no dia", () => c.viewContainerEl.querySelector(".wi-cal-draft .wi-draft-title"));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      assert(!c.viewContainerEl.querySelector(".wi-add-btn"), "botão de adicionar repetido");
    });
    await check("base Início: New abre a janela, com lugar e datas conforme o tipo", async () => {
      await board("Início", ".wi-dash-card");
      c.newItemMenu.open();
      const form = await newItem();
      form.create();
      assert(form.box.isConnected && form.title.hasClass("wi-invalid"), "criou sem nome");
      assert(form.dates().every((e) => e.type === "date" && !e.value), "nasceu com data");
      form.set(form.title, "Pela janela");
      form.set(form.type, "meeting");
      assert(form.dates().every((e) => e.type === "datetime-local" && e.value), "reunião sem hora");
      form.set(form.type, "task");
      assert(form.dates().every((e) => e.type === "date" && !e.value), "ficou com a data sugerida para reunião");
      form.set(form.type, "project");
      assert(!form.parent.offsetParent, "projeto dentro de outro item");
      form.set(form.type, "activity");
      form.create();
      assert(form.box.isConnected, "criou atividade fora de projeto");
      form.parent.click();
      const choice = await until("projetos", () => [...document.querySelectorAll(".prompt .suggestion-item")].find((e) => e.textContent === store.get(PROJECT).title));
      choice.click();
      await until("projeto escolhido", () => form.parent.textContent === store.get(PROJECT).title);
      form.set(form.status, "doing");
      form.set(form.text, "Texto da janela");
      form.create();
      const made = await until("item gravado", () => store.index.all().find((i) => i.title === "Pela janela"));
      assert(made.type === "activity" && made.parent_id === PROJECT && made.status === "doing" && made.description === "Texto da janela", JSON.stringify(made));
      assert(!form.box.isConnected, "a janela não fechou");
      await until("disco", async () => (await disk(made.id))?.description === "Texto da janela");
      assert(!c.viewContainerEl.querySelector(".wi-add-btn"), "botão de adicionar repetido");
    });
    /** Abre "Adicionar visualização", lê os layouts oferecidos e desiste. */
    const layouts = async (ctl) => {
      ctl.viewMenu.promptForAddView();
      const { menu } = ctl.viewMenu.toolbarItem;
      const form = await until("formulário", () => (menu.pageStack.at(-1)?.renderForm ? menu.pageStack.at(-1) : null));
      form.formEl.querySelector(".combobox-button").click();
      const names = await until("lista de layouts", () => {
        // a lista da base anterior pode ainda estar se fechando: vale a última aberta
        const box = [...document.querySelectorAll(".suggestion-item")].filter((e) => e.offsetParent).at(-1)?.parentElement;
        return box && [...box.querySelectorAll(".suggestion-item")].map((e) => e.textContent);
      });
      const { type, order } = form.view;
      menu.setOpen(false);
      return { names, type, order };
    };
    await check("base: o seletor só oferece as nossas visualizações, e a nova é de itens", async () => {
      const { names, type, order } = await layouts(c);
      assert(names.join() === "Tabela,Início,Quadro,Calendário,Gantt", names.join());
      assert(type === "work-items-table" && order[0] === "note.title", `nasceu como ${type}`);
    });
    await check("base: a tabela original volta a mostrar arquivos", async () => {
      c.selectView("Nativa");
      await until("arquivos", () => c.view.type === "table" && c.results.size && [...c.results.keys()].every((f) => app.vault.getFileByPath(f.path)));
      assert(!leaf.view.containerEl.querySelector(".wi-bases-foot"), "sobrou o rodapé");
      assert(!Object.hasOwn(c, "runQuery") && !Object.hasOwn(c.newItemMenu, "open"), "o controlador ficou alterado");
    });
    await check("base de notas na mesma aba: sem as nossas visualizações nem os nossos botões", async () => {
      const file = await until("base de notas", () => app.vault.getFileByPath(`${DIR}/notas.base`), 8000);
      await leaf.openFile(file);
      const other = leaf.view.controller;
      await until("notas", () => other.view?.type === "table" && other.results.size);
      const { names, type } = await layouts(other);
      assert(names.includes("Table") && !names.some((n) => ["Tabela", "Início", "Quadro", "Gantt"].includes(n)), names.join());
      assert(type === "table", `nasceu como ${type}`);
      const left = [...leaf.view.containerEl.querySelectorAll('[class*="wi-"]')].map((e) => e.className);
      assert(!left.length && !Object.hasOwn(other.newItemMenu, "open"), `sobrou algo nosso: ${left.slice(0, 3).join(" | ")}`);
    });
    await check("base em nota: só o que é do item; adicionar cria nele", async () => {
      store.update(act, { title: "Recrutamento" }); // o filtro da nota usa o nome
      const note = await until("nota com base", () => app.vault.getFileByPath(`${DIR}/base-em-nota.md`), 8000);
      await leaf.openFile(note, { state: { mode: "preview" } });
      const el = await until("base na nota", () => leaf.view.containerEl.querySelector(".markdown-preview-view .bases-view .wi-bases-title")?.closest(".bases-view"));
      const inside = store.index.subtree(act).length;
      const view = [...plugin.mounted].find((m) => m.scrollEl === el);
      assert(view.queryController.results.size === inside, `${view.queryController.results.size} de ${inside}`);
      el.scrollLeft = 9999;
      await sleep(150);
      const line = view.rows.find((r) => r.entry.wi.item.id !== act);
      const gap = line.el.querySelector(".wi-bases-actions").getBoundingClientRect().left - line.cells.at(-1).el.getBoundingClientRect().right;
      assert(el.scrollWidth <= el.clientWidth || gap >= -1, `os botões cobrem ${-gap} px da última coluna`);
      el.parentElement.querySelector(".wi-bases-foot .wi-bases-new").click();
      const input = await until("linha nova", () => el.querySelector(".wi-draft-title"));
      input.value = "Criado na nota";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await until("item no lugar certo", () => store.children(act).some((i) => i.title === "Criado na nota"));
      input.blur();
    });
    await check("base: New de baixo é igual ao de cima e fica na esquerda, logo após a tabela", async () => {
      const box = [...leaf.view.containerEl.querySelectorAll(".markdown-preview-view .wi-bases-foot")].find((f) => f.isShown());
      const low = box.querySelector(".wi-bases-new");
      const top = box.parentElement.querySelector(".bases-toolbar-new-item-menu .text-icon-button");
      assert(low.textContent === top.textContent && low.querySelector("svg") && box.firstElementChild === low, "não é a cópia do New");
      const [b, l, v] = [box, low, box.previousElementSibling].map((e) => e.getBoundingClientRect());
      assert(l.left - b.left < 12 && Math.abs(b.top - v.bottom) <= 1, `esquerda ${l.left - b.left}, abaixo ${b.top - v.bottom}`);
    });
    await check("base em nota: lembra a visualização ao reabrir", async () => {
      const kept = { ...plugin.tabs };
      const shown = (sel) => leaf.view.containerEl.querySelector(`.markdown-preview-view ${sel}`);
      [...plugin.mounted].find((m) => m.scrollEl === shown(".bases-view")).queryController.selectView("Quadro");
      await until("quadro na nota", () => shown(".wi-kanban"));
      const file = leaf.view.file;
      await leaf.openFile(app.vault.getFileByPath(`${DIR}/table.md`), { state: { mode: "preview" } });
      await until("outra nota", () => !shown(".bases-view"));
      await leaf.openFile(file, { state: { mode: "preview" } });
      await until("quadro de volta", () => shown(".wi-kanban") && picker(shown(".bases-header")).textContent === "Quadro");
      plugin.tabs = kept;
    });
    const HUB = "work-items-hub-base";
    const openHub = async () => {
      await leaf.setViewState({ type: HUB, active: true });
      return until("hub", () => leaf.view.tab?.controller.view && leaf.view.tab.controller);
    };
    await check("hub: abre sem arquivo, com as visualizações da base e o estilo da aba do Bases", async () => {
      const files = app.vault.getFiles().length;
      const h = await openHub();
      assert(h.getQueryViewNames().join() === "Início,Tabela,Quadro,Cronograma,Calendário", h.getQueryViewNames().join());
      await until("cartões", () => leaf.view.contentEl.querySelector(".wi-view-dashboard")?.childElementCount);
      for (const [name, sel] of [["Tabela", ".wi-bases-title"], ["Quadro", ".wi-kanban"], ["Cronograma", ".wi-gantt-row"], ["Calendário", ".wi-view-calendar *"]]) {
        h.selectView(name);
        await until(`hub: ${name}`, () => h.viewContainerEl.querySelector(sel));
      }
      h.selectView("Tabela");
      await until("todos os itens", () => h.view.type === "work-items-table" && h.results.size === store.index.all().length);
      assert(getComputedStyle(leaf.view.contentEl).padding === "0px", "sem o estilo da aba do Bases");
      assert(leaf.view.containerEl.parentElement.querySelectorAll(":scope > .workspace-leaf-content").length === 1, "a aba nativa emprestada ficou à vista");
      assert(app.vault.getFiles().length === files, "criou arquivo");
    });
    await check("hub: Cmd+F abre a busca", async () => {
      app.workspace.setActiveLeaf(leaf, { focus: true });
      app.commands.executeCommandById("editor:open-search");
      const h = leaf.view.tab.controller;
      await until("busca", () => leaf.view.contentEl.querySelector(".bases-search-row")?.isShown());
      h.searchMenu.close();
    });
    await check("hub: colunas, visualização aberta e grupos recolhidos voltam ao reabrir", async () => {
      let h = leaf.view.tab.controller;
      const key = "bases-smoke";
      h.getViewConfig().setOrder(["note.title", "note.status"]);
      h.getViewConfig().setGroupBy({ property: "note.status", direction: "ASC" });
      await until("guardou", () => plugin.hub?.view === "Tabela" && plugin.hub.config.includes("groupBy"));
      h.getGroupFolds().add(key);
      h.saveGroupFolds();
      await leaf.setViewState({ type: "empty" });
      h = await openHub();
      assert(h.viewName === "Tabela" && h.getViewConfig().getOrder().join() === "note.title,note.status", `${h.viewName}: ${h.getViewConfig().getOrder()}`);
      const folds = h.getGroupFolds();
      const kept = folds.has(key);
      folds.delete(key);
      h.saveGroupFolds();
      assert(kept, "esqueceu os grupos recolhidos");
    });
    await check("hub: duas abas abertas mostram a mesma configuração", async () => {
      const second = app.workspace.getLeaf("tab");
      try {
        await second.setViewState({ type: HUB, active: true });
        const other = await until("segunda aba", () => second.view.tab?.controller);
        leaf.view.tab.controller.getViewConfig().setOrder(["note.title"]);
        await until("mesma configuração", () => other.getViewConfig().getOrder().join() === "note.title");
      } finally {
        second.detach();
      }
    });
    await check("hub: o seletor só oferece as nossas visualizações", async () => {
      const { names } = await layouts(leaf.view.tab.controller);
      assert(names.join() === "Tabela,Início,Quadro,Calendário,Gantt", names.join());
    });
    await check("hub: as fixas ficam acima da linha, sem layout, duplicar, padrão nem excluir; as criadas entram embaixo", async () => {
      const h = leaf.view.tab.controller;
      const { menu } = h.viewMenu.toolbarItem;
      const FIXED = "Início,Tabela,Quadro,Cronograma,Calendário";
      const page = () => menu.pageStack.at(-1);
      const open = () => {
        menu.setOpen(false);
        menu.setOpen(true);
        return page();
      };
      const group = (name) => [...menu.menuEl.querySelectorAll(`[data-group="${name}"] .bases-toolbar-menu-item`)];
      const names = (name) => group(name).map((e) => e.textContent).join();
      const configure = (name) => {
        const picker = open();
        picker.handleNext(h.query.views.find((v) => v.name === name));
        return page();
      };
      const add = async (name) => {
        open();
        h.viewMenu.promptForAddView();
        const form = page();
        const input = form.formEl.querySelector("input");
        input.value = name;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        form.saveEdits();
        await until(`criou ${name}`, () => h.viewName === name);
      };
      const kept = plugin.hub;
      try {
        // abrir e fechar "Add view", como no cenário anterior, já cria uma
        plugin.hub = null;
        leaf.view.reload();
        open();
        assert(names("wi-fixed") === FIXED && !group("views").length, `${names("wi-fixed")} | ${names("views")}`);
        assert(!group("wi-fixed")[0].querySelector(".bases-toolbar-menu-item-icon"), "Início com seta de configurar");
        assert(!configure("Início").renderForm, "abriu a configuração do Início");
        for (const name of FIXED.split(",").slice(1)) {
          const form = configure(name);
          assert(form.formEl.querySelector("input").value === name, `${name}: sem o nome`);
          assert(!form.formEl.querySelector(".combobox-button") && !form.moreButton, `${name}: dá para trocar o layout ou excluir`);
        }
        assert(configure("Cronograma").formEl.querySelectorAll(".input-row").length === 3, "sumiram as opções do Cronograma");
        await add("Minha A");
        await add("Minha B");
        open();
        assert(names("wi-fixed") === FIXED && names("views") === "Minha A,Minha B", `${names("wi-fixed")} | ${names("views")}`);
        assert(parseFloat(getComputedStyle(group("views")[0].parentElement).borderTopWidth) > 0, "sem a linha");
        const form = configure("Minha B");
        assert(form.formEl.querySelector(".combobox-button"), "a criada perdeu o layout");
        const added = { items: [], addSections() {}, addItem(run) {
          const item = { iconEl: document.createElement("div") };
          for (const m of ["setTitle", "setSection", "setChecked", "setWarning"]) item[m] = () => item;
          item.setIcon = (icon) => (item.iconEl.append(Object.assign(document.createElement("i"), { className: icon })), item);
          item.onClick = (click) => ((item.click = click), item);
          run(item);
          added.items.push(item);
          return added;
        } };
        form.addActions(added);
        assert(added.items.length === 2, `${added.items.length} ações numa visualização criada`);
        // arrastar: a posição que o Bases informa é a de dentro do grupo
        const item = open().chooser.values.findIndex((v) => v.config?.name === "Minha B");
        const icon = menu.menuEl.querySelectorAll(".bases-toolbar-menu-item")[item].querySelector(".bases-toolbar-menu-item-info-icon");
        const from = icon.getBoundingClientRect();
        const to = group("views")[0].getBoundingClientRect();
        const fire = (el, type, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, pointerType: "mouse", isPrimary: true, clientX: from.x + 4, clientY: y }));
        fire(icon, "pointerdown", from.y + 4);
        for (const y of [from.y - 4, to.y + 6, to.y + 2]) {
          fire(document, "pointermove", y);
          await sleep(40);
        }
        fire(document, "pointerup", to.y + 2);
        await until("ordem nova", () => h.getQueryViewNames().join() === `${FIXED},Minha B,Minha A`);
        // excluir
        open();
        configure("Minha A");
        const del = { ...added, items: [] };
        del.addItem = (run) => (added.addItem(run), del.items.push(added.items.at(-1)), del);
        page().addActions(del);
        del.items.at(-1).click();
        await until("excluiu", () => h.getQueryViewNames().join() === `${FIXED},Minha B`);
        assert(plugin.hub.config.includes("Minha B") && plugin.hub.config.match(/fixed: true/g)?.length === 5, "não guardou");
      } finally {
        menu.setOpen(false);
        plugin.hub = kept;
        leaf.view.reload();
        h.selectView("Tabela");
      }
    });
    await check("filtro: oferece as propriedades dos itens e sugere os nomes dos projetos; na base de notas, nada muda", async () => {
      const h = leaf.view.tab.controller;
      const kept = plugin.hub;
      app.workspace.setActiveLeaf(leaf, { focus: true });
      h.selectView("Tabela");
      const menu = h.filterMenu.toolbarItem.menu;
      const options = () => [...document.querySelectorAll(".suggestion-item")].filter((e) => e.offsetParent);
      const label = (e) => (e.querySelector(".suggestion-title") ?? e).textContent.trim();
      const pick = async (name) => (await until(`opção ${name}`, () => options().find((e) => label(e) === name))).click();
      try {
        await until("sem filtro", () => h.results.size === store.index.all().length);
        await sleep(150); // trocar de visualização refaz as linhas do filtro
        menu.setOpen(true);
        const row = await until("linha do filtro", () => h.filterMenu.viewSection.sectionEl.querySelector(".filter-statement"));
        row.querySelector(".filter-property-select").click();
        await until("propriedades", () => options().length > 3);
        const names = options().map(label);
        for (const n of ["Nome", "Tipo", "Status", "Projeto", "Dentro de", "Fim"]) assert(names.includes(n), `falta ${n}: ${names}`);
        assert(!names.some((n) => ["aliases", "cssclasses", "tags"].includes(n)), `sobrou propriedade de nota: ${names}`);
        await pick("Projeto");
        const input = await until("campo do valor", () => row.querySelector(".filter-rhs-container [contenteditable]"));
        const title = store.get(PROJECT).title;
        input.textContent = title.slice(0, 6);
        await until("sugestão do projeto", () => {
          // o foco ainda está voltando da lista de propriedades, e com a janela atrás de outra o evento não vem
          input.focus();
          for (const e of [new FocusEvent("focus"), new InputEvent("input", { bubbles: true })]) input.dispatchEvent(e);
          return options().some((e) => label(e) === title);
        });
        await pick(title);
        input.blur();
        const inside = store.index.all().filter((i) => store.index.projectOf(i.id)?.id === PROJECT).length;
        await until("só o projeto", () => h.results.size === inside);
        assert(plugin.hub.config.includes("project"), "não guardou o filtro");
      } finally {
        menu.setOpen(false);
        plugin.hub = kept;
        leaf.view.reload();
        h.selectView("Tabela");
      }
      const other = app.workspace.getLeaf("tab");
      try {
        await other.openFile(app.vault.getAbstractFileByPath(`${DIR}/notas.base`));
        const n = other.view.controller;
        await until("base de notas", () => n.view);
        assert(n.app === app && n.filterMenu.filterEditor.app === app, "a base de notas ficou com as propriedades dos itens");
        // a mesma aba passa de uma base para a outra
        await other.openFile(app.vault.getAbstractFileByPath(`${DIR}/itens.base`));
        const c = other.view.controller;
        await until("base de itens", () => c.app !== app);
        c.selectView("Nativa");
        await until("de volta às notas", () => c.app === app && c.filterMenu.filterEditor.app === app);
      } finally {
        other.detach();
        app.workspace.setActiveLeaf(leaf, { focus: true });
      }
    });
    await check("hub: no Início, a barra só tem a contagem e o New; a busca não vem junto", async () => {
      const h = leaf.view.tab.controller;
      const bar = () => [...h.viewHeaderEl.querySelectorAll(".bases-toolbar-item")].filter((e) => e.offsetParent).map((e) => e.className.match(/bases-toolbar-(views-menu|result-count|new-item-menu)/)?.[1] ?? e.className).join();
      h.selectView("Tabela");
      assert(bar().includes("sort"), "a Tabela perdeu a barra");
      h.searchMenu.open();
      h.updateSearchQuery("nada tem este nome");
      h.selectView("Início");
      await until("cartões", () => h.viewContainerEl.querySelector(".wi-dash-card"));
      assert(bar() === "views-menu,result-count,new-item-menu", bar());
      app.workspace.setActiveLeaf(leaf, { focus: true });
      app.commands.executeCommandById("editor:open-search");
      await sleep(50);
      assert(!h.getSearchQuery() && !leaf.view.contentEl.querySelector(".bases-search-row").isShown(), "a busca continuou valendo");
      h.viewHeaderEl.querySelector(".bases-toolbar-new-item-menu .text-icon-button").click();
      (await newItem()).close();
      h.selectView("Tabela");
      assert(bar().includes("sort"), "a Tabela ficou sem a barra");
    });
    await check("hub: sem o Bases, só a tabela e os botões dão lugar ao aviso; ligar por ele traz tudo de volta", async () => {
      const bases = app.internalPlugins.getPluginById("bases");
      const tabs = () => app.workspace.getLeavesOfType("bases").length;
      const before = tabs();
      const command = () => !!app.commands.commands["work-items:new-base"];
      // o cenário das duas abas pode ter deixado outra na frente, e bloco escondido não se desenha
      app.workspace.setActiveLeaf(leaf, { focus: true });
      try {
        bases.disable();
        const el = leaf.view.contentEl;
        const hub = await until("hub sem o Bases", () => leaf.view.offline);
        assert(!command() && !el.querySelector(".bases-toolbar-filter-menu"), "sobrou algo do Bases");
        for (const [name, sel] of [["Início", ".wi-view-dashboard > div > *"], ["Cronograma", ".wi-gantt-row"], ["Calendário", ".wi-view-calendar > div > *"], ["Quadro", ".wi-kanban [data-id]"]]) {
          hub.select(name);
          await until(`sem o Bases: ${name}`, () => el.querySelector(sel));
          assert(picker(el).textContent === name && !!el.querySelector(".wi-hub-off-bar button") === (name !== "Início") && !el.querySelector(".wi-hub-off"), `${name}: barra errada`);
        }
        el.querySelector(".bases-toolbar-new-item-menu .text-icon-button").click();
        const input = await until("linha nova", () => el.querySelector(".wi-draft-title"));
        input.value = "Criado sem o Bases";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        const made = await until("item gravado", () => store.index.all().find((i) => i.title === "Criado sem o Bases"));
        await until("disco", () => disk(made.id));
        input.blur();
        hub.select("Tabela");
        const button = await until("aviso no lugar da tabela", () => el.querySelector(".bases-view > .wi-hub-off button"));
        assert(el.querySelector(".wi-hub-off-bar button") && plugin.hub.view === "Tabela", "sem aviso na barra, ou não lembrou a visualização");
        button.click();
        await until("Bases ligado pelo botão", () => bases.enabled);
      } finally {
        if (!bases.enabled) await bases.enable();
      }
      const h = await until("tela do Bases de volta", () => leaf.view.tab?.controller.view?.type.startsWith("work-items-") && leaf.view.tab.controller);
      assert(h.viewName === "Tabela", `voltou em ${h.viewName}`);
      await until("itens", () => h.results.size === store.index.all().length);
      assert(!leaf.view.contentEl.querySelector(".wi-hub-off-bar") && command(), "não voltou por inteiro");
      await until("abas do Bases de volta", () => tabs() === before);
      const { names } = await layouts(h);
      assert(names.join() === "Tabela,Início,Quadro,Calendário,Gantt", names.join());
    });
    await check("hub com abas: trocar, criar, renomear, reordenar, duplicar e excluir; o comando volta ao seletor", async () => {
      const kept = plugin.hub;
      const toggle = async (sel) => {
        app.commands.executeCommandById("work-items:toggle-hub-tabs");
        await until(sel, () => leaf.view.contentEl.querySelector(sel)?.offsetParent && leaf.view.tab?.controller.view);
      };
      const el = leaf.view.contentEl;
      const boxes = () => [...el.querySelectorAll(".wi-hub-tab")];
      const names = () => boxes().map((e) => e.textContent).join();
      const box = (name) => boxes().find((e) => e.textContent === name);
      const active = () => el.querySelector(".wi-hub-tab.is-active")?.textContent;
      const FIXED = "Início,Tabela,Quadro,Cronograma,Calendário";
      try {
        plugin.hub = null;
        await toggle(".wi-hub-tabs");
        const h = leaf.view.tab.controller;
        const { menu } = h.viewMenu.toolbarItem;
        const form = () => menu.pageStack.at(-1);
        const rename = (name) => {
          const input = form().formEl.querySelector("input");
          input.value = name;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          form().saveEdits();
        };
        assert(names() === FIXED && !el.querySelector(".wi-hub-tabs-line"), names());
        assert(!picker(el).offsetParent, "o seletor continua à vista");
        h.selectView("Início");
        box("Início").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        assert(active() === "Início" && !box("Início").querySelector(".clickable-icon") && !menu._isOpen, "Início com configuração");
        for (const [name, sel] of [["Quadro", ".wi-kanban"], ["Cronograma", ".wi-gantt-row"], ["Tabela", ".wi-bases-title"]]) {
          box(name).querySelector("button").click();
          await until(name, () => active() === name && h.viewContainerEl.querySelector(sel));
        }
        for (const name of ["Aba A", "Aba B"]) {
          el.querySelector(".wi-hub-tabs > .clickable-icon").click();
          assert(form().formEl.querySelector(".combobox-button"), "a nova não deixa escolher o layout");
          rename(name);
          await until(name, () => active() === name);
          assert(menu.parentEl === box(name), "o formulário não acompanhou a aba nova");
          await sleep(20);
          assert(menu.menuEl.getBoundingClientRect().width > 0, "o formulário sumiu");
          menu.setOpen(false);
        }
        assert(names() === `${FIXED},Aba A,Aba B` && el.querySelector(".wi-hub-tabs-line"), names());
        const [a, b] = [box("Aba A"), box("Aba B")];
        const fire = (target, type, x) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, dataTransfer: new DataTransfer() }));
        const left = a.getBoundingClientRect().left + 2;
        fire(b, "dragstart", 0);
        fire(a, "dragover", left);
        fire(a, "drop", left);
        await until("reordenou", () => names() === `${FIXED},Aba B,Aba A`);
        // o direito em outra aba, com um formulário aberto, troca de formulário
        box("Aba B").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        box("Aba A").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        assert(menu._isOpen && form().view.name === "Aba A" && active() === "Aba A", "não abriu a configuração da outra aba");
        const tab = box("Aba A");
        rename("Aba C");
        assert(tab.isConnected && active() === "Aba C", "renomear refez as abas");
        const act = (icon) => {
          const items = [];
          const actions = { items, addSections() {}, addItem(run) {
            const item = { iconEl: document.createElement("div") };
            for (const m of ["setTitle", "setSection", "setChecked", "setWarning"]) item[m] = () => item;
            item.setIcon = (name) => ((item.icon = name), item);
            item.onClick = (click) => ((item.click = click), item);
            run(item);
            items.push(item);
            return actions;
          } };
          form().addActions(actions);
          items.find((i) => i.icon === icon).click();
        };
        act("lucide-files");
        await sleep(20);
        assert(menu._isOpen && form().renderForm, "duplicar não abriu o formulário da cópia");
        rename("Cópia");
        await until("duplicou", () => active() === "Cópia");
        act("lucide-trash-2");
        await until("excluiu e fechou", () => names() === `${FIXED},Aba B,Aba C` && !menu._isOpen);
        const bases = app.internalPlugins.getPluginById("bases");
        try {
          bases.disable();
          await until("abas sem o Bases", () => leaf.view.offline && names() === `${FIXED},Aba B,Aba C`);
          box("Quadro").querySelector("button").click();
          await until("quadro sem o Bases", () => active() === "Quadro" && el.querySelector(".wi-kanban"));
          assert(!el.querySelector(".wi-hub-tabs > .clickable-icon"), "oferece criar sem o Bases");
        } finally {
          await bases.enable();
        }
        await until("Bases de volta", () => leaf.view.tab?.controller.view && active() === "Quadro");
        await toggle(".bases-toolbar-views-menu");
        assert(!el.querySelector(".wi-hub-tabs") && picker(el).textContent === "Quadro", "não voltou ao seletor na mesma visualização");
      } finally {
        plugin.settings.hubViews = "menu";
        plugin.hub = kept;
        leaf.view.mount();
      }
    });
    await check("hub antigo continua abrindo", async () => {
      await leaf.setViewState({ type: "work-items-hub", active: true });
      await until("hub antigo", () => leaf.view.getDisplayText() === "Hub antigo" && leaf.view.contentEl.querySelector(".wi-hub-filters"));
    });
    await check("painel: o caminho leva ao pai ali mesmo e o sumário volta ao filho; projeto não tem caminho", async () => {
      const child = store.children(act)[0];
      await leaf.setViewState({ type: "work-items-item", active: true, state: { item: child.id } });
      const el = leaf.view.containerEl;
      const shows = (id) => el.querySelector(".wi-item-title")?.value === store.get(id).title;
      await until("filho", () => shows(child.id));
      // o clique usa o primeiro painel aberto; se já havia outro, ele volta ao que mostrava
      const panel = app.workspace.getLeavesOfType("work-items-item")[0];
      const kept = panel === leaf ? null : panel.getViewState();
      const top = panel.view.containerEl;
      [...el.querySelectorAll(".wi-panel-path a")].at(-1).click();
      // o Obsidian ignora uma troca pedida no mesmo instante em que faz outra
      await until("pai no painel", () => !panel.working && top.querySelector(".wi-item-title")?.value === store.get(act).title);
      top.querySelector(".wi-panel-path a").click();
      const project = store.index.projectOf(act);
      await until("projeto no painel", () => top.querySelector(".wi-item-title")?.value === project.title);
      assert(!top.querySelector(".wi-crumbs") && top.querySelector(".wi-panel-head .wi-menu-btn"), "sobrou caminho ou faltou o menu");
      await until("troca terminada", () => !panel.working);
      const rows = [...top.querySelectorAll(".wi-summary-list > .tree-item > [data-id]")].map((r) => r.dataset.id);
      assert(rows.join() === store.children(project.id).map((i) => i.id).join(), `sumário: ${rows.join()}`);
      const line = () => top.querySelector(`.wi-summary [data-id="${act}"]`);
      const inTree = () => line().parentElement.querySelectorAll(".tree-item-children [data-id]").length;
      const many = inTree();
      assert(many >= store.children(act).length, `${many} linhas dentro da atividade`);
      line().querySelector(".collapse-icon").click();
      assert(inTree() === 0 && top.querySelector(".wi-item-title").value === project.title, "a seta não recolheu, ou abriu o item");
      store.update(project.id, { status: project.status === "doing" ? "todo" : "doing" });
      const drawn = line();
      await until("redesenho", () => line() !== drawn);
      assert(inTree() === 0, "o redesenho esqueceu o que estava recolhido");
      top.querySelector(".wi-summary-all").click();
      if (!inTree()) top.querySelector(".wi-summary-all").click();
      const every = store.index.subtree(project.id).length;
      assert(top.querySelectorAll(".wi-summary-list [data-id]").length === every, "expandir tudo deixou item de fora");
      line().click();
      await until("avançou pelo sumário", () => !panel.working && top.querySelector(".wi-item-title")?.value === store.get(act).title);
      assert(top.querySelector(`.wi-summary [data-id="${child.id}"]`), "o filho não está no sumário");
      if (kept) await panel.setViewState(kept);
    });
    await check("descrição: editor Markdown grava ao sair, sem redesenhar enquanto se digita", async () => {
      await leaf.setViewState({ type: "work-items-item", active: true, state: { item: act } });
      const editor = () => leaf.view.containerEl.querySelector(".wi-desc-editor .cm-content");
      const el = await until("editor", editor);
      el.focus();
      const text = "# Título\n\n- [ ] tarefa **forte**\n- [[table]]";
      app.workspace.activeEditor.editor.setValue(text);
      store.update(act, { status: "blocked" });
      await sleep(200);
      assert(editor() === el, "redesenhou no meio da digitação");
      assert(store.get(act).description !== text, "gravou antes de sair");
      el.blur();
      await until("disco", async () => (await disk(act)).description === text);
      const fresh = await until("redesenho ao sair", () => editor() !== el && editor());
      assert(fresh.querySelector(".cm-strong, strong") && fresh.querySelector("input.task-list-item-checkbox"), "não desenha o Markdown");
      fresh.focus();
      app.workspace.activeEditor.editor.setValue("trocou de item");
      const other = store.index.all().find((i) => i.id !== act).id;
      const kept = store.get(other).description;
      await leaf.setViewState({ type: "work-items-item", active: true, state: { item: other } });
      await until("gravou no item certo", async () => (await disk(act)).description === "trocou de item");
      assert(store.get(other).description === kept, "gravou no item errado");
    });
  } catch (e) {
    results.push({ name: "preparo", ok: false, info: String(e?.stack ?? e) });
  } finally {
    leaf?.detach();
    if (back) app.workspace.setActiveLeaf(back);
    await plugin.store.flush();
    plugin.tables = real.tables;
    plugin.hub = real.hub;
    plugin.settings.hubViews = real.hubViews;
    for (const l of app.workspace.getLeavesOfType("work-items-hub-base")) l.view.mount?.();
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
