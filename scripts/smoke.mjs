// Smoke das views no Obsidian real (o app precisa estar aberto com o vault Vault/).
// Usa dados próprios em Vault/_smoke/, pasta criada aqui e apagada no fim: os dados e as configurações do usuário não são alterados.
// Uso: npm run build && npm run smoke. Com um texto (npm run smoke -- calendário), só os cenários que o têm no nome.
// Logo depois do build, espere o hot-reload: ele troca o plugin no meio do teste.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
async function inApp(DIR, VIEWS, PROJECT, only) {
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
    if (only && !name.includes(only)) return;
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
  /** Aponta o plugin para outra pasta de dados. */
  const useData = async (folder) => {
    await plugin.store.flush();
    plugin.dataFolder = folder;
    plugin.openStore();
    await plugin.ready;
    plugin.emitChange();
  };
  const real = { folder: plugin.dataFolder, saveData: plugin.saveData, capture: Element.prototype.setPointerCapture, tables: plugin.tables, hub: plugin.hub, hubViews: plugin.settings.hubViews, itemPages: plugin.settings.itemPages };
  // os grupos recolhidos do hub ficam no aparelho, não na configuração, e o hub do teste usa os mesmos
  const FOLDS = "bases-group-fold-work-items/hub.base";
  const folds = app.loadLocalStorage(FOLDS);
  const back = app.workspace.activeLeaf;
  const WIDTH = "work-items-panel-width";
  const side = { dock: app.workspace.rightSplit, size: app.workspace.rightSplit.size, saved: app.loadLocalStorage(WIDTH) };
  const setSide = (size) => {
    side.dock.setSize(size);
    if (plugin.panelWidth.shown) plugin.panelWidth.shown.size = size;
  };
  const FOLD = { props: "work-items-panel-closed-props", summary: "work-items-panel-closed-items", insights: "work-items-panel-closed-insights" };
  const folded = Object.fromEntries(Object.entries(FOLD).map(([part, key]) => [part, app.loadLocalStorage(key)]));
  // as da página do hub são lidas quando ela é criada, e a do teste é outra aba
  const PAGE = ["row", "notes", "views"].map((part) => `work-items-panel-closed-${part}`);
  const pageFolds = PAGE.map((key) => app.loadLocalStorage(key));
  const setFolds = (to) => {
    for (const [part, key] of Object.entries(FOLD)) {
      app.saveLocalStorage(key, to[part] ?? null);
      for (const l of app.workspace.getLeavesOfType("work-items-item")) if (l.view.page) l.view.page.block[part].closed = to[part] === true;
    }
  };
  // o painel volta ao item em que estava, e não fica num da amostra
  const panels = app.workspace.getLeavesOfType("work-items-item").map((l) => ({ l, state: l.getViewState() }));
  let leaf = null;
  let root = null;
  /** O que o teste troca no app, para desfazer no fim. */
  const undo = [];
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
    // o que muda no app do usuário fica aqui dentro: volta ao que era mesmo que algo quebre
    app.saveLocalStorage(FOLDS, null);
    // com a barra lateral larga, as tabelas do teste não teriam lugar para todas as colunas
    setSide(Math.min(side.size, 300));
    // recolhidas, as partes do painel esconderiam os campos que o teste procura
    setFolds({});
    for (const key of PAGE) app.saveLocalStorage(key, null);
    plugin.saveData = async () => {};
    plugin.hub = null;
    plugin.tables = {};
    Element.prototype.setPointerCapture = function (id) {
      if (id !== 77) real.capture.call(this, id); // ponteiro sintético não pode ser capturado
    };
    plugin.settings.hubViews = "menu";
    plugin.settings.itemPages = "panel";
    await useData(DIR);
    const store = plugin.store;
    leaf = app.workspace.getLeaf("tab");
    app.workspace.setActiveLeaf(leaf, { focus: true });

    // Aberto e fechado no mesmo instante, um menu do Bases liga o ouvinte do "clique fora" depois de fechar e nunca o
    // tira: a tela inteira ficaria na memória do app, e dezenas de rodadas o deixariam lento.
    await leaf.openFile(await until("base", () => app.vault.getFileByPath(`${DIR}/itens.base`), 8000));
    const menus = Object.getPrototypeOf((await until("menus do Bases", () => leaf.view.controller?.viewMenu?.toolbarItem?.menu)));
    const { registerOnClickOutside } = menus;
    menus.registerOnClickOutside = function () {
      if (this._isOpen) registerOnClickOutside.call(this);
    };
    undo.push(() => (menus.registerOnClickOutside = registerOnClickOutside));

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
      assert(getComputedStyle(bar).cursor === "default" && getComputedStyle(bar.querySelector(".wi-gantt-handle")).cursor === "ew-resize", `cursor parado: ${getComputedStyle(bar).cursor}`);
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

    await check("calendário: na nota a semana cresce com o que tem, com quem começa antes em cima", async () => {
      await show("calendar");
      const weeks = [...root.querySelectorAll(".wi-cal-week")];
      const lanes = weeks.map((w) => Number(w.dataset.lanes));
      assert(Math.max(...lanes) > 3 && lanes.every((n) => n >= 3 && n <= 8), `faixas: ${lanes}`);
      const full = weeks.find((w) => Number(w.dataset.lanes) === Math.max(...lanes));
      const bars = [...full.querySelectorAll(".wi-cal-bar")];
      const bottom = full.getBoundingClientRect().bottom;
      assert(bars.every((b) => b.getBoundingClientRect().bottom <= bottom + 1), "barra fora da semana");
      const start = (b) => {
        const i = store.get(b.dataset.id);
        // feitos e cancelados vêm depois de todos
        return Date.parse((i.start ?? i.end).slice(0, 10)) + (["done", "cancelled"].includes(i.status) ? 1e15 : 0);
      };
      // a cor é o status, também na semana em que o item só continua; projeto e atividade, mais fortes
      const looks = new Map();
      for (const b of root.querySelectorAll(".wi-cal-bar:not(:hover)")) {
        const { type, status } = store.get(b.dataset.id);
        const key = `${status} ${["project", "activity"].includes(type) ? "forte" : "claro"}`;
        looks.set(key, (looks.get(key) ?? new Set()).add(getComputedStyle(b).backgroundColor));
      }
      const colors = [...looks.values()].map((c) => [...c].join());
      assert([...looks.values()].every((c) => c.size === 1) && new Set(colors).size === colors.length, `cores: ${[...looks.keys()].join()} = ${colors.join(" | ")}`);
      const top = bars.filter((b) => b.style.gridRow.startsWith("2"));
      assert(top.some((b) => start(b) === Math.min(...bars.map(start))), "quem começa antes não está em cima");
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

    // ---------- modos do calendário ----------
    const pad2 = (n) => String(n).padStart(2, "0");
    const nowDay = () => {
      const d = new Date();
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    };
    const calMode = async (mode, sel) => {
      if (!root.querySelector(`.wi-cal-modes [data-mode="${mode}"].is-active`)) root.querySelector(`.wi-cal-modes [data-mode="${mode}"]`).click();
      return until(`modo ${mode}`, () => root.querySelector(`.wi-cal-modes [data-mode="${mode}"].is-active`) && root.querySelector(sel));
    };
    /** Põe a hora no meio da área que rola e diz onde ela está na tela. */
    const hourAt = async (day, minutes) => {
      await sleep(100); // o redesenho pendente troca as colunas
      const column = root.querySelector(`.wi-time-day[data-day="${day}"]`);
      const view = root.querySelector(".wi-time-scroll");
      view.scrollTop = (minutes / 1440) * column.offsetHeight - view.clientHeight / 2;
      root.scrollIntoView({ block: "start" });
      await sleep(50);
      const c = column.getBoundingClientRect();
      return [c.left + c.width / 2, c.top + (minutes / 1440) * c.height];
    };
    const slots = (id) => store.get(id).slots.map((s) => `${s.start} ${s.end}`).join();
    await check("calendário, modos: cada um se desenha, as teclas trocam e a escolha fica", async () => {
      await show("calendar");
      assert(root.querySelector('[data-mode="month"].is-active'), "não abriu no mês");
      for (const [mode, sel, n] of [["day", ".wi-time-day", 1], ["days", ".wi-time-day", 3], ["week", ".wi-time-day", 7], ["year", ".wi-year-month", 12], ["list", ".wi-cal-page > *", 1], ["month", ".wi-cal-weekdays", 1]]) {
        await calMode(mode, sel);
        assert(root.querySelectorAll(sel).length === n, `${mode}: ${root.querySelectorAll(sel).length} de ${n}`);
      }
      const press = (key) => root.querySelector(".wi-cal-main").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      press("s");
      await until("S = semana", () => root.querySelectorAll(".wi-time-day").length === 7);
      const first = () => root.querySelector(".wi-time-day").dataset.day;
      const was = first();
      press("j");
      assert(first() === addDays(was, 7), "J não avançou uma semana");
      press("h");
      assert(first() === was && root.querySelector(".wi-time-now"), "H não voltou a hoje");
      await show("kanban");
      await show("calendar");
      assert(root.querySelectorAll(".wi-time-day").length === 7, "esqueceu o modo");
      root.querySelector(`.wi-time-name[data-day="${nowDay()}"]`).click();
      await until("nome do dia abre o dia", () => root.querySelectorAll(".wi-time-day").length === 1);
    });
    await check("calendário, modos: tarefa ganha, move, estica e perde o horário sem mudar as datas; reunião muda de hora", async () => {
      await show("calendar");
      const day = nowDay();
      const t = store.create({ type: "task", title: "Com horário", parent_id: PROJECT, start: day, end: day });
      const m = store.create({ type: "meeting", title: "Encontro", parent_id: PROJECT, start: `${day}T10:10`, end: `${day}T11:10` });
      try {
        await calMode("day", ".wi-time-day");
        const block = (id) => root.querySelector(`.wi-time-block[data-id="${id}"]:not(.wi-dragging)`);
        const chip = await until("na faixa dia todo", () => root.querySelector(`.wi-time-top .wi-cal-bar[data-id="${t.id}"]`));
        assert(!root.querySelector(`.wi-time-top [data-id="${m.id}"]`) && block(m.id), "a reunião não está só na grade");
        // "+N" pode esconder a barra; aqui ela está à vista
        const [x, y] = await hourAt(day, 14 * 60 + 5);
        await drag(chip, x, y);
        await until("horário reservado", () => slots(t.id) === `${day}T14:00 ${day}T15:00` && block(t.id));
        await until("no disco", async () => (await disk(t.id))?.slots?.length === 1);
        const hour = root.querySelector(".wi-time-day").offsetHeight / 24;
        let [bx, by] = center(block(t.id));
        await drag(block(t.id), bx, by + hour * 1.5);
        await until("moveu", () => slots(t.id) === `${day}T15:30 ${day}T16:30` && block(t.id));
        await hourAt(day, 16 * 60 + 30); // perto da borda, a grade rolaria
        const end = block(t.id).querySelector('[data-mode="end"]');
        [bx, by] = center(end);
        await drag(end, bx, by + hour / 2);
        await until("esticou", () => slots(t.id) === `${day}T15:30 ${day}T17:00` && block(t.id));
        assert(store.get(t.id).start === day && store.get(t.id).end === day, "mexeu nas datas");
        // levado para a faixa de cima, deixa de ter hora
        const top = center(root.querySelector(".wi-time-top .wi-cal-week"));
        await drag(block(t.id), ...top);
        await until("sem horário", () => !slots(t.id) && !block(t.id));
        store.undo();
        await until("desfeito", () => slots(t.id) && block(t.id));
        block(t.id).focus();
        block(t.id).dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
        await until("Delete tira o horário", () => !slots(t.id));
        assert(store.get(t.id).end === day, "Delete apagou a data");
        await hourAt(day, 11 * 60);
        [bx, by] = center(block(m.id));
        await drag(block(m.id), bx, by + hour);
        await until("reunião", () => store.get(m.id).start === `${day}T11:10` && store.get(m.id).end === `${day}T12:10`);
      } finally {
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        store.remove(t.id);
        store.remove(m.id);
      }
    });
    await check("calendário, modos: horários no painel; mudar o início mantém a duração", async () => {
      const day = nowDay();
      const t = store.create({ type: "task", title: "No painel", start: day, end: day, slots: [{ start: `${day}T09:00`, end: `${day}T10:30` }] });
      const side = app.workspace.getRightLeaf(true);
      try {
        await side.setViewState({ type: "work-items-item", state: { item: t.id } });
        await app.workspace.revealLeaf(side);
        const box = () => side.view.containerEl.querySelector(".wi-slots");
        const hour = await until("campo", () => box()?.querySelector('[data-segment-type="hour"]'));
        hour.focus();
        for (let i = 0; i < 2; i++) document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
        document.activeElement.blur();
        await until("mudou junto", () => slots(t.id) === `${day}T11:00 ${day}T12:30`);
        (await until("adicionar", () => box()?.querySelector(".wi-slot-add"))).click();
        await until("dois horários", () => store.get(t.id).slots.length === 2 && box().querySelectorAll(".wi-slot").length === 2);
        box().querySelector('.wi-slot [aria-label="Remover horário"]').click();
        await until("um horário", () => store.get(t.id).slots.length === 1 && box().querySelectorAll(".wi-slot").length === 1);
        assert(store.get(t.id).end === day, "mexeu no prazo");
      } finally {
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        side.detach();
        store.remove(t.id);
      }
    });
    await check("calendário, modos: marcar no vazio cria com a hora marcada; quem se sobrepõe fica lado a lado", async () => {
      await show("calendar");
      const day = nowDay();
      const made = [];
      try {
        await calMode("day", ".wi-time-day");
        for (const [type, a, b, title] of [["meeting", 180, 270, "Marcada"], ["task", 210, 240, "Reservada"]]) {
          const [x, y] = await hourAt(day, a + 2);
          const h = root.querySelector(".wi-time-day").offsetHeight / 1440;
          const column = root.querySelector(".wi-time-day");
          // com outro bloco no caminho, começa ao lado dele
          ptr(column, "pointerdown", x, y);
          ptr(document, "pointermove", x, y + 10);
          ptr(document, "pointermove", x, y + (b - a - 4) * h);
          ptr(document, "pointerup", x, y + (b - a - 4) * h);
          const input = await until("rascunho", () => root.querySelector(".wi-time-day .wi-draft-title"));
          const select = root.querySelector(".wi-draft select");
          assert(select.value === "meeting", "não sugeriu reunião");
          select.value = type;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          input.value = title;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          const item = await until("gravado", () => store.index.all().find((i) => i.title === title));
          made.push(item.id);
          root.querySelector(".wi-draft-title")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          const time = type === "meeting" ? `${item.start} ${item.end}` : slots(item.id);
          assert(time === `${day}T${pad2(Math.floor(a / 60))}:${pad2(a % 60)} ${day}T${pad2(Math.floor(b / 60))}:${pad2(b % 60)}`, `${type}: ${time}`);
          if (type === "task") assert(!item.start && !item.end, "a tarefa ganhou prazo sozinha");
        }
        const [one, two] = await until("os dois", () => {
          const r = made.map((id) => root.querySelector(`.wi-time-block[data-id="${id}"]`)?.getBoundingClientRect());
          return r.every(Boolean) && r;
        });
        assert(one.right <= two.left + 1 || two.right <= one.left + 1, "um por cima do outro");
        // sem datas, mas com horário: aparece no mês, com a hora
        await calMode("month", ".wi-cal-weekdays");
        const slot = await until("no mês", () => root.querySelector(`.wi-cal-bar.mod-slot[data-id="${made[1]}"]`));
        assert(slot.textContent.includes("03:30"), slot.textContent);
      } finally {
        for (const id of made) store.remove(id);
      }
    });
    await check("calendário, modos: o ano conta prazos e abre o dia; a lista põe o que tem hora antes dos prazos", async () => {
      await show("calendar");
      const day = nowDay();
      const long = store.create({ type: "task", title: "Longa", parent_id: PROJECT, start: addDays(day, -40), end: day });
      const m = store.create({ type: "meeting", title: "Da lista", parent_id: PROJECT, start: `${day}T10:00`, end: `${day}T11:00` });
      try {
        await calMode("year", ".wi-year-month");
        const cell = (d) => root.querySelector(`.wi-year-day[data-day="${d}"]`);
        await until("conta", () => cell(day)?.title.includes("Longa"));
        const before = addDays(day, -20);
        assert(!cell(before)?.title.includes("Longa"), "contou o período inteiro");
        await calMode("list", ".wi-list-day");
        const rows = [...root.querySelector(`.wi-list-day[data-day="${day}"]`).querySelectorAll(".wi-list-row")].map((e) => e.textContent);
        const at = (t) => rows.findIndex((x) => x.includes(t));
        assert(at("Da lista") >= 0 && at("Da lista") < at("Longa"), rows.join(" | "));
        await calMode("year", ".wi-year-month");
        cell(day).click();
        await until("abriu o dia", () => root.querySelector(`.wi-time-day[data-day="${day}"]`));
      } finally {
        store.remove(long.id);
        store.remove(m.id);
      }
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
    await check("nota: os horários da tarefa que vira projeto ficam nela e voltam com a tarefa", async () => {
      const day = nowDay();
      const kept = [{ start: `${day}T09:00`, end: `${day}T10:30` }, { start: `${day}T14:00`, end: `${day}T15:00` }];
      const file = await app.vault.create(`${DIR}/Com horários.md`, "Texto.\n");
      let id = store.create({ type: "task", title: "Com horários", slots: kept }).id;
      try {
        id = store.changeType(id, "project").id;
        await store.moveProjectToNote(id, file.path);
        await store.flush();
        const fm = await until("propriedade na nota", () => app.metadataCache.getFileCache(file)?.frontmatter?.slots && app.metadataCache.getFileCache(file).frontmatter);
        assert(JSON.stringify(fm.slots) === JSON.stringify(kept.map((s) => `${s.start}/${s.end}`)), `gravou ${JSON.stringify(fm.slots)}`);
        // relido da nota, como ao abrir o Obsidian
        await app.fileManager.processFrontMatter(file, (f) => void (f.status = "doing"));
        await until("releitura", () => store.get(id).status === "doing");
        id = store.changeType(id, "task").id;
        await store.flush();
        assert(JSON.stringify((await disk(id)).slots) === JSON.stringify(kept), "os horários não voltaram");
      } finally {
        store.remove(id);
        await store.flush();
      }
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
    await check("base: botões da linha na coluna do nome, sem repetir nem cobrir outra coluna", async () => {
      const row = (await rowOf(act)).el;
      for (const l of ["Abrir", "Adicionar dentro, no fim", "Adicionar dentro, no início", "Ações"]) {
        const b = row.querySelector(`[aria-label="${l}"]`);
        assert(b?.getBoundingClientRect().width > 0, `sem o botão ${l}`);
      }
      assert(row.querySelectorAll(".wi-bases-actions").length === 1, "botões repetidos");
      const cell = row.querySelector('[data-property="note.title"]').getBoundingClientRect();
      const box = row.querySelector(".wi-bases-actions").getBoundingClientRect();
      assert(box.left >= cell.left && box.right <= cell.right + 1, "os botões saíram da coluna do nome");
      assert(row.querySelector(".wi-bases-actions").firstElementChild.matches(".wi-note-btn") && row.querySelectorAll(".wi-note-btn").length === 1, "a nota não vem antes de adicionar");
    });
    await check("base: status em chip; ícone do tipo na coluna Tipo e, sem ela, ao lado do nome", async () => {
      const chip = async () => (await cellOf(act, "note.status")).querySelector(".wi-status-chip");
      const old = store.get(act).status;
      for (const [status, label] of [["blocked", "Bloqueado"], ["done", "Feito"]]) {
        store.update(act, { status });
        await until(`chip ${label}`, async () => (await chip())?.textContent === label && (await chip()).matches(`.wi-chip-${status}`));
      }
      store.update(act, { status: old });
      const where = async () => [...(await rowOf(act)).el.querySelectorAll(".wi-type-icon")].map((x) => x.closest(".bases-td").dataset.property).join();
      assert((await where()) === "note.type", `ícone em: ${await where()}`);
      const view = c.query.views.find((v) => v.name === c.viewName);
      const { order } = view;
      view.order = order.filter((p) => p !== "note.type");
      c.query.save();
      await until("ícone ao lado do nome", async () => (await where()) === "note.title");
      view.order = order;
      c.query.save();
      await until("ícone de volta à coluna", async () => (await where()) === "note.type");
      const cut = [...c.viewContainerEl.querySelectorAll(".wi-status-chip, .wi-type-label")].filter((x) => x.getBoundingClientRect().right > x.closest(".bases-td").getBoundingClientRect().right);
      assert(!cut.length, `${cut.length} cortados pela coluna`);
    });
    await check("base: clique real no chip, no tipo e em Depende de, mesmo saindo de um título em edição", async () => {
      const view = c.query.views.find((v) => v.name === c.viewName);
      const { order } = view;
      view.order = ["note.title", "note.type", "note.status", "note.depends"];
      c.query.save();
      const row = (await rowOf(act)).el;
      await until("Depende de", () => row.isConnected && row.querySelector(".wi-dep-add"));
      // o clique sintético não serve: ele chega mesmo que o elemento seja trocado entre apertar e soltar
      const page = window.electron.remote.getCurrentWebContents();
      const zoom = page.getZoomFactor();
      let hits = 0;
      const count = (e) => {
        if (!c.viewContainerEl.contains(e.target)) return;
        hits++;
        e.stopImmediatePropagation();
        e.preventDefault();
      };
      window.addEventListener("click", count, true);
      const old = store.get(act).title;
      try {
        for (const editing of [false, true])
          for (const sel of [".wi-status-chip", ".wi-type-label .wi-type-icon", ".wi-dep-add"]) {
            const { el } = await rowOf(act);
            if (editing) {
              const title = el.querySelector("[contenteditable]");
              title.focus();
              title.textContent = `${old} ${sel.length}`;
              title.dispatchEvent(new Event("input", { bubbles: true }));
            }
            const [x, y] = center(el.querySelector(sel));
            const at = { x: Math.round(x * zoom), y: Math.round(y * zoom), button: "left", clickCount: 1 };
            hits = 0;
            page.sendInputEvent({ type: "mouseMove", ...at });
            page.sendInputEvent({ type: "mouseDown", ...at });
            await sleep(90);
            page.sendInputEvent({ type: "mouseUp", ...at });
            await until(`clique em ${sel}${editing ? ", saindo da edição" : ""}`, () => hits === 1, 1000);
          }
      } finally {
        window.removeEventListener("click", count, true);
        store.update(act, { title: old });
        view.order = order;
        c.query.save();
        await until("colunas de volta", () => !c.viewContainerEl.querySelector(".wi-dep-add"));
      }
    });
    await check("base: tarefa vira reunião e volta, em qualquer lugar da árvore", async () => {
      const tasks = entries().map((e) => e.wi.item).filter((i) => i.type === "task" && !i.id.startsWith("tsk-ciclo")).slice(0, 40);
      const before = tasks.map((i) => ({ ...i }));
      const all = (label) => tasks.every((i) => entries().find((e) => e.wi.item.id === i.id)?.frontmatter.type === label);
      for (const { id, title } of tasks) {
        assert(store.index.typeChoices(id).includes("meeting"), `"${title}" não oferece Reunião`);
        await c.view.updateProperty(entries().find((e) => e.wi.item.id === id).file, "type", "Reunião");
        assert(store.get(id).type === "meeting", `"${title}" não virou reunião`);
      }
      await until("rótulos novos", () => all("Reunião"));
      for (const old of before) store.update(old.id, { type: "task", start: old.start, end: old.end });
      await until("rótulos de volta", () => all("Tarefa"));
      return `${tasks.length} tarefas`;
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
      await board("Quadro", ".wi-board");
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
      const col = c.viewContainerEl.querySelector('.wi-board > [data-column="Fazendo"]');
      card().dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
      col.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
      col.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
      card().dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
      await until("status novo", () => store.get(id).status === "doing");
      await until("cartão na outra coluna", () => card()?.closest('[data-column="Fazendo"]'));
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
    /** Diferença de altura entre cada barra e a linha dela na tabela ao lado, em px. */
    const misaligned = (root) =>
      Math.max(...[...root.querySelectorAll(".wi-gantt-body > .wi-gantt-row")].map((r) => {
        const top = r.getBoundingClientRect().top;
        return Math.min(...[...root.querySelectorAll(`.bases-tbody [data-id="${r.dataset.id}"]`)].map((x) => Math.abs(x.getBoundingClientRect().top - top)));
      }));
    await check("base Gantt: a tabela inteira ao lado das datas, com as linhas alinhadas; escala e recolhidos voltam", async () => {
      const gantt = () => c.viewContainerEl.querySelector(".wi-split-dates .wi-gantt");
      await board("Gantt", ".wi-split-dates .wi-gantt-bar");
      assert(entries().length === c.results.size, `${entries().length} linhas de ${c.results.size}`);
      assert(misaligned(c.viewContainerEl) < 1, `${misaligned(c.viewContainerEl)} px de diferença`);
      const width = () => parseFloat(gantt().style.getPropertyValue("--wi-gantt-width"));
      const month = width();
      c.view.config.set("zoom", "week");
      await until("escala nova", () => width() > month * 1.5);
      // as linhas vão até a borda, e acompanham o painel lateral ao fechar e ao abrir
      const split = c.viewContainerEl.querySelector(".wi-split");
      const fills = (total) => {
        const pane = total - split.querySelector(".wi-split-table").offsetWidth - 2;
        return split.clientWidth === total && Math.abs(gantt().offsetWidth - pane) <= 1 && width() >= gantt().clientWidth - 1;
      };
      const side = app.workspace.leftSplit;
      const wasClosed = side.collapsed;
      const flip = () => (side.collapsed ? side.expand() : side.collapse());
      const total = split.clientWidth;
      const at = gantt().scrollLeft;
      assert(fills(total), `datas com ${gantt().offsetWidth} px de ${total}`);
      try {
        flip();
        await until("datas na largura nova", () => split.clientWidth !== total && !side.containerEl.getAnimations().length && fills(split.clientWidth));
      } finally {
        if (side.collapsed !== wasClosed) flip();
      }
      await until("datas na largura e no dia de antes", () => fills(total) && Math.abs(gantt().scrollLeft - at) <= 1);
      // ao menos uma semana livre antes da primeira barra e depois da última
      const spans = entries().map((e) => e.wi.item).flatMap((i) => [i.start ?? i.end, i.end ?? i.start]).filter(Boolean).map((d) => d.slice(0, 10)).sort();
      const days = Math.round((Date.parse(spans.at(-1)) - Date.parse(spans[0])) / 86400000) + 1;
      assert(width() >= (days + 14) * 10, `eixo de ${width()} px para ${days} dias`);
      const n = entries().length;
      c.viewContainerEl.querySelector(".wi-toggle-all").click();
      const folded = entries().length;
      assert(folded < n, "não recolheu");
      await board("Calendário", ".wi-cal");
      await board("Gantt", ".wi-split-dates .wi-gantt-row");
      await until("recolhidos de volta", () => entries().length === folded);
      c.viewContainerEl.querySelector('.wi-toggle-all[aria-label="Expandir tudo"]').click();
      await until("tudo aberto", () => entries().length === n);
    });
    await check("base Gantt: rolar, editar na célula, arrastar a barra e a borda, ligar itens e marcar datas", async () => {
      const root = c.viewContainerEl;
      const table = root.querySelector(".wi-split-table");
      const gantt = root.querySelector(".wi-split-dates .wi-gantt");
      const headTop = () => gantt.querySelector(".wi-gantt-axis").getBoundingClientRect().top;
      const before = headTop();
      table.scrollTop = 600;
      await until("as datas acompanham a tabela", () => gantt.scrollTop === 600);
      gantt.scrollTop = 99999;
      await until("a tabela acompanha as datas", () => table.scrollTop === gantt.scrollTop && table.scrollTop > 600);
      await sleep(100);
      assert(table.scrollHeight - table.clientHeight - table.scrollTop < 1, "a tabela não chegou ao fim");
      assert(Math.abs(headTop() - before) < 1 && misaligned(root) < 1, "saiu do lugar ao rolar");
      gantt.scrollTop = 0;
      await sleep(150);

      const item = () => store.get(id);
      const id = entries().slice(0, 12).map((e) => e.wi.item).find((i) => i.type === "task" && i.start && i.end && i.end.length === 10).id;
      const bar = () => root.querySelector(`.wi-gantt-body [data-id="${id}"] .wi-gantt-bar`);
      const old = { ...item() };
      gantt.scrollLeft = Math.max(0, parseFloat(bar().style.left) - 60);
      await sleep(50);
      const at = bar().getBoundingClientRect();
      const fire = (el, type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true, clientX: x, clientY: at.y + 5 }));
      bar().setPointerCapture = () => {};
      const left = gantt.scrollLeft;
      fire(bar(), "pointerdown", at.x + at.width / 2);
      fire(document, "pointermove", at.x + at.width / 2 + 20);
      store.update(entries().find((e) => e.wi.item.id !== id && e.wi.item.type === "task").wi.item.id, {});
      fire(document, "pointermove", at.x + at.width / 2 + 40);
      fire(document, "pointerup", at.x + at.width / 2 + 40);
      await until("datas novas", () => item().start > old.start && item().end > old.end);
      await until("célula com a data nova", () => entries().find((e) => e.wi.item.id === id)?.wi.item.end === item().end);
      await until("barra no lugar novo", () => bar() && Math.abs(bar().getBoundingClientRect().x - at.x) > 5);
      assert(Math.abs(gantt.scrollLeft - left) < 2 || gantt.scrollLeft === 0, "as datas pularam");
      store.update(id, { start: old.start, end: old.end });

      const row = (await rowOf(id)).el;
      const title = row.querySelector("[contenteditable]");
      title.focus();
      title.textContent = "Nome mudado no Gantt";
      title.dispatchEvent(new Event("input", { bubbles: true }));
      title.blur();
      await until("nome gravado", () => item().title === "Nome mudado no Gantt");
      store.update(id, { title: old.title });

      const [pre, post] = entries().map((e) => e.wi.item).filter((x) => root.querySelector(`.wi-gantt-body [data-id="${x.id}"]`) && x.type === "task" && x.start && x.end && !store.index.children(x.id).length);
      const line = (x, sel = "") => root.querySelector(`.wi-gantt-body [data-id="${x.id}"] ${sel}`);
      /** Rola as datas até o elemento e espera o painel assentar. */
      const bring = async (x, sel) => {
        const pane = gantt.getBoundingClientRect();
        gantt.scrollLeft += line(x, sel).getBoundingClientRect().left - pane.left - pane.width / 3;
        await sleep(60);
        return line(x, sel);
      };
      const dot = await bring(pre, ".wi-gantt-link");
      await drag(dot, center(dot)[0], center(line(post, ".wi-gantt-track"))[1]);
      await until("dependência criada no arraste", () => store.get(post.id).depends_on?.includes(pre.id));
      const path = await until("seta", () => root.querySelector(`.wi-dep-link[data-to="${post.id}"] .wi-dep-path`));
      const tip = path.getAttribute("marker-end").slice(5, -1);
      assert(path.ownerSVGElement.querySelector(`marker[id="${tip}"]`) && document.querySelectorAll(`marker[id="${tip}"]`).length === 1, "ponta de seta de outro Gantt");
      store.removeDependency(post.id, pre.id);
      await until("seta removida", () => !root.querySelector(`.wi-dep-link[data-to="${post.id}"]`));

      const dates = { start: store.get(post.id).start, end: store.get(post.id).end };
      const edge = await bring(post, ".wi-handle-end");
      await drag(edge, center(edge)[0] + 40, center(edge)[1]);
      await until("só o fim mudou", () => store.get(post.id).start === dates.start && store.get(post.id).end > dates.end);

      store.update(post.id, { start: null, end: null });
      await until("linha sem barra", () => line(post, ".wi-gantt-drawable") && !line(post, ".wi-gantt-bar"));
      const pane = gantt.getBoundingClientRect();
      const y = center(line(post, ".wi-gantt-track"))[1];
      const track = line(post, ".wi-gantt-track");
      ptr(track, "pointerdown", pane.left + 60, y);
      ptr(document, "pointermove", pane.left + 120, y);
      ptr(document, "pointerup", pane.left + 120, y);
      await until("datas marcadas", () => store.get(post.id).start && store.get(post.id).end > store.get(post.id).start);
      await until("barra nova", () => line(post, ".wi-gantt-bar"));
      store.update(post.id, dates);
    });
    await check("base Gantt: Properties cria colunas; a divisória muda e volta; sem data some e o novo continua à vista", async () => {
      const root = c.viewContainerEl;
      const table = () => root.querySelector(".wi-split-table");
      const gantt = () => root.querySelector(".wi-split-dates .wi-gantt");
      const total = () => root.querySelector(".wi-split").clientWidth;
      const narrow = table().offsetWidth;
      const view = c.query.views.find((v) => v.name === "Gantt");
      const order = view.order;
      view.order = ["note.title", "note.status", "note.start"];
      c.query.save();
      await until("colunas novas", () => root.querySelector('.wi-split-table .bases-tbody [data-property="note.start"]') && table().offsetWidth > narrow);
      // o nome do arquivo seria o mesmo nome outra vez
      assert(!c.getProperties().some((p) => p.startsWith("file.")), "Properties oferece propriedades de arquivo");
      const heads = () => c.view.header.cells.map((x) => x.prop).join();
      for (const both of [["file.name", "note.title", "note.status"], ["file.name", "note.status"]]) {
        view.order = both;
        c.query.save();
        await until("um nome só", () => view.order.join() === "note.title,note.status" && heads() === "note.title,note.status");
      }
      view.order = ["note.title", "note.status", "note.type", "note.start", "note.end", "note.project", "note.category", "note.depends"];
      c.query.save();
      await until("muitas colunas", () => table().scrollWidth > table().clientWidth + 50);
      assert(gantt().clientWidth >= total() / 3 - 3, `sobraram ${gantt().clientWidth} px de ${total()} para as datas`);
      assert(misaligned(root) < 1, "desalinhou com muitas colunas");
      const indents = new Map();
      for (const e of entries().filter((x) => x.wi.depth < 3)) {
        const icon = root.querySelector(`.bases-tbody [data-id="${e.wi.item.id}"] .wi-bases-lead > :nth-child(3)`)?.getBoundingClientRect().left;
        if (icon) indents.set(e.wi.depth, [...(indents.get(e.wi.depth) ?? []), icon]);
      }
      assert([...indents.values()].every((xs) => Math.max(...xs) - Math.min(...xs) < 1), "recuo diferente no mesmo nível");

      // a ordem das linhas é a do vault, que o usuário muda: rolar até as que servem
      const goTo = async (i, h) => {
        table().scrollTop = Math.max(0, i * h);
        c.view.updateVirtualDisplay();
        const { id } = entries()[i].wi.item;
        const bar = await until("linha à vista nas datas", () => root.querySelector(`.wi-gantt-body [data-id="${id}"] .wi-gantt-bar`));
        gantt().scrollLeft += bar.getBoundingClientRect().left - gantt().getBoundingClientRect().left - 100;
        gantt().dispatchEvent(new Event("scroll"));
      };

      // nas linhas altas, tudo fica no meio, inclusive a barra
      for (const height of ["medium", "extra", ""]) {
        view.set("rowHeight", height || null);
        c.query.save();
        const mult = { medium: 2, extra: 8 }[height] ?? 1;
        await until(`altura ${height || "comum"}`, () => c.view.getRowHeightMult() === mult && c.view.rows[0].el.offsetHeight === 30 * mult && misaligned(root) < 1);
        await goTo(entries().findIndex((e) => e.wi.hasKids && e.wi.item.start && e.wi.item.end), 30 * mult);
        const barred = c.view.rows.filter((r) => root.querySelector(`.wi-gantt-body [data-id="${r.el.dataset.id}"] .wi-gantt-bar`));
        const parent = barred.find((r) => r.el.querySelector(".wi-tree-toggle svg"));
        assert(parent, "nenhuma linha com subitens à vista");
        const { el, entry } = parent;
        const top = el.getBoundingClientRect().top;
        const middle = (box) => box.top + box.height / 2 - top;
        const text = document.createRange();
        text.selectNodeContents(el.querySelector(".wi-bases-title .metadata-input-longtext"));
        const parts = { nome: text.getBoundingClientRect(), barra: root.querySelector(`.wi-gantt-body [data-id="${entry.wi.item.id}"] .wi-gantt-bar`).getBoundingClientRect() };
        assert(parts.barra.height === { medium: 24, extra: 40 }[height] || (!height && parts.barra.height === 16), `barra de ${parts.barra.height} px na altura ${height || "comum"}`);
        for (const sel of [".wi-drag-handle svg", ".wi-status-chip", ".wi-tree-toggle svg"]) parts[sel] = el.querySelector(sel).getBoundingClientRect();
        for (const [name, box] of Object.entries(parts)) assert(Math.abs(middle(box) - 15 * mult) <= 1.5, `${name} a ${middle(box)} px do topo na altura ${height || "comum"}`);
        // clicar para editar não tira o texto do lugar
        const name = el.querySelector(".wi-bases-title .metadata-input-longtext");
        const before = text.getBoundingClientRect().top;
        name.focus();
        text.selectNodeContents(name);
        const moved = text.getBoundingClientRect().top - before;
        name.blur();
        assert(Math.abs(moved) <= 1, `o nome andou ${moved} px ao editar na altura ${height || "comum"}`);
      }

      // sem a tabela: os nomes vão para as datas, sempre no começo da barra, com a seta de recolher
      const toggle = () => root.querySelector(".wi-rail-toggle");
      const hidden = () => getComputedStyle(table()).visibility === "hidden" && gantt().offsetWidth === total();
      const before = view.get("split");
      assert(!root.querySelector(".wi-check"), "caixa de seleção no Cronograma");
      toggle().click();
      await until("tabela recolhida", () => hidden() && root.querySelector(".wi-gantt-name[data-at]"));
      assert(c.view.rows.every((r) => root.querySelector(`.wi-gantt-body [data-id="${r.el.dataset.id}"] .wi-gantt-name .wi-mark`)), "nome sem o ícone do tipo");
      assert([".wi-rail-toggle", ".wi-toggle-all"].every((x) => {
        const b = root.querySelector(`.wi-split-corner ${x}`);
        return b && b.contains(document.elementFromPoint(...center(b)));
      }), "botões do canto do eixo fora de vista");
      const checkNames = () => {
        const pane = gantt().getBoundingClientRect();
        for (const { el } of c.view.rows) {
          const row = root.querySelector(`.wi-gantt-body [data-id="${el.dataset.id}"]`);
          const name = row.querySelector(".wi-gantt-name");
          assert(name?.textContent.startsWith(store.get(el.dataset.id).title), "linha sem nome nas datas");
          const at = name.getBoundingClientRect();
          assert(at.left >= pane.left && at.right <= pane.right + 1, `${name.textContent} fora da tela`);
          const bar = row.querySelector(".wi-gantt-bar")?.getBoundingClientRect();
          if (bar && name.dataset.at === "bar") assert(Math.abs(at.left - Math.max(bar.left, pane.left) - 8) <= 1, `${name.textContent} não começa no começo da barra`);
        }
      };
      checkNames();
      assert(root.querySelector('.wi-gantt-name[data-at="bar"]'), "nenhum nome na barra");
      const { scrollLeft } = gantt();
      for (const to of [0, 300, 99999]) {
        gantt().scrollLeft = to;
        gantt().dispatchEvent(new Event("scroll"));
        checkNames();
      }
      gantt().scrollLeft = scrollLeft;
      const rowsBefore = entries().length;
      const arrow = () => root.querySelector(".wi-gantt-name .wi-tree-toggle");
      assert(root.querySelectorAll(".wi-gantt-name .wi-tree-toggle").length === c.view.rows.filter((r) => r.entry.wi.hasKids).length, "seta em quem não tem nada dentro, ou faltando");
      arrow().click();
      await until("recolher pela seta do nome", () => entries().length < rowsBefore);
      arrow().click();
      await until("abrir pela seta do nome", () => entries().length === rowsBefore);

      // puxar a barra para baixo ou para cima leva o item, com a tabela fechada e com ela aberta; as datas ficam
      const leaf2 = (w) => !w.hasKids && w.item.type === "task" && w.item.start && w.item.end;
      const pull = async (state) => {
        const all = entries().map((e) => e.wi);
        await goTo(all.findIndex((w, i) => leaf2(w) && all[i + 1] && leaf2(all[i + 1]) && w.item.parent_id && w.item.parent_id === all[i + 1].item.parent_id), 30);
        const barOf = (id) => root.querySelector(`.wi-gantt-body [data-id="${id}"] .wi-gantt-bar`);
        const list = c.view.rows.map((r) => r.entry.wi).filter((w) => !w.hasKids && w.item.type === "task" && barOf(w.item.id));
        const kid = list.find((w) => list.some((o) => o !== w && o.item.parent_id === w.item.parent_id));
        const to = list.find((o) => o !== kid && o.item.parent_id === kid.item.parent_id);
        const { id, start, end, parent_id } = store.get(kid.item.id);
        const seen = () => entries().map((e) => e.wi.item.id).join();
        const before = seen();
        const el = barOf(id);
        el.setPointerCapture = () => {};
        const [x, y] = center(el);
        const [, there] = center(barOf(to.item.id));
        ptr(el, "pointerdown", x, y);
        ptr(document, "pointermove", x, y + Math.sign(there - y) * 5);
        ptr(document, "pointermove", x, there);
        assert(document.querySelector(".wi-drag-ghost")?.textContent.endsWith(`em ${to.item.title}`) && root.querySelector(".wi-split-dates .wi-drop-into"), `${state}: não diz onde vai cair`);
        ptr(document, "pointerup", x, there);
        await until(`${state}: entrou no outro`, () => store.get(id).parent_id === to.item.id);
        assert(store.get(id).start === start && store.get(id).end === end, `${state}: as datas mudaram`);
        await until(`${state}: camada removida`, () => !root.querySelector(".wi-bases-drag"));
        store.undo();
        await until(`${state}: de volta`, () => store.get(id).parent_id === parent_id && seen() === before);
        // para baixo de um item de outro lugar: o desfazer repõe também a posição na tela
        const away = c.view.rows.map((r) => r.entry.wi).findLast((w) => w.item.parent_id !== parent_id && w.item.id !== parent_id && !store.index.isDescendant(id, w.item.id));
        const row = root.querySelector(`.wi-gantt-body [data-id="${away.item.id}"]`).getBoundingClientRect();
        const [x2, y2] = center(barOf(id));
        barOf(id).setPointerCapture = () => {};
        ptr(barOf(id), "pointerdown", x2, y2);
        ptr(document, "pointermove", x2, y2 + Math.sign(row.top - y2) * 5);
        ptr(document, "pointermove", x2, row.bottom - 2);
        ptr(document, "pointerup", x2, row.bottom - 2);
        await until(`${state}: foi para outro lugar`, () => store.get(id).parent_id !== parent_id && seen() !== before);
        await sleep(50);
        const { moved } = store.lastStep;
        assert(moved?.join() === id, `${state}: o aviso contaria os vizinhos`);
        store.undo();
        await until(`${state}: a tela voltou ao que era`, () => store.get(id).parent_id === parent_id && seen() === before);
        await sleep(50);
      };
      await pull("fechada");
      toggle().click();
      await until("aberta para puxar", () => !hidden());
      await pull("aberta");
      toggle().click();
      await until("fechada outra vez", hidden);
      leaf.view.containerEl.querySelector(".wi-bases-foot .wi-bases-new").click();
      await until("New traz a tabela", () => !hidden() && root.querySelector(".wi-draft-title")?.offsetWidth);
      root.querySelector(".wi-draft-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await until("rascunho fechado", () => !root.querySelector(".wi-draft-row"));
      toggle().click();
      await until("recolhida de novo", hidden);
      toggle().click();
      await until("tabela de volta", () => !hidden() && root.querySelector(".bases-thead .wi-rail-toggle") && !root.querySelector(".wi-gantt-name") && view.get("split") === before);

      // com pouco espaço para o nome, os botões só ocupam lugar com o cursor na linha
      const buttons = () => [".wi-bases-actions .wi-add-inside", ".wi-bases-icons .wi-icon-btn"].map((sel) => root.querySelector(sel).offsetWidth);
      const info = c.view.columnInfo["note.title"];
      const wide = info.customWidth;
      for (const [width, shown] of [[500, true], [250, false]]) {
        info.customWidth = width;
        c.view.updateVirtualDisplay();
        assert(buttons().every((w) => w > 0 === shown) || root.querySelector(".bases-tr:hover"), `nome com ${width} px: botões ${shown ? "sumiram" : "à vista"}`);
      }
      // a seta: ao lado do nome quando cabe; na coluna estreita, encostada nos outros botões
      const lone = [...root.querySelectorAll(".bases-tbody .wi-bases-title")].find((x) => x.querySelector(".metadata-input-longtext").textContent.length < 25);
      const gaps = () => {
        const [name, open, actions] = [".bases-metadata-value", ".wi-bases-icons", ".wi-bases-actions"].map((sel) => lone.querySelector(sel).getBoundingClientRect());
        return { name: open.left - name.right, actions: actions.left - open.right };
      };
      for (const [width, near] of [[600, "name"], [250, "actions"]]) {
        info.customWidth = width;
        c.view.updateVirtualDisplay();
        assert(Math.abs(gaps()[near]) <= 3, `seta longe com ${width} px: ${JSON.stringify(gaps())}`);
      }
      info.customWidth = wide;
      c.view.updateVirtualDisplay();

      const bar = root.querySelector(".wi-split-bar");
      bar.setPointerCapture = () => {};
      const x = bar.getBoundingClientRect().x;
      const fire = (type, to) => bar.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true, clientX: to, clientY: 300 }));
      const auto = table().offsetWidth;
      fire("pointerdown", x);
      fire("pointermove", x - 100);
      await sleep(60);
      fire("pointerup", x - 100);
      await until("divisória no lugar novo", () => Math.abs(table().offsetWidth - (auto - 100)) <= 1 && view.get("split") === auto - 100);
      bar.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await until("divisória automática", () => table().offsetWidth === auto && !view.get("split"));
      // o espaço livre do painel é do nome, com e sem outras colunas ao lado
      const nameCell = () => c.view.header.cells.find((x) => x.prop === "note.title").el;
      for (const cols of [["note.title", "note.status"], ["note.title"]]) {
        view.order = cols;
        view.set("split", 620);
        c.query.save();
        await until("nome ocupando o painel", () => {
          const used = c.view.header.cells.reduce((sum, x) => sum + x.el.offsetWidth, 0);
          return c.view.header.cells.length === cols.length && table().offsetWidth === 620 && Math.abs(used - 619) <= 1 && nameCell().offsetWidth > 400;
        });
        assert(buttons().every((w) => w > 0), `botões escondidos com ${nameCell().offsetWidth} px de nome`);
      }
      view.set("split", null);
      view.order = order;
      c.query.save();
      await until("só o nome", () => table().offsetWidth === narrow);

      const none = entries().filter((e) => !e.wi.item.start && !e.wi.item.end).length;
      assert(none, "a amostra não tem itens sem data");
      c.view.config.set("show_undated", false);
      await until("sem data ocultos", () => entries().every((e) => e.wi.item.start || e.wi.item.end) && leaf.view.containerEl.querySelector(".wi-bases-foot .wi-gantt-note").textContent.startsWith(`${none} `));
      c.newItemMenu.open();
      const input = await until("linha nova", () => root.querySelector(".wi-draft-title"));
      input.value = "Criado no Gantt";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await until("continua à vista", () => entries().some((e) => e.wi.item.title === "Criado no Gantt"));
      root.querySelector(".wi-draft-title")?.blur();
      store.remove(store.index.all().find((i) => i.title === "Criado no Gantt").id);
      c.view.config.set("show_undated", true);
      await until("sem data de volta", () => entries().some((e) => !e.wi.item.start && !e.wi.item.end));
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
    await check("base Gantt: a barra do projeto mostra folga, estouro e o que não tem data", async () => {
      await board("Gantt", ".wi-split-dates .wi-gantt-row");
      const root = c.viewContainerEl;
      const view = c.query.views.find((v) => v.name === "Gantt");
      const order = view.order;
      const p = store.create({ type: "project", title: "Com folga", start: "2026-12-01", end: "2026-12-20" });
      const t = store.create({ type: "task", title: "Dentro", parent_id: p.id, start: "2026-12-05", end: "2026-12-10" });
      store.create({ type: "task", title: "Solta", parent_id: p.id });
      try {
        view.set("split", 1000);
        view.order = ["note.title", "note.progress", "note.planned_start", "note.planned_end", "note.slack", "note.undated"];
        c.query.save();
        assert(view.order.every((x) => c.query.getPropertyConfig(x).displayName), "coluna sem nome");
        await until("ícone de cálculo", () => c.view.header.cells.filter((x) => x.el.querySelector(".lucide-square-function")).length === 5);
        await rowOf(p.id);
        const line = (sel) => [...root.querySelectorAll(`.wi-gantt-body [data-id="${p.id}"] ${sel}`)];
        const cells = async () => ["progress", "planned_start", "planned_end", "slack", "undated"].map((k) => root.querySelector(`.bases-tbody [data-id="${p.id}"] [data-property="note.${k}"]`)?.textContent).join("|");
        await until("folga na barra", () => line(".wi-gantt-slack").length === 2);
        assert(line(".wi-gantt-slack").map((x) => x.offsetWidth).join() === "40,100", "folga do tamanho errado");
        assert(line(".wi-gantt-undated")[0]?.textContent === "1 sem data", "não diz o que falta datar");
        await until("colunas", async () => (await cells()) === `0% · 0 de 2|${new Date(2026, 11, 5).toLocaleDateString()}|${new Date(2026, 11, 10).toLocaleDateString()}|10 dias · 1 sem data|1`);
        store.update(t.id, { end: "2026-12-23" });
        await until("estouro", () => line(".wi-gantt-slack").length === 1 && line(".wi-gantt-plan.mod-over")[0]?.offsetWidth === 30);
        const [bar] = line(".wi-gantt-bar");
        assert(Math.abs(line(".mod-over")[0].getBoundingClientRect().left - bar.getBoundingClientRect().right) <= 1 && line(".mod-over")[0].offsetHeight === bar.offsetHeight, "estouro fora da ponta da barra");
        await until("coluna em negativo", async () => (await cells()).includes("−3 dias"));
        store.update(t.id, { status: "done" });
        await until("andamento", async () => (await cells()).startsWith("50% · 1 de 2"));
        await until("disco", async () => (await disk(t.id))?.status === "done");
        assert(!Object.keys(await disk(p.id)).some((k) => ["progress", "planned_start", "planned_end", "slack", "undated"].includes(k)), "gravou o calculado");
        store.update(p.id, { start: null, end: null });
        await until("só o planejado", () => line(".wi-gantt-plan.mod-only")[0]?.offsetWidth === 190 && !line(".wi-gantt-bar").length);
        assert(store.get(p.id).start === null && store.get(p.id).end === null, "gravou o calculado");
      } finally {
        view.order = order;
        view.set("split", null);
        c.query.save();
        store.remove(p.id);
      }
    });
    await check("base calendário: New abre o dia e a opção de data vale", async () => {
      await board("Calendário", ".wi-cal");
      c.newItemMenu.open();
      const input = await until("campo no dia", () => c.viewContainerEl.querySelector(".wi-cal-draft .wi-draft-title"));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      assert(!c.viewContainerEl.querySelector(".wi-add-btn"), "botão de adicionar repetido");
    });
    await check("base calendário, modos: a escolha fica na visualização, a grade ocupa a altura e o fim de semana some", async () => {
      await board("Calendário", ".wi-cal");
      const el = c.viewContainerEl;
      const view = c.query.views.find((v) => v.name === "Calendário");
      try {
        el.querySelector('[data-mode="week"]').click();
        const grid = await until("semana", () => c.viewContainerEl.querySelectorAll(".wi-time-day").length === 7 && c.viewContainerEl.querySelector(".wi-time-scroll"));
        assert(view.get("mode") === "week", `guardou ${view.get("mode")}`);
        const gap = c.viewContainerEl.getBoundingClientRect().bottom - grid.getBoundingClientRect().bottom;
        assert(gap >= -1 && gap < 30 && grid.scrollHeight > grid.clientHeight, `sobram ${gap} px`);
        // estreito, como no celular: rola para os lados, com hoje inteiro à vista
        c.viewContainerEl.style.maxWidth = "360px";
        [...plugin.mounted].find((m) => c.viewContainerEl.contains(m.containerEl)).render();
        const seen = c.viewContainerEl.querySelector(`.wi-time-day[data-day="${nowDay()}"]`).getBoundingClientRect();
        const hours = c.viewContainerEl.querySelector(".wi-time-body > .wi-time-gutter").getBoundingClientRect();
        assert(seen.left >= hours.right - 1 && seen.right <= c.viewContainerEl.getBoundingClientRect().right + 1, `hoje de ${seen.left} a ${seen.right}, horas até ${hours.right}`);
        c.viewContainerEl.style.maxWidth = "";
        view.set("weekends", false);
        c.query.save();
        await until("cinco dias", () => c.viewContainerEl.querySelectorAll(".wi-time-day").length === 5);
        view.set("mode", "days");
        c.query.save();
        await until("três dias úteis", () => {
          const on = [...c.viewContainerEl.querySelectorAll(".wi-time-day")].map((d) => new Date(`${d.dataset.day}T12:00`).getDay());
          return on.length === 3 && on.every((d) => d % 6);
        });
        view.set("mode", "month");
        c.query.save();
        await until("mês de cinco dias", () => c.viewContainerEl.querySelector(".wi-cal-week:not(.wi-time *)")?.querySelectorAll(".wi-cal-day").length === 5);
        view.set("mode", "nada");
        c.query.save();
        await until("erro dentro do bloco", () => c.viewContainerEl.querySelector(".wi-error")?.textContent.includes("mode"));
      } finally {
        c.viewContainerEl.style.maxWidth = "";
        view.set("weekends", null);
        view.set("mode", null);
        c.query.save();
      }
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
      await until("quadro na nota", () => shown(".wi-board"));
      const file = leaf.view.file;
      await leaf.openFile(app.vault.getFileByPath(`${DIR}/table.md`), { state: { mode: "preview" } });
      await until("outra nota", () => !shown(".bases-view"));
      await leaf.openFile(file, { state: { mode: "preview" } });
      await until("quadro de volta", () => shown(".wi-board") && picker(shown(".bases-header")).textContent === "Quadro");
      plugin.tabs = kept;
    });
    const HUB = "work-items-hub-base";
    const openHub = async () => {
      await leaf.setViewState({ type: HUB, active: true });
      return until("hub", () => leaf.view.screen?.tab?.controller.view && leaf.view.screen?.tab.controller);
    };
    await check("hub: abre sem arquivo, com as visualizações da base e o estilo da aba do Bases", async () => {
      const files = app.vault.getFiles().length;
      const h = await openHub();
      assert(h.getQueryViewNames().join() === "Início,Tabela,Cronograma,Calendário,Quadro", h.getQueryViewNames().join());
      await until("cartões", () => leaf.view.contentEl.querySelector(".wi-view-dashboard")?.childElementCount);
      for (const [name, sel] of [["Tabela", ".wi-bases-title"], ["Quadro", ".wi-board"], ["Cronograma", ".wi-gantt-row"], ["Calendário", ".wi-view-calendar *"]]) {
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
      const h = leaf.view.screen?.tab.controller;
      await until("busca", () => leaf.view.contentEl.querySelector(".bases-search-row")?.isShown());
      h.searchMenu.close();
    });
    await check("hub: colunas, visualização aberta e grupos recolhidos voltam ao reabrir", async () => {
      let h = leaf.view.screen?.tab.controller;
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
        const other = await until("segunda aba", () => second.view.screen?.tab?.controller);
        leaf.view.screen?.tab.controller.getViewConfig().setOrder(["note.title"]);
        await until("mesma configuração", () => other.getViewConfig().getOrder().join() === "note.title");
      } finally {
        second.detach();
      }
    });
    await check("hub: o seletor só oferece as nossas visualizações", async () => {
      const { names } = await layouts(leaf.view.screen?.tab.controller);
      assert(names.join() === "Tabela,Início,Quadro,Calendário,Gantt", names.join());
    });
    await check("hub: as fixas ficam acima da linha, sem layout, duplicar, padrão nem excluir; as criadas entram embaixo", async () => {
      const h = leaf.view.screen?.tab.controller;
      const { menu } = h.viewMenu.toolbarItem;
      const FIXED = "Início,Tabela,Cronograma,Calendário,Quadro";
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
        leaf.view.screen.reload();
        open();
        assert(names("wi-fixed") === FIXED && !group("views").length, `${names("wi-fixed")} | ${names("views")}`);
        assert(!group("wi-fixed")[0].querySelector(".bases-toolbar-menu-item-icon"), "Início com seta de configurar");
        assert(!configure("Início").renderForm, "abriu a configuração do Início");
        for (const name of FIXED.split(",").slice(1)) {
          const form = configure(name);
          assert(form.formEl.querySelector("input").value === name, `${name}: sem o nome`);
          assert(!form.formEl.querySelector(".combobox-button") && !form.moreButton, `${name}: dá para trocar o layout ou excluir`);
        }
        assert(configure("Cronograma").formEl.querySelectorAll(".input-row").length === 6, "sumiram as opções do Cronograma");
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
        assert(plugin.hub.config.includes("Minha B") && plugin.hub.config.match(/fixed: true/g)?.length === FIXED.split(",").length, "não guardou");
      } finally {
        menu.setOpen(false);
        plugin.hub = kept;
        leaf.view.screen.reload();
        h.selectView("Tabela");
      }
    });
    await check("filtro: oferece as propriedades dos itens e sugere os nomes dos projetos; na base de notas, nada muda", async () => {
      const h = leaf.view.screen?.tab.controller;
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
        leaf.view.screen.reload();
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
    await check("hub: no Início, a barra só tem o projeto, a contagem e o New; a busca não vem junto", async () => {
      const h = leaf.view.screen?.tab.controller;
      const bar = () => [...h.viewHeaderEl.querySelectorAll(".bases-toolbar-item")].filter((e) => e.offsetParent).map((e) => e.className.match(/bases-toolbar-(views-menu|result-count|new-item-menu)|wi-hub-(project)/)?.slice(1).find(Boolean) ?? e.className).join();
      h.selectView("Tabela");
      assert(bar().includes("sort"), "a Tabela perdeu a barra");
      h.searchMenu.open();
      h.updateSearchQuery("nada tem este nome");
      h.selectView("Início");
      await until("cartões", () => h.viewContainerEl.querySelector(".wi-dash-card"));
      assert(bar() === "views-menu,project,result-count,new-item-menu", bar());
      app.workspace.setActiveLeaf(leaf, { focus: true });
      app.commands.executeCommandById("editor:open-search");
      await sleep(50);
      assert(!h.getSearchQuery() && !leaf.view.contentEl.querySelector(".bases-search-row").isShown(), "a busca continuou valendo");
      h.viewHeaderEl.querySelector(".bases-toolbar-new-item-menu .text-icon-button").click();
      (await newItem()).close();
      h.selectView("Tabela");
      assert(bar().includes("sort"), "a Tabela ficou sem a barra");
    });
    await check("hub: Projeto vale em todas as visualizações e os tipos, no popover da contagem, só na aberta, junto com o filtro; o item novo nasce no projeto", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const h = leaf.view.screen?.tab.controller;
      const all = store.index.all();
      const inside = all.filter((i) => store.index.projectOf(i.id)?.id === PROJECT);
      const pop = () => document.querySelector(".wi-hub-pop");
      const button = (which) => el.querySelector(which === "types" ? ".bases-toolbar-result-count .text-icon-button" : `.wi-hub-${which} .text-icon-button`);
      const kinds = () => document.querySelector(".wi-hub-kinds");
      const kindCounts = () => [...kinds().querySelectorAll(".wi-hub-kind-count")].map((n) => Number(n.textContent)).join();
      const perKind = (list) => ["project", "activity", "meeting", "task"].map((t) => list.filter((i) => i.type === t).length).join();
      const project = async (title) => {
        button("project").click();
        const search = pop().querySelector("input");
        if (title !== "Todos os projetos" && title !== "Sem projeto") {
          search.value = title.slice(0, 8).toUpperCase();
          search.dispatchEvent(new Event("input", { bubbles: true }));
        }
        [...pop().querySelectorAll("button")].find((b) => b.textContent === title).click();
        assert(!pop(), "a lista não fechou");
      };
      // como no mouse: o popover do Bases fecha se o foco ficar fora dele
      const type = (t) => {
        const box = kinds().querySelector(`[data-type="${t}"]`);
        box.focus();
        box.click();
      };
      const shows = (n, what) => until(`${what}: ${n} itens`, () => h.results.size === n).catch((e) => { throw new Error(`${e.message}, há ${h.results.size}`); });
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        h.selectView("Tabela");
        await shows(all.length, "sem recorte");
        await project(store.get(PROJECT).title);
        for (const v of h.getQueryViewNames()) {
          h.selectView(v);
          // estes começam só com o que é do dia a dia
          await shows(["Calendário", "Quadro"].includes(v) ? inside.filter((i) => ["task", "meeting"].includes(i.type)).length : inside.length, v);
          assert(button("project").textContent === store.get(PROJECT).title && button("project").offsetParent, `${v}: botão`);
          assert(button("types").offsetParent && el.querySelectorAll(".bases-toolbar-result-count").length === 1, `${v}: contagem`);
          button("types").click();
          assert(kindCounts() === perKind(inside), `${v}: ${kindCounts()} por tipo`);
          assert(kinds().querySelectorAll("input").length === (v === "Início" ? 0 : 4), `${v}: caixas`);
          assert(document.querySelector(".bases-results-page .mod-actions"), "as ações do Bases sumiram");
          button("types").click();
        }
        h.selectView("Tabela");
        const blocked = () => el.querySelector(".wi-hub-blocked").isShown();
        assert(!blocked(), "aviso sem motivo");
        plugin.hub = { ...plugin.hub, config: `filters:\n  and:\n    - project == "Nenhum"\n${plugin.hub.config}` };
        const plain = plugin.hub.config.replace(/^filters:[^]*?(?=properties:)/, "");
        leaf.view.screen.reload();
        await until("aviso de filtro", () => h.results.size === 0 && blocked());
        plugin.hub = { ...plugin.hub, config: plain };
        leaf.view.screen.reload();
        await until("aviso some", () => h.results.size === inside.length && !blocked());
        h.selectView("Início");
        await until("cartão de atividades", () => el.querySelector(".wi-dash-wide")?.textContent.startsWith("Atividades"));
        h.selectView("Tabela");
        button("types").click();
        type("project");
        type("activity");
        const work = inside.filter((i) => i.type === "task" || i.type === "meeting");
        await shows(work.length, "sem projeto nem atividade");
        await until("contagem nova, acesa e aberta", () => kinds() && button("types").textContent.startsWith(`${work.length} `) && button("types").hasClass("is-active"));
        assert(kindCounts() === perKind(inside), "o tipo desmarcado perdeu o número");
        await until("sem os pais apagados", () => h.view.rows.length && h.view.rows.every((r) => ["task", "meeting"].includes(r.entry.wi.item.type)));
        type("meeting");
        assert(kinds().querySelector('[data-type="task"]').disabled, "dá para desmarcar tudo");
        await shows(work.filter((i) => i.type === "task").length, "só tarefas");
        // mesma visualização nativa, outra configuração
        h.selectView("Quadro");
        await shows(work.length, "o Quadro não muda");
        h.selectView("Tabela");
        await shows(work.filter((i) => i.type === "task").length, "a Tabela lembra");
        if (kinds()) button("types").click();
        const raw = (s) => h.query.views.find((v) => v.name === "Tabela").get(s);
        assert(raw("types").join() === "task" && plugin.hub.config.includes("types:") && plugin.hub.project === PROJECT, "não guardou");
        h.newItemMenu.open();
        const input = await until("linha nova", () => el.querySelector(".wi-draft-title"));
        input.value = "Criada no recorte";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        const made = await until("item novo", () => store.index.all().find((i) => i.title === "Criada no recorte"));
        assert(made.parent_id === PROJECT, `nasceu em ${made.parent_id}`);
        el.querySelector(".wi-draft-title")?.blur();
        store.remove(made.id);
        await project("Sem projeto");
        h.selectView("Quadro");
        const daily = all.filter((i) => ["task", "meeting"].includes(i.type));
        await shows(daily.filter((i) => !store.index.projectOf(i.id)).length, "sem projeto");
        await project("Todos os projetos");
        await shows(daily.length, "tudo de volta");
        // sem o Bases, os dois botões continuam valendo
        const bases = app.internalPlugins.getPluginById("bases");
        try {
          bases.disable();
          await until("quadro sem o Bases", () => leaf.view.screen?.offline && el.querySelector(".wi-board [data-id]"));
          await project(store.get(PROJECT).title);
          button("types").click();
          type("meeting");
          const ids = () => [...new Set([...el.querySelectorAll(".wi-board [data-id]")].map((e) => e.dataset.id))];
          await until("só tarefas do projeto", () => ids().length && ids().every((id) => store.get(id)?.type === "task" && store.index.projectOf(id)?.id === PROJECT));
          assert(kindCounts() === perKind(inside) && button("types").textContent === `${inside.filter((i) => i.type === "task").length} itens`, `sem o Bases: ${kindCounts()} ${button("types").textContent}`);
          button("types").click();
        } finally {
          await bases.enable();
        }
        const back = await until("Bases de volta", () => leaf.view.screen?.tab?.controller.view && leaf.view.screen?.tab.controller);
        await until("lembrou o recorte", () => back.viewName === "Quadro" && back.results.size === inside.filter((i) => i.type === "task").length);
      } finally {
        pop()?.remove();
        plugin.hub = kept;
        leaf.view.screen.mount();
        leaf.view.screen?.tab?.controller.selectView("Tabela");
        plugin.emitChange();
        await sleep(100);
      }
    });
    await check("hub: Group divide o Cronograma e a Tabela em blocos; Properties muda o cartão do Quadro; botão sem efeito fica inativo", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const h = leaf.view.screen?.tab.controller;
      const view = (name) => h.query.views.find((v) => v.name === name);
      const change = (name, patch) => {
        Object.assign(view(name), patch);
        h.query.save();
      };
      const show = async (name, sel) => {
        h.selectView(name);
        return until(`${name} desenhado`, () => h.viewName === name && el.querySelector(sel));
      };
      const byProject = { groupBy: { property: "note.project", direction: "ASC" } };
      const title = store.get(PROJECT).title;
      const inert = (which) => el.querySelector(`.bases-toolbar-${which}-menu .text-icon-button`).matches(".is-disabled");
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        await show("Quadro", ".wi-card");
        assert(!inert("sort") && !inert("group") && !inert("properties"), "o Quadro já nasceu diferente");
        const id = store.index.all().find((x) => x.type === "task" && x.status === "todo" && store.index.projectOf(x.id)?.id === PROJECT).id;
        const card = () => el.querySelector(`.wi-card[data-id="${id}"]`);
        const heading = () => [...el.querySelectorAll(".bases-group-heading")].find((e) => e.querySelector(".bases-group-value").textContent === title);
        change("Quadro", { order: ["note.title", "note.project"] });
        await until("cartão da tarefa", card);
        card().scrollIntoView({ block: "center" });
        await until("cartão com o projeto", () => card()?.querySelector(".wi-card-field"));
        assert(card().querySelector(".wi-card-field").textContent === `Projeto: ${title}`, card().textContent);
        assert(!card().querySelector(".wi-card-path") && !card().querySelector(".wi-card-dates"), "sobrou caminho ou data");

        await show("Cronograma", ".wi-gantt-body [data-id]");
        assert(!inert("properties") && !inert("sort") && !inert("group"), "Cronograma: botões");
        const rows = () => h.view.data.groupedData.reduce((n, g) => n + (h.view.isGroupCollapsed(g) ? 0 : g.entries.length), 0);
        const n = rows();
        change("Cronograma", byProject);
        await until("blocos do Cronograma", () => el.querySelector(".wi-split-table .bases-group-heading") && el.querySelectorAll(".wi-time-band").length > 1);
        assert(rows() === n && misaligned(el) < 1, `${rows()} linhas de ${n}, ${misaligned(el)} px de diferença`);
        heading().click();
        await until("bloco recolhido", () => rows() === n - store.index.all().filter((i) => store.index.projectOf(i.id)?.id === PROJECT).length);
        assert(misaligned(el) < 1, "desalinhou ao recolher um bloco");
        heading().click();
        await until("bloco aberto", () => rows() === n);

        // abrir e fechar tudo, nas duas
        const foldAll = () => el.querySelector(".bases-view .wi-toggle-groups");
        foldAll().click();
        await until("Cronograma todo recolhido", () => rows() === 0 && !el.querySelector(".wi-gantt-body [data-id]"));
        [...el.querySelectorAll(".wi-split-table .bases-group-heading")].at(-1).click();
        await until("só o último aberto", () => rows() > 0);
        assert(foldAll().getAttribute("aria-label") === "Expandir todos os grupos", "o botão não acompanhou");
        foldAll().click();
        await until("Cronograma todo aberto", () => rows() === n);

        change("Tabela", byProject);
        await show("Tabela", ".bases-tr");
        await until("Tabela agrupada", foldAll);
        const tableHeads = () => [...el.querySelectorAll(".bases-table .bases-group-heading")];
        const folded = () => tableHeads().filter((e) => e.querySelector(".collapse-icon").matches(".is-collapsed")).length;
        await until("títulos na Tabela", () => tableHeads().length > 1 && folded() === 0);
        assert(getComputedStyle(foldAll().parentElement).opacity === "1", "o botão da Tabela não aparece");
        foldAll().click();
        await until("Tabela toda recolhida", () => tableHeads().length > 1 && folded() === tableHeads().length);
        tableHeads()[0].click();
        await until("o botão da Tabela acompanha", () => folded() === tableHeads().length - 1 && foldAll().getAttribute("aria-label") === "Expandir todos os grupos");
        foldAll().click();
        await until("Tabela toda aberta", () => folded() === 0 && foldAll().getAttribute("aria-label") === "Recolher todos os grupos");
        change("Tabela", { groupBy: undefined });
        await until("sem grupos, sem o botão", () => !foldAll());

        await show("Calendário", ".wi-cal");
        assert(["sort", "group", "properties"].every(inert) && !inert("filter"), "Calendário: botões");
        const group = el.querySelector(".bases-toolbar-group-menu");
        assert(group.title && group.isShown(), "sem explicação, ou sumiu");
        group.querySelector(".text-icon-button").click();
        assert(!h.groupMenu.toolbarItem.menu.isOpen, "o botão inativo abriu");
        h.selectView("Tabela");
        await until("Tabela com tudo", () => !["sort", "group", "properties"].some(inert) && !group.title);

        // no seletor, cada layout começa com as suas propriedades; o que foi escolhido à mão fica
        const { menu } = h.viewMenu.toolbarItem;
        menu.setOpen(true);
        h.viewMenu.promptForAddView();
        const form = menu.pageStack.at(-1);
        const order = (type) => {
          form.view.type = type;
          form.renderForm(form.view);
          return form.view.order.join().replaceAll("note.", "");
        };
        const orders = ["work-items-table", "work-items-kanban", "work-items-table"].map(order).join(" ");
        const own = (form.view.order = ["note.title"]) && order("work-items-kanban");
        form.view.type = "work-items-table";
        menu.setOpen(false);
        assert(orders === "title,type,status,start,end title,path,start,end title,type,status,start,end" && own === "title", `${orders} | ${own}`);
      } finally {
        plugin.hub = kept;
        leaf.view.screen.reload();
        h.selectView("Tabela");
        plugin.emitChange();
        await sleep(100);
      }
    });
    await check("hub: Início soma os status e põe os projetos com problema primeiro; a janela de status cria, renomeia, muda a cor e o que conta como feito", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const h = leaf.view.screen?.tab.controller;
      const [A, B] = ["Smoke entregue", "Smoke publicado"];
      const task = store.create({ type: "task", title: "Tarefa do status", end: "2020-01-01" });
      const modal = () => document.querySelector(".wi-statuses");
      const row = (s) => modal()?.querySelector(`[data-status="${s}"]`);
      const set = (node, value) => {
        node.value = value;
        node.dispatchEvent(new Event("change", { bubbles: true }));
      };
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        h.selectView("Início");
        const legend = (s) => el.querySelector(`.wi-dash-status[data-status="${s}"]`);
        await until("contagem por status", () => legend("todo"));
        const total = [...el.querySelectorAll(".wi-dash-status .wi-dash-count")].reduce((n, e) => n + Number(e.textContent), 0);
        assert(total === Number(el.querySelector('[data-card="statuses"] .wi-dash-head .wi-dash-count').textContent), `soma ${total}`);
        const chips = [...el.querySelectorAll(".wi-dash-chip")].reduce((n, e) => n + parseInt(e.textContent), 0);
        assert(chips === Number(el.querySelector('[data-card="groups"] .wi-dash-count').textContent), `${chips} projetos nas situações`);
        const tones = [...el.querySelectorAll('[data-card="groups"] .wi-dash-alert')].map((e) => Number(e.matches(".mod-warn")));
        assert(tones.length && tones.every((t, i) => !i || tones[i - 1] <= t), "projeto para olhar antes de um com problema");

        el.querySelector('[aria-label="Gerenciar status"]').click();
        await until("janela", modal);
        modal().querySelector(".wi-statuses-add input").value = A;
        modal().querySelector(".wi-statuses-add button").click();
        await until("status criado", () => row(A));
        assert(plugin.hub.config.includes(A), "não virou coluna do Quadro");
        store.update(task.id, { status: A });
        await until("status novo no Início", () => legend(A)?.querySelector(".wi-own-purple"));
        const late = () => [...el.querySelectorAll('[data-card="overdue"] [data-id]')].some((e) => e.dataset.id === task.id);
        await until("ainda atrasa", late);
        set(row(A).querySelector("select"), "done");
        await until("feito não atrasa", () => !late());
        store.update(task.id, { status: "done" });
        await until("nos feitos da semana", () => el.querySelector(`[data-card="finished"] [data-id="${task.id}"]`));
        store.update(task.id, { status: A });
        row(A).querySelector('[data-color="pink"]').click();
        await until("cor nova", () => legend(A)?.querySelector(".wi-own-pink"));
        set(row(A).querySelector("input"), B);
        await until("nome novo", () => row(B) && !row(A) && legend(B)?.querySelector(".wi-own-pink"));
        assert(store.get(task.id).status === B && plugin.statusLook(B).done && plugin.hub.config.includes(B) && !plugin.hub.config.includes(A), "o nome antigo ficou em algum lugar");
        await until("nome novo no arquivo", async () => (await disk(task.id))?.status === B);
        assert(!plugin.renameStatus(B, "feito") && store.get(task.id).status === B, "aceitou um nome repetido");
        h.selectView("Quadro");
        await until("coluna com a cor", () => el.querySelector(`.wi-board > [data-column="${B}"] .wi-board-dot.wi-own-pink`) && el.querySelector(`.wi-board > [data-column="${B}"] [data-id="${task.id}"]`));
        store.remove(task.id);
        await until("sem itens", () => plugin.removeStatus(B));
        assert(!plugin.statuses().includes(B) && !plugin.settings.statusLooks[B] && !plugin.hub.config.includes(B), "sobrou o status");
      } finally {
        modal()?.closest(".modal-container")?.querySelector(".modal-close-button, .modal-header-button")?.click();
        if (store.get(task.id)) store.remove(task.id);
        for (const s of [A, B]) {
          if (plugin.settings.statuses.includes(s)) plugin.removeStatus(s);
          delete plugin.settings.statusLooks[s];
        }
        plugin.hub = kept;
        leaf.view.screen.reload();
        h.selectView("Tabela");
        await sleep(100);
      }
    });
    await check("hub: Quadro, com colunas pelo Group, ocultas, recolhidas, faixas e arraste entre projetos", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const h = leaf.view.screen?.tab.controller;
      const view = () => h.query.views.find((v) => v.name === "Quadro");
      const names = () => [...el.querySelectorAll(".wi-board > .wi-board-col")].map((c) => c.dataset.column).join();
      const col = (key, inside = ".wi-board") => el.querySelector(`${inside} > .wi-board-col[data-column="${key}"]`);
      const hidden = (key) => el.querySelector(`.wi-board-hidden-col[data-column="${key}"]`);
      const fire = (type, node, dataTransfer) => node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      const card = (id) => el.querySelector(`.wi-card[data-id="${id}"]`);
      /** Devolve se o lugar aceitou. */
      const dragTo = (id, to) => {
        const from = card(id);
        const data = new DataTransfer();
        fire("dragstart", from, data);
        const refused = fire("dragover", to, data);
        if (!refused) fire("drop", to, data);
        fire("dragend", from, data);
        return !refused;
      };
      const labels = (s) => ({ todo: "A fazer", doing: "Fazendo", blocked: "Bloqueado", paused: "Pausado", done: "Feito", cancelled: "Cancelado" })[s];
      const ALL = "A fazer,Fazendo,Bloqueado,Pausado,Feito,Cancelado";
      const OWN = "Smoke em revisão";
      const made = [];
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        h.selectView("Quadro");
        await until("colunas", () => names() === ALL && el.querySelector(".wi-card"));
        const show = (name, sel) => {
          h.selectView(name);
          return until(`${name} desenhada`, () => h.viewName === name && el.querySelector(sel));
        };
        const shown = [...el.querySelectorAll(".wi-board .wi-card")].map((e) => e.dataset.id);
        assert(new Set(shown).size === shown.length && shown.every((id) => labels(store.get(id).status) === card(id).closest(".wi-board-col").dataset.column), "cartão na coluna errada");

        // cada coluna rola sozinha, e a vazia aceita soltar na altura toda
        const board = el.querySelector(".wi-board").getBoundingClientRect();
        const list = col("A fazer").querySelector(".wi-board-list");
        const host = el.querySelector(".bases-view");
        assert(list.scrollHeight > list.clientHeight && host.scrollHeight <= host.clientHeight + 1, `lista ${list.scrollHeight}/${list.clientHeight}, tela ${host.scrollHeight}/${host.clientHeight}`);
        assert([...el.querySelectorAll(".wi-board > .wi-board-col")].every((c) => c.getBoundingClientRect().height > board.height * 0.9), "coluna curta");
        list.scrollTop = list.scrollHeight;
        await until("último cartão preenchido", () => list.lastElementChild.querySelector(".wi-card-title"));

        const id = store.index.all().find((i) => i.type === "task" && i.status === "todo" && store.index.projectOf(i.id)?.id === PROJECT && card(i.id)).id;
        const scrolled = list.scrollTop;
        assert(dragTo(id, col("Bloqueado")), "recusou outro status");
        await until("status novo", () => store.get(id).status === "blocked" && col("Bloqueado").contains(card(id)));
        assert(Math.abs(col("A fazer").querySelector(".wi-board-list").scrollTop - scrolled) < 400 && !el.querySelector(".wi-drag-active"), "perdeu a rolagem, ou ficou em arraste");

        // o cartão abre no painel pelo clique e pelo Enter; os botões dele, não
        const panel = () => app.workspace.getLeavesOfType("work-items-item")[0]?.view.getState().item;
        const task = store.index.all().find((i) => i.type === "task" && i.end && i.id !== id && !i.note && card(i.id)?.querySelector(".wi-card-foot")).id;
        card(id).click();
        await until("clique abre o painel", () => panel() === id);
        await sleep(200); // o Obsidian ignora outra troca enquanto termina esta
        card(task).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        await until("Enter abre o painel", () => panel() === task);
        card(id).querySelector(".wi-menu-btn").click();
        await sleep(100);
        assert(panel() === task, "o botão do cartão abriu o painel");
        document.querySelectorAll(".menu").forEach((m) => m.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
        const late = [...el.querySelectorAll(".wi-board .wi-card.wi-overdue")].find((c) => c.querySelector(".wi-card-foot"));
        assert(late.querySelector(".wi-card-dates.wi-late")?.title.startsWith("Atrasado"), "atraso sem sinal na data");

        // começa com tarefas e reuniões; o concluído agora vai para o alto de Feito
        assert(shown.every((x) => ["task", "meeting"].includes(store.get(x).type)), "projeto ou atividade à vista");
        const back = store.get(id).status;
        store.update(id, { status: "done" });
        await until("recém-concluído no alto", () => col("Feito").querySelector(".wi-board-list > .wi-card")?.dataset.id === id);
        store.update(id, { status: back });
        await until("reaberto", () => col(labels(back)).contains(card(id)));

        // arrastar o título muda a ordem das colunas
        const grip = col("Feito").querySelector(".wi-board-head");
        const side = col("A fazer").getBoundingClientRect();
        const cargo = new DataTransfer();
        fire("dragstart", grip, cargo);
        const over = (type) => col("A fazer").dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: cargo, clientX: side.left + 5 }));
        over("dragover");
        assert(col("A fazer").matches(".wi-col-before") && !el.querySelector(".wi-card-slot"), "sem a linha de onde a coluna entra");
        over("drop");
        fire("dragend", grip, cargo);
        await until("coluna no começo", () => names() === "Feito,A fazer,Fazendo,Bloqueado,Pausado,Cancelado" && !el.querySelector(".wi-drag-active, .wi-col-before"));
        view().setGroupOrder(ALL.split(","));
        await until("ordem de volta", () => names() === ALL);

        // ordem manual: o espaço aparece onde o cartão vai cair, e só ali
        const order = (key) => [...col(key).querySelectorAll(".wi-board-list > .wi-card[data-id]")].map((c) => c.dataset.id);
        const at = (type, node, y, data) => node.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientY: y }));
        const was = order("Bloqueado");
        const [first] = was;
        const places = () => was.map((x) => x !== lift.dataset.id && store.get(x).board_order).join();
        const lift = card(was.slice(1).find((x) => x !== id && store.get(x).type === "task"));
        const kept2 = places();
        const data = new DataTransfer();
        fire("dragstart", lift, data);
        await until("espaço no lugar do cartão", () => lift.matches(".wi-card-lifted") && lift.nextElementSibling?.matches(".wi-card-slot"));
        const top = card(first).getBoundingClientRect().top + 2;
        at("dragover", col("Bloqueado"), top, data);
        assert(card(first).previousElementSibling?.matches(".wi-card-slot") && el.querySelectorAll(".wi-card-slot").length === 1, "o espaço não foi para o alto");
        at("drop", col("Bloqueado"), top, data);
        fire("dragend", lift, data);
        await until("ordem nova", () => order("Bloqueado")[0] === lift.dataset.id && !el.querySelector(".wi-card-slot, .wi-card-lifted"));
        await until("posição no arquivo", async () => typeof (await disk(lift.dataset.id)).board_order === "number");
        assert(places() === kept2, "mexeu em outro cartão");
        store.undo();
        await until("desfeito", () => order("Bloqueado").join() === was.join());

        // cor: a do projeto; por status, só quando ele não é a coluna
        const hue = store.get(PROJECT).color;
        store.update(PROJECT, { color: "pink" });
        await until("cor do projeto", () => card(id).matches(".wi-card-strip.wi-bar-pink"));
        view().set("color_by", "status");
        await until("sem repetir o status", () => el.querySelector(".wi-board .wi-card") && !el.querySelector(".wi-card-strip"));
        view().set("color_by", null);
        store.update(PROJECT, { color: hue });

        // esconder, soltar na escondida e trazer de volta ao lugar
        const menu = async (key, title) => {
          col(key).querySelector('[aria-label="Opções da coluna"]').click();
          (await until(title, () => [...document.querySelectorAll(".menu .menu-item")].find((m) => m.textContent === title))).click();
        };
        const native = app.vault.getConfig("nativeMenus");
        app.vault.setConfig("nativeMenus", false);
        try {
          const doing = col("Fazendo").querySelectorAll(".wi-card").length;
          await menu("Fazendo", "Ocultar coluna");
          await until("coluna escondida", () => names() === ALL.replace("Fazendo,", "") && hidden("Fazendo"));
          const before = Number(hidden("Fazendo").querySelector(".wi-board-count").textContent);
          assert(before === doing, `oculta conta ${before}, a coluna contava ${doing}`);
          assert(dragTo(id, hidden("Fazendo")), "a oculta recusou");
          await until("foi para a oculta", () => store.get(id).status === "doing" && !card(id) && Number(hidden("Fazendo").querySelector(".wi-board-count").textContent) === before + 1);
          hidden("Fazendo").querySelector("button").click();
          await until("voltou ao lugar", () => names() === ALL && !el.querySelector(".wi-board-hidden"));

          await menu("Feito", "Recolher coluna");
          const strip = await until("coluna recolhida", () => col("Feito")?.matches(".wi-board-folded") && col("Feito"));
          assert(strip.getBoundingClientRect().width < 60 && dragTo(id, strip), "a recolhida recusou, ou ficou larga");
          await until("feito pela tira", () => store.get(id).status === "done");
          await until("a que recebeu o item abriu", () => !col("Feito").matches(".wi-board-folded") && !view().get("folded").length);
          await menu("Feito", "Recolher coluna");
          await until("recolhida de novo", () => col("Feito").matches(".wi-board-folded") && view().get("folded").join() === "status=Feito");
          col("Feito").querySelector(".wi-board-unfold").click();
          await until("coluna aberta", () => !col("Feito").matches(".wi-board-folded"));
        } finally {
          app.vault.setConfig("nativeMenus", native);
        }
        store.update(id, { status: "todo" });

        /** Abre a coluna, se estiver recolhida por não ter itens. */
        const unfold = async (key) => {
          (col(key) ?? col(key, ".wi-board-heads")).querySelector(".wi-board-unfold")?.click();
          await until(`${key} aberta`, () => !(col(key) ?? col(key, ".wi-board-heads")).matches(".wi-board-folded"));
        };
        const add = async (box, title) => {
          box.querySelector('[aria-label^="Adicionar em"], .wi-add-btn').click();
          const input = await until("linha nova", () => box.querySelector(".wi-draft-title"));
          input.value = title;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          const item = await until("item novo", () => store.index.all().find((i) => i.title === title));
          made.push(item.id);
          el.querySelector(".wi-draft-title")?.blur();
          await until("linha fechada", () => !el.querySelector(".wi-draft"));
          return item;
        };
        await unfold("Pausado");
        assert((await add(col("Pausado"), "Nova no quadro")).status === "paused", "nasceu com outro status");
        el.querySelector(".bases-toolbar-new-item-menu .text-icon-button").click();
        await until("New abre na primeira coluna", () => col("A fazer").querySelector(".wi-draft-title"));
        el.querySelector(".wi-draft-title").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

        // "Novo status" no menu Group cria um de verdade: coluna, seletores, cor e arquivo
        const page = () => h.groupMenu.toolbarItem.menu.pageStack.at(-1);
        const choices = () => [...document.querySelectorAll(".wi-lane-choice button")];
        const choice = () => `${choices().map((b) => b.textContent).join()}: ${choices().find((b) => b.ariaChecked === "true")?.textContent}`;
        const actions = () => page().items.filter((i) => i.group === "actions").map((i) => i.name);
        h.groupMenu.open();
        await until("menu Group", () => choices().length);
        const add2 = page().items.find((i) => i.name === "Novo status");
        assert(add2 && !add2.error, `sem Novo status: ${actions()}`);
        add2.callback();
        const typed = await until("campo do nome", () => document.querySelector(".bases-group-row.is-editing [contenteditable], .bases-group-row.is-editing input:not([type=checkbox])"));
        typed.focus();
        if (typed.isContentEditable) typed.textContent = OWN;
        else typed.value = OWN;
        typed.dispatchEvent(new Event("input", { bubbles: true }));
        typed.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        typed.blur();
        await until("coluna do status novo", () => col(OWN)?.querySelector(".wi-board-dot.wi-badge-own") && plugin.settings.statuses.includes(OWN));
        assert(plugin.addStatus("  FEITO ") === "Feito" && plugin.addStatus(OWN.toUpperCase()) === OWN && plugin.settings.statuses.filter((s) => s === OWN).length === 1, "criou um status repetido");
        const options = page().groupByRow.propertyCombobox;
        options.buttonEl.click();
        const offered = await until("propriedades das colunas", () => {
          const found = [...document.querySelectorAll(".combobox .suggestion-item .suggestion-title")].map((e) => e.textContent);
          return found.length && found;
        });
        assert(offered.sort().join() === "Projeto,Status,Tipo", `propriedades oferecidas: ${offered}`);
        options.close?.();
        h.groupMenu.toolbarItem.menu.setOpen(false);
        assert(dragTo(id, col(OWN)), "a coluna nova recusou");
        await until("status próprio no arquivo", async () => (await disk(id)).status === OWN && col(OWN).contains(card(id)));
        assert(plugin.removeStatus(OWN) === false && plugin.settings.statuses.includes(OWN), "excluiu um status em uso");
        store.update(id, { status: "todo" });
        await until("coluna vazia", () => col(OWN) && !col(OWN).querySelector(".wi-card"));
        app.vault.setConfig("nativeMenus", false);
        await unfold(OWN);
        try {
          await menu(OWN, "Excluir status");
        } finally {
          app.vault.setConfig("nativeMenus", native);
        }
        await until("status excluído", () => names() === ALL && !plugin.settings.statuses.includes(OWN));

        // faixas por projeto: soltar em outra muda os dois
        h.groupMenu.open();
        await until("faixas no menu Group", () => choice() === "Nenhuma,Projeto,Tipo: Nenhuma");
        choices()[1].click();
        assert(choice() === "Nenhuma,Projeto,Tipo: Projeto", choice());
        // o menu aberto fica com o foco, e o clique simulado não o fecha
        h.groupMenu.toolbarItem.menu.setOpen(false);
        const title = store.get(PROJECT).title;
        const cell = (lane, key) => col(key, `.wi-board-row[data-lane="${lane}"]`);
        await until("faixas", () => cell(title, "A fazer")?.contains(card(id)));
        assert(!card(id).querySelector(".wi-card-path")?.textContent.includes(title), "o caminho repete o projeto da faixa");
        const heads = [...el.querySelectorAll(".wi-board-heads .wi-board-count")].reduce((n, e) => n + Number(e.textContent), 0);
        assert(heads === el.querySelectorAll(".wi-board .wi-card").length, "faixas com cartão repetido ou faltando");
        const other = store.index.all().find((i) => i.type === "project" && i.id !== PROJECT && el.querySelector(`.wi-board-row[data-lane="${i.title}"]`));
        const parent = store.get(id).parent_id;
        assert(dragTo(id, cell(other.title, "Fazendo")), "recusou outra faixa");
        await until("projeto e status novos", () => store.get(id).parent_id === other.id && store.get(id).status === "doing" && cell(other.title, "Fazendo").contains(card(id)));
        store.move(id, parent);
        store.update(id, { status: "todo" });
        await unfold("Bloqueado");
        const born = await add(cell(other.title, "Bloqueado"), "Nova na faixa");
        assert(born.parent_id === other.id && born.status === "blocked", `nasceu em ${born.parent_id}, ${born.status}`);
        const head = () => [...el.querySelectorAll(".wi-board-lane-head")].find((b) => b.querySelector(".wi-board-name").textContent === title);
        head().click();
        await until("faixa recolhida", () => head()?.getAttribute("aria-expanded") === "false" && !cell(title, "A fazer"));
        view().set("folded", null);
        await until("faixa aberta de novo", () => cell(title, "A fazer"));
        const opened = el.querySelectorAll(".wi-board-row[data-lane]").length;
        app.vault.setConfig("nativeMenus", false);
        try {
          const all = async (item) => {
            el.querySelector('.wi-board-heads [aria-label="Opções da coluna"]').click();
            (await until(item, () => [...document.querySelectorAll(".menu .menu-item")].find((m) => m.textContent === item))).click();
          };
          await all("Recolher todas as faixas");
          await until("faixas recolhidas", () => !el.querySelector(".wi-board-row[data-lane]") && el.querySelectorAll(".wi-board-lane-head").length === opened);
          await all("Abrir todas as faixas");
          await until("faixas abertas", () => el.querySelectorAll(".wi-board-row[data-lane]").length === opened);
        } finally {
          app.vault.setConfig("nativeMenus", native);
        }

        // escolher Projeto nas colunas passa os status para as faixas; a lixeira traz os status de volta
        h.groupMenu.open();
        await until("menu Group de novo", () => choices().length);
        page().setGroupBy("note.project", "MANUAL");
        await until("eixos trocados", () => col(title, '.wi-board-row[data-lane="A fazer"]')?.contains(card(id)) && choice() === "Nenhuma,Tipo,Status: Status");
        assert(document.querySelectorAll(".bases-group-list input:checked").length > 1, "colunas desmarcadas no menu");
        assert(!actions().includes("Novo status") && actions().length === 1, `ações por projeto: ${actions()}`);
        page().setGroupBy(null);
        await until("lixeira volta aos status", () => cell(title, "A fazer")?.contains(card(id)) && choice() === "Nenhuma,Projeto,Tipo: Projeto" && view().groupOrder.join() === ALL);
        choices()[0].click();

        // trocar a propriedade no menu Group traz todas as colunas marcadas
        await until("sem faixas", () => col("A fazer"));
        view().setGroupBy({ property: "note.project", direction: "ASC" });
        await until("colunas por projeto", () => col(title)?.contains(card(id)) && col(""));
        assert(!el.querySelector(".wi-board-hidden") && col("").querySelector(".wi-board-name").textContent === "Sem projeto", "faltou coluna");
        view().set("types", ["project", "activity", "meeting", "task"]);
        plugin.emitChange(); // é o que o popover da contagem faz
        await until("projetos à vista", () => card(PROJECT));
        assert(!dragTo(PROJECT, col(other.title)), "aceitou projeto dentro de projeto");
        assert(dragTo(id, col(other.title)), "recusou outro projeto");
        await until("mudou de projeto", () => store.get(id).parent_id === other.id && col(other.title).contains(card(id)));
        store.move(id, parent);
        view().setGroupOrder([]);
        (await until("nenhuma marcada", () => el.querySelector(".wi-board-none button"))).click();
        await until("todas de volta", () => col(title) && !el.querySelector(".wi-board-none"));
        view().setGroupBy(null);
        await until("sem agrupamento, status", () => names() === ALL);
        h.groupMenu.toolbarItem.menu.setOpen(false);
        await show("Tabela", ".bases-tr");
        h.groupMenu.open();
        await until("menu Group da tabela", () => document.querySelector(".bases-groupby-container"));
        assert(!choices().length && document.querySelector(".bases-groupby-container .bases-toolbar-section-header").textContent !== "Colunas", "as faixas ficaram no menu da Tabela");
        h.groupMenu.toolbarItem.menu.setOpen(false);
      } finally {
        for (const it of store.index.all()) if (it.status === OWN) store.update(it.id, { status: "todo" });
        if (plugin.settings.statuses.includes(OWN)) plugin.removeStatus(OWN);
        for (const x of made) store.remove(x);
        plugin.hub = kept;
        leaf.view.screen.reload();
        h.selectView("Tabela");
        plugin.emitChange();
        await sleep(100);
      }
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
        const hub = await until("hub sem o Bases", () => leaf.view.screen?.offline);
        assert(!command() && !el.querySelector(".bases-toolbar-filter-menu"), "sobrou algo do Bases");
        for (const [name, sel] of [["Início", ".wi-view-dashboard > div > *"], ["Cronograma", ".wi-gantt-row"], ["Calendário", ".wi-view-calendar > div > *"], ["Quadro", ".wi-board [data-id]"]]) {
          hub.select(name);
          await until(`sem o Bases: ${name}`, () => el.querySelector(sel));
          assert(picker(el).textContent === name && !!el.querySelector(".wi-hub-off-bar button") === (name !== "Início") && !el.querySelector(".wi-hub-off"), `${name}: barra errada`);
        }
        hub.select("Calendário");
        const mode = (m) => until(`modo ${m} sem o Bases`, () => el.querySelector(`.wi-cal-modes [data-mode="${m}"]`));
        (await mode("week")).click();
        await until("semana sem o Bases", () => el.querySelectorAll(".wi-time-day").length === 7 && plugin.hub.config.includes("mode: week"));
        (await mode("month")).click();
        await until("mês sem o Bases", () => el.querySelector(".wi-cal-scroll"));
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
      const h = await until("tela do Bases de volta", () => leaf.view.screen?.tab?.controller.view?.type.startsWith("work-items-") && leaf.view.screen?.tab.controller);
      assert(h.viewName === "Tabela", `voltou em ${h.viewName}`);
      await until("itens", () => h.results.size === store.index.all().length);
      assert(!leaf.view.contentEl.querySelector(".wi-hub-off-bar") && command(), "não voltou por inteiro");
      await until("abas do Bases de volta", () => tabs() === before);
      const { names } = await layouts(h);
      assert(names.join() === "Tabela,Início,Quadro,Calendário,Gantt", names.join());
    });
    await check("hub: o calendário ocupa a altura e, com os projetos à vista, mostra folga, estouro e o planejado", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const today = new Date();
      const day = (n) => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
      const p = store.create({ type: "project", title: "Projeto do mês", start: day(8), end: day(20) });
      const t = store.create({ type: "task", title: "Dentro", parent_id: p.id, start: day(10), end: day(14) });
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        const h = leaf.view.screen?.tab.controller;
        plugin.saveHub({ project: p.id });
        plugin.emitChange();
        h.selectView("Calendário");
        const bars = (id, sel = ".wi-cal-bar") => [...el.querySelectorAll(`.wi-cal ${sel}[data-id="${id}"]`)];
        await until("só a tarefa", () => bars(t.id).length && !bars(p.id).length);
        const weeks = [...el.querySelectorAll(".wi-cal-week")];
        const view = h.viewContainerEl.querySelector(".bases-view") ?? h.viewContainerEl;
        const gap = view.getBoundingClientRect().bottom - el.querySelector(".wi-cal-scroll").getBoundingClientRect().bottom;
        assert(gap < 30, `sobram ${gap} px embaixo do calendário`);
        const fits = Number(weeks[0].dataset.lanes);
        assert(weeks[0].scrollHeight <= weeks[0].clientHeight + 1 && fits >= 3, "as faixas não cabem na semana");
        el.style.height = "420px";
        await until("menos altura, menos faixas", () => Number(el.querySelector(".wi-cal-week").dataset.lanes) === 3);
        el.style.height = "";
        await until("altura de volta", () => Number(el.querySelector(".wi-cal-week").dataset.lanes) === fits);

        const twins = Array.from({ length: fits + 2 }, (_, i) => store.create({ type: "task", title: `Mesmo dia ${i}`, parent_id: p.id, start: day(25), end: day(25) }).id);
        const more = () => [...el.querySelectorAll(".wi-cal-more")].map((x) => x.textContent).join();
        await until("+N", () => more() === "+2");
        store.remove(twins.pop());
        await until("o último entra no lugar do +1", () => more() === "" && twins.every((id) => bars(id).length));
        const last = bars(twins.at(-1))[0];
        const box = last.closest(".wi-cal-week").getBoundingClientRect();
        assert([...twins].every((id) => bars(id)[0].getBoundingClientRect().bottom <= box.bottom), "a última faixa saiu da semana");
        for (const id of twins) store.remove(id);

        const count = el.querySelector(".bases-toolbar-result-count .text-icon-button");
        count.click();
        const pop = await until("tipos", () => document.querySelector(".wi-hub-kinds"));
        for (const type of ["project", "activity"]) {
          const box = pop.querySelector(`[data-type="${type}"]`);
          box.focus();
          box.click();
        }
        count.click();
        await until("projeto à vista", () => bars(p.id).length);
        assert(plugin.hub.config.includes("- project"), "todos os tipos não ficou guardado");
        const days = (els) => els.reduce((n, x) => n + Math.round(x.getBoundingClientRect().width / (x.closest(".wi-cal-week").clientWidth / 7)), 0);
        const slack = () => bars(p.id).flatMap((b) => [...b.querySelectorAll(".wi-cal-slack")]);
        assert(days(slack()) === 8, `${days(slack())} dias de folga`);
        store.update(t.id, { start: day(8), end: day(23) });
        await until("estouro", () => !slack().length && days(bars(p.id, ".wi-cal-plan.mod-over")) === 3);
        store.update(p.id, { start: null, end: null });
        await until("só o planejado", () => !bars(p.id).length && days(bars(p.id, ".wi-cal-plan.mod-only")) === 16);
        assert(bars(p.id, ".wi-cal-plan")[0].textContent === "Projeto do mês", "sem o nome");
      } finally {
        el.style.height = "";
        document.querySelector(".wi-hub-pop")?.remove();
        store.remove(p.id);
        plugin.hub = kept;
        leaf.view.screen.reload();
      }
    });
    await check("hub: datas pela metade ou apagadas continuam à vista; Delete na barra marcada apaga e Desfazer devolve", async () => {
      const day = (n) => `2026-12-${String(n).padStart(2, "0")}`;
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const full = { start: day(14), end: day(17) };
      const p = store.create({ type: "project", title: "Projeto das datas", ...full });
      const a = store.create({ type: "activity", title: "Atividade das datas", parent_id: p.id, ...full });
      const t = store.create({ type: "task", title: "Tarefa das datas", parent_id: a.id, ...full });
      const m = store.create({ type: "meeting", title: "Reunião das datas", parent_id: a.id, start: `${day(15)}T10:00`, end: `${day(15)}T11:00` });
      const focused = () => document.activeElement?.getAttribute("data-wi-key");
      const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      const undo = async () => (await until("Desfazer", () => [...document.querySelectorAll(".wi-undo")].pop())).click();
      const dates = (id) => `${store.get(id).start} ${store.get(id).end}`;
      const was = `${full.start} ${full.end}`;
      // o clique na barra troca o item do painel lateral, que pode ser o do usuário
      const panel = app.workspace.getLeavesOfType("work-items-item")[0];
      const shown = panel?.getViewState();
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        const h = leaf.view.screen?.tab.controller;
        plugin.saveHub({ project: p.id });
        plugin.emitChange();
        for (const name of ["Calendário", "Cronograma"]) h.query.views.find((v) => v.name === name).set("types", ["project", "activity", "meeting", "task"]);

        h.selectView("Cronograma");
        const row = (id, sel = "") => el.querySelector(`.wi-gantt-body [data-id="${id}"] ${sel}`);
        await until("barras", () => [p, a, t, m].every((x) => row(x.id, ".wi-gantt-bar")));
        for (const x of [p, a, t]) {
          store.update(x.id, { end: null });
          await until("só o início vira bolinha", () => row(x.id, ".wi-gantt-point") && !row(x.id, ".wi-gantt-bar"));
          store.update(x.id, { start: null, end: full.end });
          await until("só o fim vira losango", () => row(x.id, ".wi-gantt-milestone"));
          store.update(x.id, full);
          await until("barra de volta", () => row(x.id, ".wi-gantt-bar"));
        }
        const click = async (mark) => {
          const [x, y] = center(mark);
          ptr(mark, "pointerdown", x, y);
          ptr(document, "pointerup", x, y);
          await sleep(150); // o painel lateral abre
        };
        await click(row(t.id, ".wi-gantt-bar"));
        assert(focused() === `dates:${t.id}` && el.querySelectorAll(".wi-marked").length === 1, "a barra não ficou marcada");
        store.update(t.id, { title: "Tarefa com outro nome" });
        await until("marcada depois do redesenho", () => row(t.id, ".wi-marked") && focused() === `dates:${t.id}`);
        press("Escape");
        assert(!el.querySelector(".wi-marked"), "Esc não desmarca");
        await click(row(t.id, ".wi-gantt-bar"));
        press("Backspace");
        await until("sem datas, na mesma linha", () => dates(t.id) === "null null" && row(t.id, ".wi-gantt-drawable") && !row(t.id, ".wi-gantt-bar"));
        // sem a barra, o foco fica com a janela, e o atalho é o da aba ativa
        const mac = navigator.platform.startsWith("Mac");
        const modZ = (target, shiftKey = false) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: mac, ctrlKey: !mac, shiftKey, bubbles: true, cancelable: true }));
        modZ(document.body);
        await until("Cmd+Z devolve as datas", () => dates(t.id) === was && row(t.id, ".wi-gantt-bar"));
        modZ(document.body, true);
        await until("Cmd+Shift+Z refaz", () => dates(t.id) === "null null");
        store.update(a.id, { status: "doing" });
        await sleep(20);
        // na célula da tabela, uma vez só: o atalho nativo não desfaz outra ação junto
        modZ(el.querySelector(".wi-bases-table"));
        assert(store.get(a.id).status === "todo" && dates(t.id) === "null null", "desfez mais de uma ação");
        const field = document.body.createEl("textarea");
        modZ(field);
        field.remove();
        assert(dates(t.id) === "null null", "desfez com o foco num campo de texto");
        await undo();
        await until("datas de volta", () => dates(t.id) === was && row(t.id, ".wi-gantt-bar"));
        await click(row(m.id, ".wi-gantt-bar"));
        press("Delete");
        assert(store.get(m.id).start, "reunião ficou sem data");

        store.update(t.id, { start: null, end: null });
        await until("linha vazia", () => row(t.id, ".wi-gantt-drawable") && !row(t.id, ".wi-gantt-bar"));
        const y = center(row(t.id, ".wi-gantt-track"))[1];
        const left = el.querySelector(".wi-split-dates").getBoundingClientRect().left + 80;
        ptr(row(t.id, ".wi-gantt-track"), "pointerdown", left, y);
        ptr(document, "pointermove", left + 50, y);
        ptr(document, "pointerup", left + 50, y);
        await until("período marcado no arraste", () => row(t.id, ".wi-gantt-bar.wi-marked"));
        press("Delete");
        await until("e apagado em seguida", () => dates(t.id) === "null null");

        store.update(t.id, full);
        h.selectView("Calendário");
        const bars = (id, sel = ".wi-cal-bar") => [...el.querySelectorAll(`.wi-cal ${sel}[data-id="${id}"]`)];
        for (const x of [t, a, p]) {
          for (const half of [{ start: full.start, end: null }, { start: null, end: full.end }]) {
            store.update(x.id, half);
            await until(`um dia só: ${x.type}`, () => bars(x.id).length === 1 && Math.round(bars(x.id)[0].getBoundingClientRect().width / (bars(x.id)[0].closest(".wi-cal-week").clientWidth / 7)) === 1);
          }
          store.update(x.id, full);
        }
        // de uma semana a outra: os dois pedaços acendem
        store.update(t.id, { start: day(18), end: day(22) });
        const [bar] = await until("dois pedaços", () => bars(t.id).length === 2 && bars(t.id));
        await click(bar);
        assert(bars(t.id, ".wi-marked").length === 2, "nem todos os pedaços acenderam");
        press("Delete");
        await until("na lista sem data", () => !bars(t.id).length && el.querySelector(`.wi-cal-chip[data-id="${t.id}"]`));
        await undo();
        await until("de volta ao calendário", () => bars(t.id).length === 2 && dates(t.id) === `${day(18)} ${day(22)}`);
      } finally {
        if (panel) await panel.setViewState(shown);
        else app.workspace.getLeavesOfType("work-items-item")[0]?.detach();
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        store.remove(p.id);
        plugin.hub = kept;
        leaf.view.screen.reload();
      }
    });
    await check("painel: digitar a data grava só ao terminar; data pela metade volta a que estava", async () => {
      const t = store.create({ type: "task", title: "Data digitada", start: "2026-12-10", end: "2026-12-20" });
      const side = app.workspace.getRightLeaf(true);
      try {
        await side.setViewState({ type: "work-items-item", state: { item: t.id } });
        await app.workspace.revealLeaf(side);
        const year = () => side.view.containerEl.querySelector('[data-property-key="end"] [data-segment-type="year"]');
        const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
        const first = await until("campo", year);
        first.focus();
        press("ArrowUp");
        assert(store.get(t.id).end === "2026-12-20" && year().textContent === "2027", `gravou no meio da digitação, ou não mudou: ${year().textContent}`);
        store.update(t.id, { title: "Data digitada, com outra mudança" });
        await sleep(200);
        assert(year().textContent === "2027", "o redesenho perdeu o que se digitava");
        document.activeElement.blur();
        await until("gravou ao sair", () => store.get(t.id).end === "2027-12-20");
        await until("campo refeito", () => year() !== first && year()?.textContent === "2027");
        year().focus();
        press("Backspace");
        document.activeElement.blur();
        await sleep(100);
        assert(store.get(t.id).end === "2027-12-20", `data pela metade gravou ${store.get(t.id).end}`);
        // o teclado das propriedades: linha, valor e de volta
        const line = (key) => side.view.containerEl.querySelector(`[data-property-key="${key}"]`);
        line("status").focus();
        press("ArrowDown");
        assert(document.activeElement === line("start"), "a seta não foi para a propriedade de baixo");
        press("ArrowUp");
        press("Enter");
        assert(document.activeElement.matches(".wi-status-select"), "Enter não entrou no valor");
        press("Escape");
        assert(document.activeElement === line("status"), "Esc não voltou para a linha");
      } finally {
        document.querySelectorAll(".notice").forEach((n) => n.remove());
        side.detach();
        store.remove(t.id);
      }
    });
    await check("hub: o calendário rola sem fim, com o título no mês à vista e poucas semanas de cada vez; arrastar até a borda muda de mês", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const now = new Date();
      const month = (n) => new Date(now.getFullYear(), now.getMonth() + n, 1);
      const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const name = (n) => month(n).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
      const p = store.create({ type: "project", title: "Projeto da rolagem", start: null, end: null });
      const start = iso(new Date(now.getFullYear(), now.getMonth(), 15));
      const t = store.create({ type: "task", title: "Viajante", parent_id: p.id, start, end: start });
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        plugin.saveHub({ project: p.id });
        plugin.emitChange();
        leaf.view.screen?.tab.controller.selectView("Calendário");
        const view = () => el.querySelector(".wi-cal-scroll");
        const title = () => el.querySelector(".wi-cal-title").textContent;
        const bar = () => el.querySelector(`.wi-cal-bar[data-id="${t.id}"]:not(.wi-cal-preview)`);
        // já falhou sem causa conhecida: o estado diz se foi a altura, o mês ou o recorte
        await until("calendário", () => view() && bar()).catch((e) => {
          const days = [...el.querySelectorAll(".wi-cal-day")].map((d) => d.dataset.day).sort();
          throw new Error(`${e.message}: ${el.querySelector(".wi-cal-title")?.textContent}, ${days[0]} a ${days.at(-1)}, ${el.clientHeight}px, ${leaf.view.screen?.tab.controller.results.size} itens, à vista: ${el.isShown()}`);
        });
        assert(title() === name(0), `abriu em ${title()}`);
        const row = el.querySelector(".wi-cal-week").offsetHeight;
        const sorted = () => [...el.querySelectorAll(".wi-cal-week")].sort((a, b) => a.offsetTop - b.offsetTop).flatMap((w) => [...w.querySelectorAll(".wi-cal-day")].map((d) => d.dataset.day));

        // rolar: o título e os dias apagados acompanham, sem dia repetido nem faltando
        const home = view().scrollTop;
        for (let i = 0; i < 9; i++) {
          view().scrollTop += row / 2;
          await sleep(20);
        }
        await until("título do mês seguinte", () => title() === name(1));
        const seq = sorted();
        assert(seq.every((d, i) => !i || addDays(seq[i - 1], 1) === d), "dias fora de sequência");
        const dim = [...el.querySelectorAll(".wi-cal-day")].every((d) => d.classList.contains("wi-cal-out") !== d.dataset.day.startsWith(iso(month(1)).slice(0, 7)));
        assert(dim, "os dias apagados não são os de outro mês");
        view().scrollTop += row * 60;
        await sleep(60);
        assert(el.querySelectorAll(".wi-cal-week").length <= 16, `${el.querySelectorAll(".wi-cal-week").length} semanas de uma vez`);

        // redesenhar não sai do lugar
        const there = view().scrollTop;
        store.update(t.id, { title: "Viajante de novo" });
        await sleep(200);
        assert(Math.abs(view().scrollTop - there) <= 1, "o redesenho mudou o lugar");
        // a rolagem que chega atrasada ao calendário já trocado não leva o próximo para 1977
        const old = view();
        store.update(t.id, { title: "Viajante mais uma vez" });
        await until("trocou", () => view() && view() !== old);
        old.dispatchEvent(new Event("scroll"));
        store.update(t.id, { title: "Viajante de novo" });
        await sleep(200);
        assert(Math.abs(view().scrollTop - there) <= 1, `a rolagem atrasada levou para ${title()}`);

        el.querySelector(".wi-cal-today").click();
        await until("hoje", () => title() === name(0) && Math.abs(view().scrollTop - home) <= 1);
        const next = el.querySelector('[aria-label="Próximo mês"]');
        next.click();
        next.click();
        await until("dois cliques, dois meses", () => title() === name(2));
        // mudar um item no meio do deslize não o deixa pelo caminho
        el.querySelector(".wi-cal-today").click();
        await sleep(60);
        store.update(t.id, { title: "Viajante ainda" });
        await until("de volta", () => Math.abs(view().scrollTop - home) <= 1 && bar());

        // segurar perto da borda de baixo rola, e soltar grava em outro mês
        const [x, y] = center(bar());
        const edge = view().getBoundingClientRect().bottom - 6;
        const cursor = () => getComputedStyle(bar()).cursor;
        assert(cursor() === "default" && getComputedStyle(bar().querySelector(".wi-cal-handle")).cursor === "ew-resize", `cursor parado: ${cursor()}`);
        ptr(bar(), "pointerdown", x, y);
        assert(cursor() === "grabbing", `cursor ao segurar: ${cursor()}`);
        ptr(document, "pointermove", x, y + 10);
        ptr(document, "pointermove", x, edge);
        await until("rolou dois meses", () => title() === name(2));
        ptr(document, "pointermove", x, y);
        await sleep(60);
        const still = view().scrollTop;
        await sleep(80);
        assert(view().scrollTop === still, "continuou rolando longe da borda");
        assert(el.querySelector(".wi-cal-preview"), "sem a prévia");
        ptr(document, "pointerup", x, y);
        await sleep(100);
        assert(store.get(t.id).start.slice(0, 7) > start.slice(0, 7), `soltou em ${store.get(t.id).start}, com ${title()} no alto`);
        assert(new Date(`${store.get(t.id).start}T12:00`).getDay() === new Date(`${start}T12:00`).getDay(), "mudou o dia da semana");
      } finally {
        ptr(document, "pointerup", 0, 0);
        // o calendário lembra onde parou
        el.querySelector(".wi-cal-today")?.click();
        await until("de volta a hoje", () => el.querySelector(".wi-cal-title")?.textContent === name(0));
        store.remove(p.id);
        plugin.hub = kept;
        leaf.view.screen.reload();
      }
    });
    await check("hub: cor por projeto no Calendário e no Cronograma, escolhida no painel; o ícone do tipo tem a cor do nome e, com a tabela à vista, não se repete na barra", async () => {
      const kept = plugin.hub;
      const el = leaf.view.contentEl;
      const today = new Date();
      const day = (n) => `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
      const p = store.create({ type: "project", title: "Projeto colorido", status: "doing", start: day(8), end: day(20) });
      const t = store.create({ type: "task", title: "Dentro", parent_id: p.id, status: "blocked", start: day(10), end: day(14) });
      const panel = app.workspace.getLeavesOfType("work-items-item")[0];
      const before = panel?.getViewState();
      const side = panel ?? app.workspace.getRightLeaf(false);
      try {
        plugin.hub = null;
        leaf.view.screen.reload();
        const h = leaf.view.screen?.tab.controller;
        plugin.saveHub({ project: p.id });
        plugin.emitChange();
        const change = (name, key, value) => h.query.views.find((v) => v.name === name).set(key, value);
        const look = (id, sel) => {
          const bar = el.querySelector(`${sel}[data-id="${id}"], [data-id="${id}"] ${sel}`);
          return bar && { bar: getComputedStyle(bar).getPropertyValue("--wi-bar"), back: getComputedStyle(bar).backgroundColor, mark: !!bar.querySelector(".wi-mark svg"), slack: !!bar.querySelector(".wi-cal-slack, .wi-gantt-slack") };
        };
        const theme = (name) => getComputedStyle(document.body).getPropertyValue(`--color-${name}`);
        h.selectView("Calendário");
        change("Calendário", "types", ["project", "activity", "meeting", "task"]);
        await until("por status", () => look(t.id, ".wi-cal-bar")?.bar === theme("red") && look(t.id, ".wi-cal-bar").mark);
        change("Calendário", "color_by", "project");
        await until("sem cor é cinza", () => look(t.id, ".wi-cal-bar")?.mark && look(t.id, ".wi-cal-bar").bar !== theme("red"));
        await side.setViewState({ type: "work-items-item", state: { item: p.id } });
        const dot = () => side.view.contentEl.querySelector(".wi-title-color > .wi-color");
        (await until("bolinha da cor", dot)).click();
        side.view.contentEl.querySelector('.wi-color-list [data-color="purple"]').click();
        assert(store.get(p.id).color === "purple", "a cor não foi gravada");
        assert(!side.view.contentEl.querySelector(".wi-color-list"), "escolher não fechou as cores");
        await until("bolinha na cor nova", () => dot().matches(".wi-bar-purple") && getComputedStyle(dot()).backgroundColor !== "rgba(0, 0, 0, 0)");
        dot().click();
        assert(side.view.contentEl.querySelector('.wi-color-list [data-color="purple"][aria-pressed="true"]'), "a cor atual não está marcada");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        assert(!side.view.contentEl.querySelector(".wi-color-list"), "clicar fora não fechou as cores");
        const reading = () => side.view.contentEl.querySelector(".wi-insights")?.textContent ?? "";
        assert(reading().includes("está bloqueado"), `leitura do cronograma: ${reading()}`);
        const callout = () => side.view.contentEl.querySelector(".callout.wi-insights");
        const lines = () => callout().querySelector(".wi-insight").isShown();
        assert(lines(), "o callout começou recolhido");
        callout().querySelector(".callout-title").click();
        assert(!lines() && callout().querySelector(".wi-insights-count").isShown(), "o callout não recolheu");
        callout().querySelector(".callout-title").click();
        assert(lines(), "o callout não abriu");
        store.update(t.id, { end: day(24) });
        await until("a leitura acompanha as datas", () => reading().includes("O planejado passa 4 dias do prazo, por causa de Dentro."));
        store.update(t.id, { end: day(14) });
        await until("e volta", () => !reading().includes("passa"));
        for (const [name, sel] of [["Calendário", ".wi-cal-bar"], ["Cronograma", ".wi-gantt-bar"]]) {
          h.selectView(name);
          if (name === "Cronograma") change(name, "color_by", "project");
          await until(`a cor do projeto: ${name}`, () => [p, t].every((i) => look(i.id, sel)?.bar === theme("purple")));
          assert(look(t.id, sel).mark === (name === "Calendário") && look(p.id, sel).slack, `${name}: ícone ou folga`);
          if (name === "Calendário") {
            const [icon, title] = [".wi-mark svg", ".wi-chip-title"].map((s) => getComputedStyle(el.querySelector(`.wi-cal-bar[data-id="${t.id}"] ${s}, [data-id="${t.id}"] .wi-cal-bar ${s}`)).color);
            assert(icon === title, `ícone ${icon}, nome ${title}`);
            assert(el.querySelector(`.wi-cal-bar[data-id="${t.id}"]`).title.includes("Bloqueado"), "a dica não diz o status");
          }
          assert(look(t.id, sel).back !== look(p.id, sel).back, `${name}: mesmo tom em tipos diferentes`);
        }
        change("Cronograma", "color_by", "status");
        await until("Cronograma por status", () => look(t.id, ".wi-gantt-bar")?.bar === theme("red") && !look(t.id, ".wi-gantt-bar").mark);
      } finally {
        if (before) await side.setViewState(before);
        else side.detach();
        store.remove(p.id);
        plugin.hub = kept;
        leaf.view.screen.reload();
      }
    });
    await check("hub com abas: trocar, criar, renomear, reordenar, duplicar e excluir; o comando volta ao seletor", async () => {
      const kept = plugin.hub;
      const toggle = async (sel) => {
        app.commands.executeCommandById("work-items:toggle-hub-tabs");
        await until(sel, () => leaf.view.contentEl.querySelector(sel)?.offsetParent && leaf.view.screen?.tab?.controller.view);
      };
      const el = leaf.view.contentEl;
      const boxes = () => [...el.querySelectorAll(".wi-hub-tab")];
      const names = () => boxes().map((e) => e.textContent).join();
      const box = (name) => boxes().find((e) => e.textContent === name);
      const active = () => el.querySelector(".wi-hub-tab.is-active")?.textContent;
      const FIXED = "Início,Tabela,Cronograma,Calendário,Quadro";
      try {
        plugin.hub = null;
        await toggle(".wi-hub-tabs");
        const h = leaf.view.screen?.tab.controller;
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
        for (const [name, sel] of [["Quadro", ".wi-board"], ["Cronograma", ".wi-gantt-row"], ["Tabela", ".wi-bases-title"]]) {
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
          await until("abas sem o Bases", () => leaf.view.screen?.offline && names() === `${FIXED},Aba B,Aba C`);
          box("Quadro").querySelector("button").click();
          await until("quadro sem o Bases", () => active() === "Quadro" && el.querySelector(".wi-board"));
          assert(!el.querySelector(".wi-hub-tabs > .clickable-icon"), "oferece criar sem o Bases");
        } finally {
          await bases.enable();
        }
        await until("Bases de volta", () => leaf.view.screen?.tab?.controller.view && active() === "Quadro");
        await toggle(".bases-toolbar-views-menu");
        assert(!el.querySelector(".wi-hub-main .wi-hub-tabs") && picker(el).textContent === "Quadro", "não voltou ao seletor na mesma visualização");
      } finally {
        plugin.settings.hubViews = "menu";
        plugin.hub = kept;
        leaf.view.screen.mount();
      }
    });
    await check("hub: tarefa só com horário aparece no Cronograma, e marcar datas toma o lugar dele", async () => {
      const h = await openHub();
      const today = new Date();
      const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      const task = store.create({ type: "task", title: "Smoke só horário", parent_id: PROJECT });
      const slot = () => leaf.view.contentEl.querySelector(`.wi-gantt-row[data-id="${task.id}"] .wi-gantt-plan.mod-slot`);
      const view = h.query.views.find((v) => v.name === "Cronograma");
      try {
        store.update(task.id, { slots: [{ start: `${day}T14:00`, end: `${day}T15:00` }] });
        h.selectView("Cronograma");
        view.set("show_undated", false);
        const place = () => h.view.shown.findIndex((e) => e.wi.item.id === task.id);
        const bar = await until("horário no Cronograma", () => {
          const { scrollEl, shown } = h.view;
          if (place() >= 0) scrollEl.scrollTop = (scrollEl.scrollHeight * place()) / shown.length - scrollEl.clientHeight / 2;
          return slot();
        });
        const was = place();
        assert(bar.offsetWidth > 0 && bar.title.includes("14:00"), `horário desenhado com ${bar.offsetWidth}px: ${bar.title}`);
        store.update(task.id, { start: day, end: day });
        await until("a data toma o lugar do horário", () => !slot() && leaf.view.contentEl.querySelector(`.wi-gantt-row[data-id="${task.id}"] .wi-gantt-bar`));
        assert(place() === was, "marcar a data fez a linha pular");
      } finally {
        view.set("show_undated", null);
        store.remove(task.id);
      }
    });
    await check("hub: a página do item abre no lugar das visualizações, navega pelo caminho e pelas setas da aba, e volta como estava", async () => {
      const h = await openHub();
      const el = leaf.view.contentEl;
      const [main, page] = [el.querySelector(".wi-hub-main"), el.querySelector(".wi-hub-page")];
      const side = () => app.workspace.getLeavesOfType("work-items-item").map((l) => JSON.stringify(l.getViewState().state)).join();
      const before = side();
      const at = (id) => until(`página de ${id}`, () => leaf.view.page.item === id && page.isShown() && !main.isShown() && page.querySelector(".wi-item-title")?.value === store.get(id).title);
      plugin.settings.itemPages = "hub";
      try {
        h.selectView("Tabela");
        await until("tabela", () => h.view.type === "work-items-table" && el.querySelector(".bases-tbody [data-id]"));
        app.workspace.setActiveLeaf(leaf, { focus: true });
        // o clique em qualquer visualização passa por aqui
        const open = await until("botão de abrir", () => main.querySelector('.bases-tbody [aria-label="Abrir"]'));
        const first = open.closest("[data-id]").dataset.id;
        open.click();
        await at(first);
        await leaf.view.openItem(PROJECT);
        await at(PROJECT);
        const tab = (text) => [...page.querySelectorAll(".wi-hub-tab-name")].find((b) => b.textContent === text);
        await until("abas", () => [...page.querySelectorAll(".wi-hub-tab-name")].map((b) => b.textContent).join() === "Tabela,Cronograma,Calendário,Quadro");
        assert(page.querySelector('.metadata-property:last-child[data-property-key="notices"] .wi-insight')?.isShown(), "o projeto não tem a propriedade Avisos");
        try {
          // título, propriedades e notas na coluna das notas, conforme a opção do Obsidian
          page.style.cssText = "flex: none; width: 1400px; height: 100%";
          const readable = app.vault.getConfig("readableLineLength");
          try {
            const width = (on) => {
              app.vault.setConfig("readableLineLength", on);
              return page.querySelector(".metadata-container").offsetWidth;
            };
            const [narrow, wide] = [width(true), width(false)];
            assert(narrow <= 700 && wide > 1200, `coluna: ${narrow}px com a opção, ${wide}px sem ela`);
          } finally {
            app.vault.setConfig("readableLineLength", readable);
          }
        } finally {
          page.style.cssText = "";
        }
        assert(!page.querySelector(".callout") && [...page.querySelectorAll(".wi-summary-head")].length === 0, "sobrou no alto algo além das propriedades");
        tab("Tabela").click();
        await until("tabela na página", () => page.querySelector(".wi-panel-screen .bases-tbody [data-id]")?.offsetHeight > 0);
        // criar uma visualização daqui leva à aba dela
        const kept = structuredClone(plugin.hub);
        const { menu } = leaf.view.page.screen.tab.controller.viewMenu.toolbarItem;
        page.querySelector('[aria-label="Nova visualização"]').click();
        const field = menu.pageStack.at(-1).formEl.querySelector("input");
        field.value = "Smoke aba";
        field.dispatchEvent(new Event("input", { bubbles: true }));
        menu.pageStack.at(-1).saveEdits();
        await until("aba criada", () => page.querySelector(".wi-hub-tabs:not(.wi-note-head) .is-active")?.dataset.name === "Smoke aba");
        menu.setOpen(false);
        plugin.hub = kept;
        for (const screen of plugin.hubScreens) screen.reload();
        await until("sem a aba", () => !tab("Smoke aba"));
        tab("Tabela").click();
        // as notas: título, botões à direita e o texto embaixo
        const noteHead = page.querySelector(".wi-note-head");
        const actions = [...noteHead.querySelectorAll(".text-icon-button")];
        assert(noteHead.querySelector(".metadata-properties-heading").textContent === "Notas" && actions.length && !page.querySelector(".wi-item-actions"), "as notas não têm o título e os botões");
        const middle = (x) => x.getBoundingClientRect().top + x.getBoundingClientRect().height / 2;
        assert(actions.every((b) => Math.abs(middle(b) - middle(noteHead.querySelector(".metadata-properties-heading"))) < 3), "os botões não estão na linha do título");
        const right = noteHead.getBoundingClientRect().right - actions.at(-1).getBoundingClientRect().right;
        assert(right < 30 && noteHead.getBoundingClientRect().bottom <= page.querySelector(".wi-desc").getBoundingClientRect().top + 1, `botões a ${right}px da borda, ou o texto não está embaixo`);
        await leaf.view.openItem(act);
        await at(act);
        assert(side() === before, "mexeu no painel lateral");
        const head = leaf.view.containerEl.querySelector(".view-header-title-container");
        const crumb = (text) => [...head.querySelectorAll(".view-header-breadcrumb")].find((a) => a.textContent === text);
        const path = () => [...head.querySelectorAll(".view-header-breadcrumb, .view-header-title")].map((a) => a.textContent).join(" / ");
        assert(path() === `Hub de projetos / ${store.get(PROJECT).title} / ${store.get(act).title}`, `caminho no cabeçalho: ${path()}`);
        assert(leaf.tabHeaderInnerTitleEl.textContent === store.get(act).title, "a aba não tem o nome do item");
        assert(page.querySelector(".wi-panel-path").isShown() === !document.body.hasClass("show-view-header"), "o caminho aparece duas vezes, ou nenhuma");
        crumb(store.get(PROJECT).title).click();
        await at(PROJECT);
        app.commands.executeCommandById("app:go-back");
        await at(act);
        app.commands.executeCommandById("app:go-forward");
        await at(PROJECT);
        crumb("Hub de projetos").click();
        await until("de volta ao hub", () => leaf.view.page.item === null && main.isShown() && !page.isShown());
        assert(path() === "Hub de projetos", `cabeçalho no hub: ${path()}`);
        assert(leaf.view.screen.tab.controller === h && h.viewName === "Tabela", `voltou em ${h.viewName}`);
        await until("linhas", () => main.querySelector(".bases-tbody [data-id]")?.offsetHeight > 0);
      } finally {
        plugin.settings.itemPages = "panel";
        await leaf.view.openItem?.(null);
      }
    });
    await check("hub: o botão do projeto mostra a árvore dele no painel, que fica no lugar enquanto os itens abrem no hub", async () => {
      await openHub();
      const page = leaf.view.contentEl.querySelector(".wi-hub-page");
      const at = (id) => until(`página de ${id}`, () => leaf.view.page.item === id && page.querySelector(".wi-item-title")?.value === store.get(id).title);
      const panels = () => app.workspace.getLeavesOfType("work-items-item");
      const before = panels().map((l) => l.getViewState());
      const panel = () => panels()[0]?.view;
      const row = (id) => panel()?.contentEl.querySelector(`.tree-item-self[data-id="${id}"]`);
      const marked = () => [...panel().contentEl.querySelectorAll(".tree-item-self.is-active")].map((r) => r.dataset.id).join();
      plugin.settings.itemPages = "hub";
      try {
        await leaf.view.openItem(act);
        await at(act);
        const bar = leaf.view.containerEl.querySelector(".view-actions");
        const button = () => bar.querySelector('[aria-label="Mostrar o projeto no painel lateral"]');
        assert(!page.querySelector(".wi-tree-btn") && !button(), "o botão aparece fora do projeto");
        /** O que o "⋯" do cabeçalho oferece. */
        const more = async () => {
          const native = app.vault.getConfig("nativeMenus");
          app.vault.setConfig("nativeMenus", false);
          let opened = null;
          leaf.view.onPaneMenu = function (menu, source) {
            opened = menu;
            return Object.getPrototypeOf(this).onPaneMenu.call(this, menu, source);
          };
          try {
            [...bar.children].at(-1).click();
            const menu = await until("menu do cabeçalho", () => document.querySelector(".menu .menu-item") && document.querySelector(".menu"));
            const titles = [...menu.querySelectorAll(".menu-item")].map((m) => m.textContent);
            return titles.join();
          } finally {
            delete leaf.view.onPaneMenu;
            opened?.hide();
            app.vault.setConfig("nativeMenus", native);
          }
        };
        const ofAct = await more();
        assert(ofAct.includes("Mover para…") && ofAct.endsWith("Excluir"), `menu da atividade: ${ofAct}`);
        await leaf.view.openItem(PROJECT);
        await at(PROJECT);
        // com o cabeçalho à vista, a página não repete os botões
        const header = document.body.hasClass("show-view-header");
        try {
          for (const on of [false, true]) {
            document.body.toggleClass("show-view-header", on);
            for (const sel of [".wi-tree-btn", ".wi-panel-head .wi-menu-btn"]) assert(page.querySelector(sel).isShown() !== on, `${sel} com o cabeçalho ${on ? "à vista" : "escondido"}`);
          }
        } finally {
          document.body.toggleClass("show-view-header", header);
        }
        const ofProject = await more();
        assert(ofProject.endsWith("Excluir projeto e itens…") && !ofProject.includes("painel lateral"), `menu do projeto: ${ofProject}`);
        assert(bar.querySelectorAll('[aria-label="Mostrar o projeto no painel lateral"]').length === 1, "botão repetido no cabeçalho");
        button().click();
        await until("árvore no painel", () => panel()?.page.project === PROJECT && row(PROJECT)?.matches(".wi-summary-root") && row(act));
        assert(!panel().contentEl.querySelector(".metadata-container") && marked() === PROJECT, `marcado: ${marked()}`);
        const [name, crumb] = [row(PROJECT).querySelector(".tree-item-inner"), panel().contentEl.querySelector(".wi-crumb")];
        const off = crumb.getBoundingClientRect().left - name.getBoundingClientRect().left;
        assert(Math.abs(off) < 2 && !row(PROJECT).querySelector(".wi-type-icon") && Number(getComputedStyle(name).fontWeight) >= 700, `nome do projeto: caminho a ${off}px dele, peso ${getComputedStyle(name).fontWeight}`);
        const inside = store.create({ type: "task", title: "Smoke na árvore", parent_id: PROJECT });
        await until("a árvore acompanha", () => row(inside.id));
        store.remove(inside.id);
        // o painel tem o foco, como num clique de verdade
        app.workspace.setActiveLeaf(panel().leaf, { focus: true });
        row(act).click();
        await at(act);
        await until("linha marcada", () => marked() === act);
        assert(panel().page.project === PROJECT && panel().page.item === null, "o painel saiu da árvore");
        panel().contentEl.querySelector(".wi-crumb").click();
        await until("tela inicial", () => panel().page.project === null && panel().contentEl.querySelector(".wi-home-group") && row(PROJECT));
        await sleep(200); // o Obsidian ignora outra troca enquanto termina esta
        row(PROJECT).click();
        await until("de volta à árvore", () => panel().page.project === PROJECT && row(act));
        assert(leaf.view.page.item === act, "escolher o projeto no painel mudou o hub");
        row(PROJECT).click();
        await at(PROJECT);
        await leaf.view.openItem(null);
        await until("hub sem item", () => leaf.view.page.item === null && !button());
        const ofHub = await more();
        assert(ofHub === "Abrir painel de projetos,Gerenciar status…", `menu do hub: ${ofHub}`);
      } finally {
        plugin.settings.itemPages = "panel";
        if (before.length) await panels()[0].setViewState(before[0]);
        else for (const l of panels()) l.detach();
        app.workspace.setActiveLeaf(leaf, { focus: true });
        await leaf.view.openItem?.(null);
      }
    });
    await check("explorador: abre no hub, cria, renomeia, move, marca o item aberto e esconde os concluídos", async () => {
      const KEY = "work-items-explorer";
      const kept = app.loadLocalStorage(KEY);
      const had = app.workspace.getLeavesOfType(KEY);
      const left = { closed: app.workspace.leftSplit.collapsed, active: had.length ? null : app.workspace.leftSplit.children?.map((c) => c.currentTab) };
      app.saveLocalStorage(KEY, null);
      const made = [];
      await openHub();
      const page = leaf.view.contentEl.querySelector(".wi-hub-page");
      const at = (id) => until(`página de ${id}`, () => leaf.view.page.item === id && page.querySelector(".wi-item-title")?.value === store.get(id).title);
      let side = null;
      try {
        for (const l of had) l.detach();
        app.commands.executeCommandById("work-items:open-explorer");
        side = await until("explorador", () => app.workspace.getLeavesOfType(KEY)[0]);
        const el = side.view.containerEl;
        const row = (id) => el.querySelector(`.tree-item-self[data-id="${id}"]`);
        await until("projetos", () => row(PROJECT));
        assert(side.getRoot() === app.workspace.leftSplit && !row(act), "não está na barra da esquerda, ou começou aberto");
        assert(!el.querySelector(".tree-item-flair") && row(PROJECT).textContent === store.get(PROJECT).title, "a linha tem mais do que o nome");
        // a seta abre; o clique leva à página
        row(PROJECT).querySelector(".collapse-icon").click();
        await until("aberto pela seta", () => row(act));
        assert(leaf.view.page.item === null, "a seta abriu a página");
        const [a, b] = [row(PROJECT).getBoundingClientRect(), row(act).getBoundingClientRect()];
        assert(Math.abs(a.left - b.left) < 1 && Math.abs(a.right - b.right) < 1, `fundo das linhas: ${a.left}–${a.right} e ${b.left}–${b.right}`);
        app.workspace.setActiveLeaf(side, { focus: true });
        row(act).click();
        await at(act);
        await until("marcado", () => [...el.querySelectorAll(".is-active[data-id]")].map((r) => r.dataset.id).join() === act);
        // aberto por outro caminho, o que o contém se abre
        row(PROJECT).querySelector(".collapse-icon").click();
        await until("recolhido", () => !row(act));
        const deep = store.children(act)[0];
        await leaf.view.openItem(deep.id);
        await until("mostra onde está", () => row(deep.id)?.matches(".is-active"));

        const type = async (text) => {
          const input = await until("campo", () => el.querySelector(".wi-explorer-field"));
          assert(document.activeElement === input, "o campo não tem o foco");
          input.value = text;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        };
        const create = async (label, text) => {
          el.querySelector(`.nav-action-button[aria-label="${label}"]`).click();
          await type(text);
          const item = await until(text, () => store.index.all().find((i) => i.title === text));
          made.push(item.id);
          await at(item.id);
          await until("linha nova", () => row(item.id)?.matches(".is-active") && !el.querySelector(".wi-explorer-field"));
          return item;
        };
        const project = await create("Novo projeto", "Smoke projeto do explorador");
        const task = await create("Nova tarefa", "Smoke tarefa do explorador");
        assert(project.type === "project" && task.type === "task" && task.parent_id === null, "criou no lugar errado");
        app.workspace.setActiveLeaf(side, { focus: true });
        row(task.id).focus();
        row(task.id).dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
        await type("Smoke outro nome");
        await until("renomeada", () => store.get(task.id).title === "Smoke outro nome" && row(task.id)?.textContent === "Smoke outro nome");

        const native = app.vault.getConfig("nativeMenus");
        app.vault.setConfig("nativeMenus", false);
        try {
          row(project.id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
          const items = await until("menu", () => document.querySelector(".menu .menu-item") && [...document.querySelectorAll(".menu .menu-item")]);
          assert(items.slice(0, 3).map((m) => m.textContent).join() === "Nova atividade,Nova tarefa,Nova reunião", items.map((m) => m.textContent).join());
          items[2].click();
        } finally {
          app.vault.setConfig("nativeMenus", native);
        }
        await type("Smoke reunião do explorador");
        const meeting = await until("reunião", () => store.children(project.id)[0]);
        assert(meeting.type === "meeting" && meeting.start.endsWith("T09:00"), JSON.stringify(meeting));
        await at(meeting.id);

        const drag = (id, to) => {
          const dataTransfer = new DataTransfer();
          const from = row(id);
          for (const [kind, target] of [["dragstart", from], ["dragover", to], ["drop", to], ["dragend", from]]) target.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer }));
        };
        drag(project.id, row(PROJECT));
        assert(store.get(project.id).parent_id === null, "projeto dentro de projeto");
        drag(task.id, row(project.id));
        await until("movida", () => store.get(task.id).parent_id === project.id && row(task.id)?.closest(".tree-item-children"));
        drag(task.id, el.querySelector(".nav-files-container"));
        await until("solta de novo", () => store.get(task.id).parent_id === null && !row(task.id)?.closest(".tree-item-children"));
        // vários de uma vez, parando em cima de um recolhido para abri-lo
        const [one, two] = ["Smoke um", "Smoke dois"].map((title) => store.create({ type: "task", title }).id);
        made.push(one, two);
        const click = (id, init) => row(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
        await until("linhas novas", () => row(one) && row(two));
        const page0 = leaf.view.page.item;
        click(one, { altKey: true });
        click(two, { shiftKey: true });
        const picked = [...el.querySelectorAll(".is-selected")].map((r) => r.dataset.id);
        assert(picked.includes(one) && picked.includes(two) && leaf.view.page.item === page0, `seleção: ${picked}`);
        if (row(project.id).getAttribute("aria-expanded") === "true") row(project.id).querySelector(".collapse-icon").click();
        await until("projeto recolhido", () => !row(meeting.id));
        const dataTransfer = new DataTransfer();
        const send = (kind, target) => target.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer, clientX: 50, clientY: 300 }));
        const source = row(one);
        send("dragstart", source);
        send("dragover", row(project.id));
        assert(document.querySelector(".drag-ghost")?.textContent.includes(`Mover para "${project.title}"`), `etiqueta: ${document.querySelector(".drag-ghost")?.textContent}`);
        await until("abriu ao parar em cima", () => row(meeting.id));
        assert(source.isConnected, "o arraste perdeu a linha de origem");
        send("dragover", row(project.id));
        send("drop", row(project.id));
        send("dragend", source);
        await until("os dois dentro", () => picked.every((id) => store.get(id).parent_id === project.id && row(id)?.closest(".tree-item-children")));
        assert(!el.querySelector(".is-selected, .is-being-dragged, .is-being-dragged-over") && !document.querySelector(".drag-ghost"), "sobrou marca do arraste");
        store.undo();
        await until("desfeito de uma vez", () => picked.every((id) => store.get(id).parent_id === null));
        store.update(task.id, { status: "done" });
        await until("apagada", () => row(task.id)?.matches(".wi-explorer-finished"));
        el.querySelector('[aria-label="Ocultar feitos e cancelados"]').click();
        await until("escondida", () => !row(task.id) && row(project.id));
      } finally {
        side?.detach();
        app.saveLocalStorage(KEY, kept);
        for (const id of made) if (store.get(id)) store.remove(id);
        if (had.length) app.commands.executeCommandById("work-items:open-explorer");
        if (left.closed) app.workspace.leftSplit.collapse();
        app.workspace.setActiveLeaf(leaf, { focus: true });
        await leaf.view.openItem?.(null);
      }
    });
    await check("hub: item sem nada dentro abre só como nota; o botão mostra as visualizações, o × as esconde, e a escolha fica no item", async () => {
      await openHub();
      const KEY = "work-items-page-views";
      const kept = app.loadLocalStorage(KEY);
      app.saveLocalStorage(KEY, null);
      const page = leaf.view.contentEl.querySelector(".wi-hub-page");
      const task = store.create({ type: "task", title: "Smoke vazia" });
      const at = async (id) => {
        await leaf.view.openItem(id);
        await until(`página de ${id}`, () => leaf.view.page.item === id && page.querySelector(".wi-item-title")?.value === store.get(id).title);
      };
      const tabs = () => page.querySelector(".wi-hub-tabs:not(.wi-note-head)");
      const active = () => tabs().querySelector(".is-active")?.dataset.name;
      const more = () => page.querySelector(".wi-note-more [role=button]");
      const note = () => !tabs().isShown() && !page.querySelector(".wi-panel-screen").isShown() && more()?.isShown();
      const close = () => tabs().querySelector(".wi-hub-tabs-close");
      try {
        await at(PROJECT);
        await until("projeto com as abas", () => tabs().isShown() && !more()?.isShown());
        [...tabs().querySelectorAll("button")].find((b) => b.textContent === "Cronograma").click();
        const last = plugin.hub.panel;
        assert(last === "Cronograma", `última aba: ${last}`);
        await at(task.id);
        assert(note() && more().textContent === "Mostrar visualizações", "o item vazio não abriu só como nota");
        const left = (sel) => page.querySelector(sel).getBoundingClientRect().left;
        assert(Math.abs(left(".wi-note-more .text-button-icon") - left(".wi-desc-editor")) <= 4, `botão a ${left(".wi-note-more .text-button-icon") - left(".wi-desc-editor")}px do texto`);
        more().click();
        await until("a última visualização usada", () => tabs().isShown() && !more().isShown() && active() === last && page.querySelector(".wi-panel-screen").isShown() && leaf.view.page.screen.viewName === last);
        const x = close().getBoundingClientRect();
        assert(tabs().getBoundingClientRect().right - x.right < 20, "o × não está no canto direito");
        await at(PROJECT);
        await until("o projeto com as abas", () => active() === last);
        await at(task.id);
        assert(!note(), "esqueceu que estavam à mostra");
        close().click();
        assert(note(), "o × não escondeu");
        const child = store.create({ type: "task", title: "Smoke de dentro da vazia", parent_id: task.id });
        await until("com algo dentro, aparecem sozinhas", () => tabs().isShown());
        store.remove(child.id);
        await sleep(300);
        assert(tabs().isShown(), "excluir o último item tirou as visualizações da frente");
        await at(PROJECT);
        const own = () => [...page.querySelectorAll('[data-property-key="notices"] .wi-insight')].map((n) => n.textContent).join();
        const before = own();
        close().click();
        assert(note() && more().textContent === `Mostrar ${store.index.subtree(PROJECT).length} itens`, `botão do projeto: ${more().textContent}`);
        assert(own() && own() === before, "os avisos do projeto mudaram com as visualizações escondidas");
        await at(task.id);
        assert(note(), "o item voltou a ficar vazio, mas não abriu só como nota");
        await at(PROJECT);
        assert(note(), "esqueceu que o projeto estava só como nota");
        more().click();
        await until("de volta", () => tabs().isShown() && active() === last);
        assert(own() === before, "os avisos do projeto mudaram ao mostrar as visualizações");
      } finally {
        app.saveLocalStorage(KEY, kept);
        await leaf.view.openItem?.(null);
        store.remove(task.id);
      }
    });
    await check("hub: os avisos são uma propriedade, que some sem eles e fica no resumo com elas recolhidas", async () => {
      await openHub();
      const page = leaf.view.contentEl.querySelector(".wi-hub-page");
      const [y, m, d] = [new Date().getFullYear(), new Date().getMonth(), new Date().getDate()];
      const day = (n) => moment(new Date(y, m, d + n)).format("YYYY-MM-DD");
      const pre = store.create({ type: "task", title: "Smoke antes", start: day(-9), end: day(-2) });
      const late = store.create({ type: "task", title: "Smoke atrasada", start: day(-5), end: day(-3), status: "doing" });
      store.addDependency(late.id, pre.id);
      const notices = () => page.querySelector('[data-property-key="notices"]');
      const says = () => [...(notices()?.querySelectorAll(".wi-insight") ?? [])].map((n) => n.textContent).join(" ");
      const fold = () => page.querySelector(".metadata-properties-heading");
      const closed = () => fold().getAttribute("aria-expanded") === "false";
      let wasClosed = false;
      try {
        await leaf.view.openItem(late.id);
        await until("avisos nas propriedades", () => page.querySelector(".wi-item-title")?.value === late.title && notices());
        wasClosed = closed();
        if (wasClosed) fold().click();
        assert(says() === "O prazo venceu há 3 dias. Começa antes de Smoke antes terminar.", says());
        const chip = () => page.querySelector(".wi-props select.wi-status-chip.wi-chip-doing");
        assert(chip() && chip().offsetWidth < 110 && getComputedStyle(chip()).backgroundColor !== "rgba(0, 0, 0, 0)", `o status não é um chip: ${chip()?.offsetWidth}px`);
        fold().click();
        assert(page.querySelector(".wi-props-brief .wi-status-chip.wi-chip-doing")?.textContent === "Fazendo", "recolhidas, sem o chip do status");
        assert(page.querySelector(".wi-props-brief .wi-insight")?.isShown() && !notices().isShown(), "recolhidas, o aviso sumiu");
        fold().click();
        store.update(late.id, { end: day(3) });
        await until("os avisos acompanham a data", () => says() === "Começa antes de Smoke antes terminar.");
        store.removeDependency(late.id, pre.id);
        await until("sem avisos, sem a propriedade", () => !notices());
      } finally {
        if (wasClosed && !closed()) fold().click();
        await leaf.view.openItem?.(null);
        store.remove(late.id);
        store.remove(pre.id);
      }
    });
    await check("hub: as visualizações ficam na margem das notas e se recolhem pelo título, na coluna do texto, como as propriedades e as notas", async () => {
      await openHub();
      const page = leaf.view.contentEl.querySelector(".wi-hub-page");
      const title = () => page.querySelector(".wi-views-head .metadata-properties-heading");
      const notes = () => page.querySelector(".wi-note-head .metadata-properties-heading");
      const tabs = () => page.querySelector(".wi-hub-tabs:not(.wi-note-head)");
      const press = (el, key) => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      const at = (id) => until(`página de ${id}`, () => leaf.view.page.item === id && page.querySelector(".wi-item-title")?.value === store.get(id).title && title().isShown());
      const keys = ["work-items-panel-closed-notes", "work-items-panel-closed-views", "work-items-page-views"];
      const kept = keys.map((k) => app.loadLocalStorage(k));
      try {
        await leaf.view.openItem(PROJECT);
        await at(PROJECT);
        if (title().getAttribute("aria-expanded") === "false") title().click();
        if (notes().getAttribute("aria-expanded") === "false") notes().click();
        await until("abertas", () => tabs().isShown());
        page.style.setProperty("--file-margins", "50px");
        const inset = (el) => el.getBoundingClientRect().left - page.getBoundingClientRect().left;
        assert(inset(tabs()) === 50 && page.getBoundingClientRect().right - tabs().getBoundingClientRect().right >= 50, `abas a ${inset(tabs())}px da borda, com a margem em 50`);
        const [props, note, views] = [page.querySelector(".wi-note-props > .metadata-properties-heading"), notes(), title()].map((x) => x.getBoundingClientRect());
        const size = (x) => getComputedStyle(x.querySelector(".metadata-properties-title")).fontSize;
        assert(Math.abs(props.left - note.left) < 1 && Math.abs(props.left - views.left) < 1 && size(notes()) === size(title()), `títulos em ${props.left}, ${note.left} e ${views.left}`);
        title().click();
        const closed = () => !tabs().isShown() && !page.querySelector(".wi-panel-screen").isShown();
        assert(closed() && title().querySelector(".wi-props-brief").isShown() && title().textContent.endsWith(`${store.index.subtree(PROJECT).length} itens`), `não recolheu: ${title().textContent}`);
        press(notes(), "Enter");
        assert(!page.querySelector(".wi-desc").isShown() && !page.querySelector(".wi-note-actions").isShown(), "as notas não recolheram com os botões");
        await leaf.view.openItem(act);
        await at(act);
        assert(closed() && !page.querySelector(".wi-desc").isShown(), "o outro item não abriu recolhido");
        press(title(), " ");
        notes().click();
        assert(tabs().isShown() && page.querySelector(".wi-desc").isShown() && page.querySelector(".wi-note-actions").isShown(), "não abriu de volta");
        // recolhidas e escondidas são coisas diferentes: mostrar sempre abre
        title().click();
        title().click();
        tabs().querySelector(".wi-hub-tabs-close").click();
        assert(!title().isShown(), "o título ficou sem as visualizações");
        leaf.view.page.fold.closed = true;
        page.querySelector(".wi-note-more [role=button]").click();
        await until("abertas pelo botão", () => tabs().isShown());
      } finally {
        page.style.removeProperty("--file-margins");
        leaf.view.page.fold.closed = false;
        keys.forEach((k, i) => app.saveLocalStorage(k, kept[i]));
        await leaf.view.openItem?.(null);
      }
    });
    await check("hub: no Quadro, coluna vazia fica recolhida e abre ao receber um item; sem nenhum item, só A fazer fica aberta", async () => {
      await openHub();
      const page = leaf.view.contentEl.querySelector(".wi-hub-page");
      const kept = app.loadLocalStorage("work-items-page-views");
      const root = store.create({ type: "task", title: "Smoke quadro vazio", parent_id: act });
      const other = store.create({ type: "task", title: "Smoke outro vazio", parent_id: act });
      const board = () => page.querySelector(".wi-panel-screen .wi-board");
      const col = (key) => board().querySelector(`:scope > .wi-board-col[data-column="${key}"]`);
      const open = () => [...(board()?.querySelectorAll(":scope > .wi-board-col:not(.wi-board-folded)") ?? [])].map((c) => c.dataset.column).join();
      const visit = async (item) => {
        await leaf.view.openItem(item.id);
        await until(`página de ${item.title}`, () => leaf.view.page.item === item.id && page.querySelector(".wi-item-title")?.value === item.title);
        leaf.view.page.showViews(true);
        leaf.view.page.openTab("Quadro");
        await until("quadro", () => board()?.isShown());
      };
      const drag = (id, to) => {
        const card = board().querySelector(`.wi-card[data-id="${id}"]`);
        const dataTransfer = new DataTransfer();
        for (const [type, el] of [["dragstart", card], ["dragover", to], ["drop", to], ["dragend", card]]) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
      };
      const saved = () => JSON.stringify(plugin.hub?.panelConfig ?? null) + JSON.stringify(leaf.view.page.screen.tab.controller.query.views.map((v) => v.get("folded")));
      try {
        await visit(root);
        await until("só A fazer aberta", () => open() === "A fazer");
        const config = saved();
        // abrir uma vazia vale só ali
        col("Feito").querySelector(".wi-board-unfold").click();
        await until("vazia aberta à mão", () => open() === "A fazer,Feito");
        await visit(other);
        await until("outro item, só A fazer", () => open() === "A fazer");
        // deixa uma aberta aqui: é o que mostra que o quadro já é o do próximo item
        col("Pausado").querySelector(".wi-board-unfold").click();
        await until("aberta no outro", () => open() === "A fazer,Pausado");
        await visit(root);
        await until("de volta, só A fazer", () => open() === "A fazer");

        page.querySelector(".wi-panel-screen .bases-toolbar-new-item-menu .text-icon-button").click();
        const input = await until("linha nova", () => board().querySelector(".wi-draft-title"));
        input.value = "Smoke primeiro";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        const first = await until("item novo", () => store.children(root.id)[0]);
        document.activeElement?.blur();
        await until("cartão", () => !board().querySelector(".wi-draft") && col("A fazer").querySelector(`[data-id="${first.id}"]`));
        drag(first.id, col("Fazendo"));
        await until("abriu a que recebeu e recolheu a que ficou vazia", () => store.get(first.id).status === "doing" && open() === "Fazendo");

        // o New abre a primeira, com o campo já em foco
        page.querySelector(".wi-panel-screen .bases-toolbar-new-item-menu .text-icon-button").click();
        await until("New abriu A fazer", () => open() === "A fazer,Fazendo" && col("A fazer").querySelector(".wi-draft-title") === document.activeElement);
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        assert(saved() === config, "recolher as vazias entrou na configuração");
      } finally {
        for (const { id } of [...store.children(root.id), root, other]) store.remove(id);
        app.saveLocalStorage("work-items-page-views", kept);
        await leaf.view.openItem?.(null);
      }
    });
    await check("hub antigo continua abrindo", async () => {
      await leaf.setViewState({ type: "work-items-hub", active: true });
      await until("hub antigo", () => leaf.view.getDisplayText() === "Hub antigo" && leaf.view.contentEl.querySelector(".wi-hub-filters"));
    });
    await check("painel: o caminho leva ao pai ali mesmo e o sumário volta ao filho; o projeto leva à tela inicial", async () => {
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
      const project = store.index.projectOf(act);
      [...top.querySelectorAll(".wi-panel-path a")].at(-1).click();
      await until("projeto no painel", () => top.querySelector(".wi-item-title")?.value === project.title);
      assert([...top.querySelectorAll(".wi-panel-path a")].map((a) => a.textContent).join() === "Projetos" && top.querySelector(".wi-panel-head .wi-menu-btn"), "caminho do projeto ou menu");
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
    await check("painel, tela inicial: projetos e itens sem projeto; criar um projeto o abre; o caminho volta", async () => {
      await leaf.setViewState({ type: "work-items-item", active: true, state: { item: null } });
      const panel = app.workspace.getLeavesOfType("work-items-item")[0];
      const kept = panel === leaf ? null : panel.getViewState();
      if (kept) await panel.setViewState({ type: "work-items-item", state: { item: null } });
      const top = panel.view.containerEl;
      const made = [];
      const group = (type) => top.querySelector(`.wi-home-group[data-group="${type}"]`);
      const ids = (type) => [...group(type).querySelectorAll(":scope > .tree-item > [data-id]")].map((r) => r.dataset.id).join();
      const write = (text) => {
        const input = top.querySelector(".wi-home-draft");
        input.value = text;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return input;
      };
      const press = (input, key) => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      const added = (title) => {
        const item = store.index.all().find((i) => i.title === title);
        if (item) made.push(item.id);
        return item;
      };
      try {
        await until("tela inicial", () => group("project"));
        assert(!top.querySelector(".wi-crumbs"), "a tela inicial tem caminho");
        const open = (project) => store.index.roots().filter((i) => (i.type === "project") === project && store.index.isOpen(i.status)).map((i) => i.id).join();
        assert(ids("project") === open(true) && ids("task") === open(false), "a lista não bate com os itens");
        const total = store.index.roots().length;
        for (const b of top.querySelectorAll(".wi-home-closed")) b.click();
        assert(top.querySelectorAll(".wi-home-group [data-id]").length === total, "faltam os pausados, feitos e cancelados");
        for (const b of top.querySelectorAll(".wi-home-closed")) b.click();

        const loose = store.create({ type: "task", title: "Smoke solta com algo dentro" });
        made.push(loose.id);
        store.create({ type: "task", title: "Smoke de dentro", parent_id: loose.id });
        await until("item solto com algo dentro", () => ids("task").includes(loose.id));
        for (const type of ["project", "task"]) {
          const roots = store.index.roots().filter((i) => (i.type === "project") === (type === "project") && store.index.isOpen(i.status));
          const every = roots.reduce((n, i) => n + 1 + store.index.subtree(i.id).length, 0);
          const rows = () => group(type).querySelectorAll("[data-id]").length;
          const all = () => group(type).querySelector(".wi-summary-all");
          if (all().getAttribute("aria-label") === "Recolher tudo") all().click();
          assert(rows() === roots.length, `${type}: recolhido com ${rows()} linhas`);
          all().click();
          assert(rows() === every && all().getAttribute("aria-label") === "Recolher tudo", `${type}: ${rows()} de ${every} linhas`);
          all().click();
          assert(rows() === roots.length, `${type}: não recolheu`);
        }

        group("task").querySelector(".wi-add-child-btn").click();
        press(write("Smoke tarefa solta"), "Enter");
        const task = added("Smoke tarefa solta");
        assert(task && task.type === "task" && task.parent_id === null, "não criou a tarefa solta");
        await until("tarefa na lista", () => ids("task").includes(task.id));
        assert(top.querySelector(".wi-home-draft")?.value === "", "o campo não ficou para outra tarefa");
        press(write("Smoke descartada"), "Escape");
        assert(!added("Smoke descartada") && !top.querySelector(".wi-home-draft"), "Esc gravou ou não fechou");

        group("project").querySelector(".wi-add-child-btn").click();
        press(write("Smoke projeto novo"), "Enter");
        const project = added("Smoke projeto novo");
        assert(project?.type === "project" && !project.note, "não criou o projeto");
        await until("projeto aberto", () => !panel.working && top.querySelector(".wi-item-title")?.value === project.title);
        const action = (text) => [...top.querySelectorAll(".wi-item-actions button")].find((b) => b.textContent === text);
        assert(!action("Atividade") && !action("Tarefa"), "os botões de criar continuam na página");
        assert(action("Criar nota") && action("Vincular nota…"), "faltam os botões de nota");
        // a nota abre numa aba própria do teste, e não por cima da que está em uso
        const { projectFolder } = plugin.settings;
        const tab = app.workspace.getLeaf("tab");
        app.workspace.getLeaf = () => tab;
        plugin.settings.projectFolder = DIR;
        try {
          action("Criar nota").click();
          await until("nota criada e aberta", () => tab.view.file?.path === `${DIR}/${project.title}.md`);
          // a aba da nota pode ter coberto o painel, que só se redesenha à vista
          await app.workspace.revealLeaf(panel);
          await until("botões da nota", () => action("Abrir nota") && action("Desvincular nota") && !action("Criar nota"));
        } finally {
          delete app.workspace.getLeaf;
          plugin.settings.projectFolder = projectFolder;
          tab.detach();
        }
        top.querySelector(".wi-panel-path a").click();
        await until("de volta", () => !panel.working && group("project") && ids("project").includes(project.id));
        top.querySelector(`[data-id="${task.id}"]`).click();
        await until("tarefa aberta", () => !panel.working && top.querySelector(".wi-item-title")?.value === task.title);
        store.remove(task.id);
        await until("aviso com o caminho", () => top.querySelector(".wi-empty") && top.querySelector(".wi-panel-path a"));
      } finally {
        for (const id of new Set(made)) if (store.get(id)) store.remove(id);
        if (kept) await panel.setViewState(kept);
      }
    });
    await check("painel, visualizações: as do hub, só com o que é do projeto; o cartão abre o item e o caminho volta à mesma aba; valem sem o Bases", async () => {
      const kept = plugin.hub;
      const panel = app.workspace.getLeavesOfType("work-items-item")[0] ?? leaf;
      const before = panel.getViewState();
      const bases = app.internalPlugins.getPluginById("bases");
      const other = store.create({ type: "project", title: "Smoke outro projeto" });
      const inside = store.create({ type: "task", title: "Smoke dentro do outro", parent_id: other.id });
      const go = async (item) => {
        await panel.setViewState({ type: "work-items-item", active: true, state: { item } });
        await app.workspace.revealLeaf(panel);
      };
      try {
        plugin.hub = null;
        for (const screen of plugin.hubScreens) screen.reload();
        await go(PROJECT);
        const el = panel.view.contentEl;
        const tab = (text) => [...el.querySelectorAll(".wi-hub-tab-name")].find((b) => b.textContent === text);
        const names = () => [...el.querySelectorAll(".wi-hub-tab-name")].map((b) => b.textContent).join();
        await until("abas", () => names() === "Tabela,Cronograma,Calendário,Quadro");
        await until("primeira aba", () => el.querySelector(".wi-hub-tab.is-active")?.textContent === "Tabela");
        assert(el.scrollTop === 0, "abriu com a página rolada");
        const bottom = (sel) => el.querySelector(sel).getBoundingClientRect().bottom;
        assert(bottom(".wi-item-actions") <= el.querySelector(".wi-hub-tabs").getBoundingClientRect().top, "as abas não estão embaixo dos botões");
        // recolher as propriedades e os itens dá lugar à visualização
        const heads = () => [...el.querySelectorAll(".metadata-properties-heading, .wi-summary-head")];
        for (const title of ["Propriedades", "Itens"]) {
          const head = () => heads().find((h) => h.querySelector(".metadata-properties-title, .tree-item-inner").textContent === title);
          if (head().getAttribute("aria-expanded") === "false") head().click();
          const [open, at] = [el.scrollHeight, head()];
          at.click();
          assert(el.scrollHeight < open && at.getAttribute("aria-expanded") === "false", `${title}: não recolheu`);
        }
        assert(el.querySelector(".wi-props-brief").isShown() && !el.querySelector(".wi-status-select").isShown(), "recolhidas, as propriedades não mostram o resumo");
        store.update(PROJECT, { category: "Smoke" });
        await until("redesenho recolhido", () => el.querySelector(".wi-category, .wi-props input[list]")?.value === "Smoke" && heads().every((h) => h.getAttribute("aria-expanded") === "false"));
        const c = () => panel.view.page.screen.tab.controller;
        const mine = (id) => id === PROJECT || store.index.isDescendant(id, PROJECT);
        for (const [name, sel] of [["Tabela", ".wi-bases-title"], ["Cronograma", ".wi-gantt-row"], ["Calendário", ".wi-cal-bar"], ["Quadro", ".wi-board [data-id]"]]) {
          tab(name).click();
          await until(`painel: ${name}`, () => c().viewName === name && el.querySelector(`.wi-panel-screen ${sel}`)?.isShown());
          const ids = [...c().results.values()].map((e) => e.wi.item.id);
          assert(ids.length && ids.every(mine), `${name}: item de fora do projeto`);
          assert(el.querySelector(".wi-item-title").value === store.get(PROJECT).title, `${name}: sumiu o título`);
        }
        // o que se muda no painel não chega ao hub, nem o contrário; os status valem nos dois
        const tasks = () => c().query.views.find((v) => v.name === "Tabela").get("types");
        const hubBefore = plugin.hub.config;
        c().query.views.find((v) => v.name === "Tabela").set("types", ["task"]);
        await until("tipos no painel", () => plugin.hub.panelConfig.includes("types:"));
        assert(plugin.hub.config === hubBefore && !hubBefore.includes("types:"), "o filtro do painel chegou ao hub");
        const inPanel = plugin.hub.panelConfig;
        plugin.saveHub({ config: hubBefore.replace("name: Tabela", "name: Tabela do hub") });
        for (const screen of plugin.hubScreens) screen.reload();
        assert(plugin.hub.panelConfig === inPanel && tasks().join() === "task" && names().startsWith("Tabela,"), "o hub mudou o painel");
        plugin.addStatus("Smoke nos dois", true);
        assert(["config", "panelConfig"].every((k) => plugin.hub[k].includes("Smoke nos dois")), "o status novo não chegou aos dois");
        plugin.removeStatus("Smoke nos dois");
        assert(!["config", "panelConfig"].some((k) => plugin.hub[k].includes("Smoke nos dois")), "o status excluído ficou num dos dois");
        assert(!el.querySelector(".wi-hub-project") && plugin.hub.project === null && plugin.hub.view === "", "mexeu no recorte ou na visualização do hub");
        const view = el.querySelector(".wi-panel-screen .bases-view").getBoundingClientRect();
        assert(view.height > el.clientHeight / 2, `a visualização ficou com ${view.height} px`);
        el.scrollTop = 9999;
        const down = el.scrollTop;
        assert(down > 0 && el.getBoundingClientRect().bottom - bottom(".wi-panel-screen") < 2, "a página não rola até o fim da visualização");
        store.update(PROJECT, { category: null });
        await sleep(200);
        assert(el.scrollTop === down, `uma mudança nos dados mexeu na rolagem: de ${down} para ${el.scrollTop}, de ${el.scrollHeight - el.clientHeight}`);
        const card = el.querySelector(".wi-board [data-id]");
        const id = card.dataset.id;
        card.click();
        await until("item aberto", () => !panel.working && el.querySelector(".wi-item-title")?.isShown() && el.querySelector(".wi-item-title").value === store.get(id).title);
        assert(el.scrollTop === 0, "o item não começou pelo título");
        el.querySelectorAll(".wi-panel-path a")[1].click();
        await until("de volta ao quadro", () => !panel.working && el.querySelector(".wi-board [data-id]")?.isShown());
        assert(el.scrollTop === down, `voltou em ${el.scrollTop}, e não em ${down}`);

        await go(other.id);
        await until("outro projeto", () => c().results.size === 1 && el.querySelector(`.wi-board [data-id="${inside.id}"]`) && !el.querySelector(`.wi-board [data-id="${id}"]`));
        assert(!el.querySelector(`.wi-board [data-id="${inside.id}"] .wi-card-path`), "o cartão repete o nome do projeto");
        const hadBases = bases.enabled;
        try {
          await bases.disable(true);
          await until("quadro sem o Bases", () => panel.view.page.screen.offline && el.querySelector(`.wi-board [data-id="${inside.id}"]`));
          assert(!el.querySelector(".wi-hub-project") && names().startsWith("Tabela,"), "sem o Bases, sobrou o botão Projeto ou sumiram as abas");
          tab("Calendário").click();
          await until("calendário sem o Bases", () => el.querySelector(".wi-panel-screen .wi-cal")?.isShown() && plugin.hub.panel === "Calendário");
        } finally {
          if (hadBases) await bases.enable(true);
        }
        await until("Bases de volta", () => c()?.viewName === "Calendário");
        // tarefa sem nada dentro: a primeira subtarefa nasce pela tabela dela; na atividade, só o que está dentro
        const shows = () => [...c().results.values()].map((e) => e.wi.item.id).sort().join();
        tab("Tabela").click();
        await go(inside.id);
        await until("tarefa vazia", () => c().viewName === "Tabela" && shows() === "" && el.querySelector(".wi-hub-tabs").isShown());
        await c().newItemMenu.open();
        const field = await until("linha nova", () => el.querySelector(".wi-panel-screen .wi-new-input"));
        field.focus();
        field.value = "Smoke primeira sub";
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        const sub = await until("subtarefa", () => store.children(inside.id)[0]);
        assert(sub.title === "Smoke primeira sub" && sub.type === "task", `criou ${sub.type}: ${sub.title}`);
        await until("subtarefa na tabela", () => shows() === sub.id && el.querySelector(`.wi-panel-screen .bases-tbody [data-id="${sub.id}"]`));
        assert(!el.querySelector(`.wi-panel-screen .bases-tbody [data-id="${inside.id}"]`) && !el.querySelector(`.wi-panel-screen .bases-tbody [data-id="${other.id}"]`), "a tabela mostra os itens de cima");
        field.blur();
        await go(act);
        // a Tabela do painel ficou só com tarefas, lá em cima
        const inAct = store.index.subtree(act).filter((i) => i.type === "task").map((i) => i.id).sort().join();
        await until("atividade", () => inAct && shows() === inAct).catch(() => assert(false, `atividade: ${shows()} em vez de ${inAct}; ${panel.view.page?.block.itemId}`));

        await go(null);
        await until("tela inicial", () => el.querySelector(".wi-home-group") && !el.querySelector(".wi-panel-screen").isShown() && panel.view.containerEl.dataset.type === "work-items-item");
      } finally {
        plugin.hub = kept;
        for (const screen of plugin.hubScreens) screen.reload();
        store.remove(other.id);
        setFolds({});
        if (panel !== leaf) await panel.setViewState(before);
      }
    });
    await check("painel, largura: a dele volta ao abrir, e as outras abas da barra ficam com a delas", async () => {
      const kept = app.loadLocalStorage(WIDTH);
      const { workspace } = app;
      const dock = workspace.rightSplit;
      const was = { size: dock.size, collapsed: dock.collapsed };
      const found = workspace.getLeavesOfType("work-items-item").find((l) => l.getRoot() === dock);
      // outra aba na mesma barra
      const mine = workspace.getRightLeaf(false);
      await mine.setViewState({ type: "outline" });
      const opened = [];
      const width = plugin.panelWidth;
      // só o painel da barra conta neste teste
      const list = workspace.getLeavesOfType;
      try {
        workspace.getLeavesOfType = (type) => list.call(workspace, type).filter((l) => type !== "work-items-item" || l.getRoot() === dock);
        await workspace.revealLeaf(mine);
        await until("sem o painel", () => !width.shown);
        app.saveLocalStorage(WIDTH, null);
        dock.setSize(320);
        const openPanel = async () => {
          app.commands.executeCommandById("work-items:open-panel");
          await until("painel à vista", () => width.shown);
        };
        await openPanel();
        if (!found) opened.push(workspace.getLeavesOfType("work-items-item")[0]);
        assert(dock.size === 320, "mudou de tamanho antes de alguém escolher um");
        dock.setSize(640); // o que arrastar a borda faz
        workspace.trigger("resize");
        await workspace.revealLeaf(mine);
        await until("a largura das outras", () => dock.size === 320);
        await openPanel();
        assert(dock.size === 640 && dock.containerEl.style.width === "640px", `abriu com ${dock.size}`);
        await workspace.revealLeaf(mine);
        await until("de novo a das outras", () => dock.size === 320);
        dock.collapse();
        await sleep(400);
        await openPanel();
        await sleep(400);
        assert(dock.size === 640 && Math.abs(dock.containerEl.offsetWidth - 640) <= 1, `da barra recolhida, abriu com ${dock.containerEl.offsetWidth}`);
      } finally {
        delete workspace.getLeavesOfType;
        for (const l of opened) l.detach();
        mine.detach();
        if (found) await workspace.revealLeaf(found);
        await sleep(200);
        app.saveLocalStorage(WIDTH, kept);
        setSide(was.size);
        if (was.collapsed) dock.collapse();
      }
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
    for (const back of undo) back();
    plugin.settings.itemPages = real.itemPages;
    app.saveLocalStorage(FOLDS, folds);
    setSide(side.size);
    app.saveLocalStorage(WIDTH, side.saved);
    setFolds(folded);
    PAGE.forEach((key, i) => app.saveLocalStorage(key, pageFolds[i]));
    for (const screen of plugin.hubScreens) screen.mount();
    await useData(real.folder);
    for (const { l, state } of panels) if (l.view.getViewType() === "work-items-item") await l.setViewState(state);
    delete plugin.saveData;
    Element.prototype.setPointerCapture = real.capture;
  }
  return results;
}

const results = await runInApp(inApp, [DIR, VIEWS, PROJECT, process.argv[2] ?? ""], 90);
rmSync(`Vault/${DIR}`, { recursive: true, force: true });
for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.info ? ` — ${r.info}` : ""}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
