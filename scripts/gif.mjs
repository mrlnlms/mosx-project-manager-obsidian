// Grava os GIFs do README (docs/*.gif) no Obsidian real: o app precisa estar aberto com o vault Vault/, e o ffmpeg instalado.
// Um por caso de uso; os roteiros estão em `scenes`, dentro de inApp.
// Usa dados próprios em Vault/_gif/, pasta criada aqui e apagada no fim; os itens e as configurações do usuário voltam como estavam.
// Uso: npm run build && npm run gif. Com nomes (npm run gif -- painel semana), só esses. Não mexer no Obsidian durante a gravação.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { demoItems } from "./demo.mjs";
import { runInApp } from "./obsidian.mjs";

const DIR = "_gif";
/** Nome do arquivo e o que cada um precisa: `zoom` da janela e as barras à vista. */
const SCENES = {
  demo: { zoom: 1.35, left: true },
  explorador: { zoom: 1.5, left: true },
  painel: { zoom: 1.25, left: true },
  prazo: { zoom: 1.5, left: false },
  semana: { zoom: 1.5, left: false },
};
const names = process.argv.slice(2);
const unknown = names.filter((n) => !SCENES[n]);
if (unknown.length) {
  console.error(`Não existe: ${unknown.join(", ")}. Há: ${Object.keys(SCENES).join(", ")}.`);
  process.exit(1);
}
const WIDTH = 1280;
const FPS = 12;

// ---------- dados ----------
// Os projetos com nota vêm das notas do vault, como sempre; dos outros, só os que cabem na tela.
const { items, notes } = demoItems(new Date());
const byId = new Map(items.map((i) => [i.id, i]));
const rootOf = (i) => (i.parent_id ? rootOf(byId.get(i.parent_id)) : i);
const KEEP = ["Reforma do apartamento", "Viagem para o Chile", "Pagar o condomínio"];
const kept = items.filter((i) => !(i.type === "project" && notes.has(i.id)) && (notes.has(rootOf(i).id) || KEEP.includes(rootOf(i).title)));
const LOOSE = ["Escrever o texto da loja", "Gravar o vídeo", "Convidar quem vai testar"];
const row = (id, title, more = {}) => ({ id, type: "task", parent_id: null, title, status: "todo", start: null, end: null, note: null, event_id: null, created: `2030-01-01T10:0${id.at(-1)}:00`, updated: "2030-01-01T10:00:00", deleted: false, ...more });
const loose = LOOSE.map((title, i) => row(`tsk-gif-${i}`, title));
const day = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Um projeto que cabe no prazo, com pouca folga. */
const launch = [
  row("prj-gif-0", "Lançamento do app", { type: "project", status: "doing", start: day(-4), end: day(30), color: "purple" }),
  row("tsk-gif-0", LOOSE[0], { parent_id: "prj-gif-0", status: "doing", start: day(-4), end: day(5) }),
  row("tsk-gif-1", LOOSE[1], { parent_id: "prj-gif-0", start: day(6), end: day(14), depends_on: ["tsk-gif-0"] }),
  row("tsk-gif-2", LOOSE[2], { parent_id: "prj-gif-0", start: day(15), end: day(26), depends_on: ["tsk-gif-1"] }),
];

// ---------- roda dentro do Obsidian ----------
async function inApp(DIR, frames, looseIds, scene, { zoom: ZOOM, left: showLeft }) {
  const { app } = window;
  const plugin = app.plugins.plugins["work-items"];
  const { workspace } = app;
  const fs = window.require("fs");
  const electron = window.require("electron");
  const page = electron.remote.getCurrentWebContents();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, fn, ms = 5000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) {
      const v = await fn();
      if (v) return v;
    }
    throw new Error(`não aconteceu: ${what}`);
  };
  const useData = async (folder) => {
    await plugin.store.flush();
    plugin.dataFolder = folder;
    plugin.openStore();
    await plugin.ready;
    plugin.emitChange();
  };

  // ---------- o que muda no app, para voltar no fim ----------
  const EXPLORER = "work-items-explorer";
  const FOLDS = ["row", "notes", "views"].map((part) => `work-items-panel-closed-${part}`);
  const PANEL = "work-items-item";
  const KEYS = ["work-items-panel-width", EXPLORER, "work-items-page-views", "bases-group-fold-work-items/hub.base", ...FOLDS];
  const { leftSplit, rightSplit } = workspace;
  const was = {
    folder: plugin.dataFolder,
    hub: plugin.hub,
    tables: plugin.tables,
    hubViews: plugin.settings.hubViews,
    itemPages: plugin.settings.itemPages,
    stored: KEYS.map((k) => app.loadLocalStorage(k)),
    left: leftSplit.collapsed,
    right: rightSplit.collapsed,
    leftSize: leftSplit.size,
    rightSize: rightSplit.size,
    nativeMenus: app.vault.config.nativeMenus,
    zoom: page.getZoomFactor(),
    active: workspace.activeLeaf,
    panels: workspace.getLeavesOfType(PANEL).map((l) => ({ l, state: l.getViewState() })),
    hadExplorer: workspace.getLeavesOfType(EXPLORER).length > 0,
  };
  let leaf = null;
  let recording = false;
  let loop = null;
  const shots = [];
  let error = null;

  // ---------- cursor, legenda e gravação ----------
  const cursor = document.body.createDiv();
  cursor.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 2v17l4.5-4 3 7 3-1.3-3-6.7H19z" fill="#fff" stroke="#000" stroke-width="1.3" stroke-linejoin="round"/></svg>';
  cursor.setCssStyles({ position: "fixed", left: "0", top: "0", zIndex: "99999", pointerEvents: "none", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.5))" });
  // as dicas cobririam o que está sendo mostrado, e as outras abas são do usuário
  const noTips = document.head.createEl("style", { text: ".tooltip, .mod-root .workspace-tab-header:not(.is-active) { display: none !important; }" });
  const caption = document.body.createDiv();
  caption.setCssStyles({ position: "fixed", bottom: "22px", left: "50%", transform: "translateX(-50%)", zIndex: "99998", pointerEvents: "none", padding: "8px 18px", borderRadius: "999px", background: "var(--interactive-accent)", color: "var(--text-on-accent)", fontSize: "16px", fontWeight: "600", boxShadow: "0 4px 16px rgba(0,0,0,.4)", opacity: "0", transition: "opacity .2s" });
  const say = (text) => {
    caption.setText(text);
    caption.style.opacity = "1";
  };
  let at = [420, 330];
  const place = (x, y) => {
    at = [x, y];
    cursor.style.transform = `translate(${x - 4}px, ${y - 2}px)`;
  };
  place(...at);
  const input = (type, extra = {}) => page.sendInputEvent({ type, x: Math.round(at[0] * ZOOM), y: Math.round(at[1] * ZOOM), ...extra });
  const center = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  /** Leva o cursor até lá, devagar no começo e no fim. `step`: o que acontece em cada ponto. */
  const glide = async (x, y, ms = 600, step = () => input("mouseMove")) => {
    const [x0, y0] = at;
    for (const t0 = performance.now(); ; await sleep(25)) {
      const t = Math.min(1, (performance.now() - t0) / ms);
      const k = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      place(x0 + (x - x0) * k, y0 + (y - y0) * k);
      step();
      if (t === 1) return;
    }
  };
  const ripple = () => cursor.animate([{ scale: "1" }, { scale: "0.75" }, { scale: "1" }], 220);
  const click = async (el, modifiers = []) => {
    await glide(...center(el));
    await sleep(120);
    ripple();
    input("mouseDown", { button: "left", clickCount: 1, modifiers });
    await sleep(70);
    input("mouseUp", { button: "left", clickCount: 1, modifiers });
    await sleep(250);
  };
  /** Arraste por ponteiro, com o mouse de verdade do navegador. */
  const pull = async ([x0, y0], [x1, y1], ms = 900) => {
    await glide(x0, y0);
    await sleep(150);
    input("mouseDown", { button: "left", clickCount: 1 });
    await sleep(120);
    await glide(x1, y1, ms, () => input("mouseMove", { button: "left", modifiers: ["leftButtonDown"] }));
    await sleep(250);
    input("mouseUp", { button: "left", clickCount: 1 });
    await sleep(450);
  };
  /** Arraste nativo (HTML5): com o mouse de verdade ele passaria ao sistema, fora da janela. */
  const carry = async (from, target, ms = 1100) => {
    await glide(...center(from));
    await sleep(200);
    const dataTransfer = new DataTransfer();
    const send = (kind, el) => el?.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer, clientX: at[0], clientY: at[1] }));
    send("dragstart", from);
    const over = () => send("dragover", document.elementFromPoint(...at));
    await glide(...center(target()), ms, over);
    for (let i = 0; i < 10; i++) {
      over();
      await sleep(50);
    }
    send("drop", document.elementFromPoint(...at));
    send("dragend", from);
    await sleep(500);
  };
  const type = async (el, text) => {
    for (const c of text) {
      el.value += c;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(45);
    }
    await sleep(250);
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  };
  const record = async () => {
    while (recording) {
      const time = performance.now();
      const file = `${String(shots.length).padStart(4, "0")}.jpg`;
      fs.writeFileSync(`${frames}/${file}`, (await page.capturePage()).toJPEG(95));
      shots.push({ file, time });
      await sleep(5);
    }
  };

  try {
    // ---------- preparo ----------
    plugin.saveData = async () => {};
    plugin.hub = null;
    plugin.tables = {};
    plugin.settings.hubViews = "tabs";
    plugin.settings.itemPages = "hub";
    for (const k of KEYS) app.saveLocalStorage(k, null);
    for (const k of FOLDS.slice(0, 2)) app.saveLocalStorage(k, true);
    await useData(DIR);
    app.vault.setConfig("nativeMenus", false);
    const { store } = plugin;
    for (const l of workspace.getLeavesOfType(EXPLORER)) l.detach();
    for (const l of workspace.getLeavesOfType(PANEL)) await l.setViewState({ type: PANEL, state: {} });
    rightSplit.collapse();
    page.setZoomFactor(ZOOM);
    leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: "work-items-hub-base", active: true });
    plugin.saveHub({ panel: "Cronograma" });
    app.commands.executeCommandById("work-items:open-explorer");
    const side = await until("explorador", () => workspace.getLeavesOfType(EXPLORER)[0]?.view.containerEl);
    const row = (id) => side.querySelector(`.tree-item-self[data-id="${id}"]`);
    const named = (title) => store.index.all().find((i) => i.title === title);
    await until("itens no explorador", () => row(named("Viagem para o Chile").id));
    if (!showLeft) leftSplit.collapse();
    workspace.setActiveLeaf(leaf, { focus: true });
    const body = leaf.view.containerEl;
    const inPage = (sel) => body.querySelector(`.wi-hub-page ${sel}`);
    const tab = (name) => until(`aba ${name}`, () => inPage(`.wi-hub-tab[data-name="${name}"] .wi-hub-tab-name`));
    const line = (id) => inPage(`.wi-gantt-row[data-id="${id}"]`);
    const field = () => until("campo", () => side.querySelector(".wi-explorer-field"));
    /** Abre a página, antes de gravar. */
    const openPage = async (title) => {
      await leaf.view.openItem(named(title).id);
      await until("cronograma", () => inPage(".wi-gantt-bar"));
    };
    /** Começa a gravar, com a tela já parada. */
    const roll = async () => {
      await sleep(1000);
      recording = true;
      loop = record();
      await sleep(1200);
    };

    const scenes = {
      /** Do zero ao plano. */
      async demo() {
        await openPage("Novo site institucional");
        await roll();
        say("Crie um projeto");
        await click(side.querySelector('[aria-label="Novo projeto"]'));
        await type(await field(), "Lançamento do app");
        const project = await until("projeto", () => store.index.all().find((i) => i.title === "Lançamento do app"));
        await until("página do projeto", () => leaf.view.page.item === project.id && row(project.id));
        await sleep(900);

        say("Arraste as tarefas para dentro dele");
        await click(row(looseIds[0]), ["alt"]);
        await click(row(looseIds[2]), ["shift"]);
        await carry(row(looseIds[0]), () => row(project.id));
        await until("tarefas no projeto", () => looseIds.every((id) => store.get(id).parent_id === project.id));
        await until("cronograma do projeto", () => body.querySelector(`.wi-hub-page .wi-gantt-row[data-id="${looseIds[0]}"]`));
        await sleep(900);

        say("Marque as datas no cronograma");
        const today = () => center(body.querySelector(".wi-hub-page .wi-gantt-today"))[0];
        const spans = [[10, 95], [105, 190], [200, 260]];
        for (const [i, id] of looseIds.entries()) {
          const y = center(line(id))[1];
          const [a, b] = spans[i];
          const x = today();
          await pull([x + a, y], [x + b, y], 700);
          await until("datas", () => store.get(id).start);
        }
        say("Diga o que depende do quê");
        for (const i of [0, 1]) {
          const bar = await until("barra", () => line(looseIds[i])?.querySelector(".wi-gantt-bar"));
          await glide(...center(bar), 400);
          const link = line(looseIds[i]).querySelector(".wi-gantt-link");
          const next = center(line(looseIds[i + 1]).querySelector(".wi-gantt-bar"));
          await pull(center(link), next, 600);
          await until("dependência", () => store.get(looseIds[i + 1]).depends_on.length);
        }
        await glide(at[0] + 40, at[1] + 90, 400);
        await sleep(700);

        say("Acompanhe no quadro");
        await click(await tab("Quadro"));
        const card = await until("cartão", () => body.querySelector(`.wi-hub-page .wi-card[data-id="${looseIds[0]}"]`));
        await sleep(500);
        await carry(card, () => body.querySelector('.wi-hub-page .wi-board-col[data-column="Fazendo"]'));
        await until("fazendo", () => store.get(looseIds[0]).status === "doing");
        await sleep(1000);

        say("E no calendário");
        await click(await tab("Calendário"));
        await sleep(500);
        await click(await until("seta do calendário", () => body.querySelector(".wi-hub-page .wi-cal-head")?.querySelector(".lucide-chevron-right")?.parentElement));
        await sleep(2600);
      },

      /** O explorador, como pastas e notas. */
      async explorador() {
        const trip = named("Viagem para o Chile");
        await openPage(trip.title);
        await roll();
        say("Crie dentro de um projeto");
        await glide(...center(row(trip.id)));
        await sleep(250);
        ripple();
        row(trip.id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at[0], clientY: at[1] }));
        const option = await until("menu", () => [...document.querySelectorAll(".menu .menu-item")].find((m) => m.textContent === "Nova atividade"));
        await sleep(700);
        await click(option);
        await type(await field(), "Passeio");
        const made = await until("atividade", () => named("Passeio"));
        await until("página da atividade", () => leaf.view.page.item === made.id && row(made.id));
        await sleep(800);

        say("Renomeie no próprio lugar, com F2");
        await glide(...center(row(made.id)));
        workspace.setActiveLeaf(workspace.getLeavesOfType(EXPLORER)[0], { focus: true });
        row(made.id).focus();
        await sleep(400);
        row(made.id).dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
        const input = await field();
        await sleep(500);
        input.value = "";
        await type(input, "Passeios e restaurantes");
        await until("renomeada", () => store.get(made.id).title === "Passeios e restaurantes");
        await sleep(900);

        say("Selecione vários e arraste: o que está fechado se abre");
        await click(row(trip.id).querySelector(".collapse-icon"));
        await until("recolhido", () => !row(made.id));
        await click(row(looseIds[0]), ["alt"]);
        await click(row(looseIds[2]), ["shift"]);
        const from = row(looseIds[0]);
        await glide(...center(from));
        await sleep(200);
        const dataTransfer = new DataTransfer();
        const send = (kind, el) => el?.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer, clientX: at[0], clientY: at[1] }));
        const over = () => send("dragover", document.elementFromPoint(...at));
        send("dragstart", from);
        await glide(...center(row(trip.id)), 900, over);
        await until("abriu ao parar em cima", () => {
          over();
          return row(made.id);
        });
        await sleep(300);
        await glide(...center(row(made.id)), 600, over);
        for (let i = 0; i < 14; i++) {
          over();
          await sleep(50);
        }
        send("drop", document.elementFromPoint(...at));
        send("dragend", from);
        await until("dentro da atividade", () => looseIds.every((id) => store.get(id).parent_id === made.id));
        await sleep(1400);

        say("Clique para abrir");
        await click(row(looseIds[1]));
        await sleep(1100);
        say("Esconda o que já foi feito");
        await click(row(trip.id).querySelector(".collapse-icon"));
        const research = named("Pesquisa de usabilidade do app de pagamentos");
        await click(row(research.id).querySelector(".collapse-icon"));
        const finished = await until("feito à vista", () => row(named("Recrutamento").id));
        await sleep(900);
        await click(side.querySelector('[aria-label="Ocultar feitos e cancelados"]'));
        await until("feito escondido", () => !finished.isConnected && !row(named("Recrutamento").id));
        await sleep(1900);
      },

      /** O painel da direita ao lado do explorador: um diz onde está, o outro, como está. */
      async painel() {
        const project = named("Pesquisa de usabilidade do app de pagamentos");
        await openPage(project.title);
        await roll();
        say("Abra o projeto no painel");
        await click(await until("botão do painel", () => body.querySelector('[aria-label="Mostrar o projeto no painel lateral"]')));
        const panel = await until("painel", () => workspace.getLeavesOfType(PANEL)[0]?.view.containerEl);
        const entry = (title) => until(`${title} no painel`, () => [...panel.querySelectorAll(".wi-summary-title")].find((t) => t.textContent === title && t.isShown()));
        const pick = async (title) => {
          const el = await entry(title);
          el.scrollIntoView({ block: "nearest" });
          await click(el);
          await until(`página de ${title}`, () => leaf.view.page.item === named(title).id);
        };
        await entry("Transcrever sessões");
        await sleep(600);
        say("À direita, andamento, prazos e atrasos");
        await glide(...center(await entry("Sessões de campo")));
        await sleep(1500);
        say("Clique num item: ele abre no meio, e o painel fica");
        await pick("Remarcar a sessão da P04");
        await sleep(1300);
        await pick("Análise e síntese");
        await sleep(1700);

        say("Veja todos os projetos e o que está atrasado");
        await click(await until("Projetos", () => [...panel.querySelectorAll(".wi-crumb")].find((c) => c.textContent === "Projetos")));
        const other = await entry("Design system 2.0");
        await sleep(1700);
        await click(other);
        await entry("Componentes");
        await sleep(1500);

        say("À esquerda, só os nomes, para ir direto ao que você quer");
        const trip = named("Viagem para o Chile");
        await click(row(trip.id).querySelector(".collapse-icon"));
        const act = await until("Roteiro", () => row(named("Roteiro").id));
        await click(act);
        await sleep(1900);
      },

      /** Prazo e planejado. */
      async prazo() {
        const [first, , last] = looseIds;
        const project = named("Lançamento do app");
        await openPage(project.title);
        await roll();
        const bar = (id) => line(id).querySelector(".wi-gantt-bar");
        const px = () => bar(project.id).getBoundingClientRect().width / 35;
        const notice = (text) => until(`aviso ${text}`, () => inPage("")?.textContent.includes(text) || body.querySelector(".wi-hub-page").textContent.includes(text));
        const push = async (id, days, handle) => {
          const el = handle ? line(id).querySelector(handle) : bar(id);
          const [x, y] = center(el);
          await pull([x, y], [x + days * px(), y], 1100);
        };
        say("O projeto cabe no prazo, com folga");
        await glide(...center(bar(project.id)));
        await sleep(1500);
        say("Uma tarefa atrasou: arraste e veja o que estoura");
        await push(last, 12);
        await notice("O planejado passa");
        await sleep(2000);
        say("Leve o prazo do projeto junto");
        await push(project.id, 12, ".wi-handle-end");
        await until("cabe de novo", () => !body.querySelector(".wi-hub-page").textContent.includes("O planejado passa"));
        await sleep(1500);
        say("Começar antes de a anterior terminar também aparece");
        await push(looseIds[1], -5);
        await until("conflito", () => inPage(".wi-dep-link.wi-conflict"));
        await sleep(1900);
        say("Mudou de ideia? Cmd+Z");
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }));
        await until("desfeito", () => !inPage(".wi-dep-link.wi-conflict"));
        await sleep(2200);
        if (store.get(first).status !== "doing") throw new Error("mudou o que não devia");
      },

      /** Reservar horário para as tarefas. */
      async semana() {
        const hub = (sel) => body.querySelector(`.wi-cal-main ${sel}`) ?? body.querySelector(sel);
        await leaf.setViewState({ type: "work-items-hub-base", active: true, state: { viewName: "Calendário" } });
        const mode = await until("modos", () => [...body.querySelectorAll(".wi-cal-head button")].find((b) => b.textContent === "Semana"));
        mode.click();
        const hours = await until("horas", () => hub(".wi-time-scroll"));
        if (!hub(".wi-cal-chip")) [...body.querySelectorAll(".wi-cal-undated")].find((b) => b.textContent.endsWith("sem data"))?.click();
        await until("lista sem data", () => body.querySelector(`.wi-cal-chip[data-id="${looseIds[0]}"]`));
        await sleep(300);
        const scroller = () => hub(".wi-time-scroll");
        const column = (i) => [...body.querySelectorAll(".wi-time-day")][i];
        const spot = (i, h) => {
          const r = column(i).getBoundingClientRect();
          return [r.left + r.width / 2, r.top + (r.height * h) / 24];
        };
        scroller().scrollTop = (column(0).offsetHeight * 8.6) / 24;
        if (!hours.isConnected && !scroller()) throw new Error("sem grade");
        await roll();
        say("Tarefas sem data ficam à mão");
        const chip = (id) => body.querySelector(`.wi-cal-chip[data-id="${id}"]`);
        /** Passar pela borda rola as horas: o lugar é medido de novo no fim. */
        const drop = async (id, i, h) => {
          await glide(...center(chip(id)));
          await sleep(150);
          input("mouseDown", { button: "left", clickCount: 1 });
          await sleep(120);
          const move = () => input("mouseMove", { button: "left", modifiers: ["leftButtonDown"] });
          await glide(...spot(i, h), 1100, move);
          await sleep(100);
          await glide(...spot(i, h), 250, move);
          await sleep(250);
          input("mouseUp", { button: "left", clickCount: 1 });
          await sleep(450);
        };
        await glide(...center(chip(looseIds[0])));
        await sleep(1000);
        say("Arraste para uma hora: o tempo fica reservado");
        await drop(looseIds[0], 3, 11.1);
        const block = (id) => until("bloco", () => body.querySelector(`.wi-time-block[data-id="${id}"]`));
        await block(looseIds[0]);
        await sleep(500);
        // reservado, o horário não dá data à tarefa: ela continua na lista
        await drop(looseIds[1], 4, 9.6);
        await sleep(700);

        say("Estique para reservar mais");
        const handle = (await block(looseIds[0])).querySelector(".wi-handle-end");
        const [x, y] = center(handle);
        await pull([x, y], [x, y + column(0).getBoundingClientRect().height / 24], 800);
        await sleep(600);

        say("Marque no vazio para criar uma reunião");
        // longe das bordas, para as horas não rolarem durante o arraste
        scroller().scrollTo({ top: (column(0).offsetHeight * 8) / 24, behavior: "smooth" });
        await sleep(700);
        await pull(spot(3, 13.02), spot(3, 13.98), 800);
        const title = await until("rascunho", () => body.querySelector(".wi-draft-title"));
        const kind = title.closest(".wi-draft").querySelector("select");
        if (kind && kind.value !== "meeting") {
          kind.value = "meeting";
          kind.dispatchEvent(new Event("change", { bubbles: true }));
        }
        await type(title, "Revisão do texto");
        const made = await until("reunião", () => named("Revisão do texto"));
        title.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
        await sleep(700);

        say("Mudou o dia? Arraste");
        await pull(center(await block(made.id)), spot(4, 11.5), 1000);
        await sleep(1900);
      },
    };
    await scenes[scene]();
  } catch (e) {
    error = String(e?.stack ?? e);
  } finally {
    recording = false;
    await loop;
    const end = performance.now();
    cursor.remove();
    caption.remove();
    noTips.remove();
    document.querySelectorAll(".menu").forEach((m) => m.remove());
    // arraste interrompido por um erro: sem isto a etiqueta fica presa na tela
    if (app.dragManager.draggable) document.body.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
    app.vault.setConfig("nativeMenus", was.nativeMenus);
    page.setZoomFactor(was.zoom);
    leaf?.detach();
    for (const l of workspace.getLeavesOfType(EXPLORER)) l.detach();
    await plugin.store.flush();
    plugin.hub = was.hub;
    plugin.tables = was.tables;
    plugin.settings.hubViews = was.hubViews;
    plugin.settings.itemPages = was.itemPages;
    KEYS.forEach((k, i) => app.saveLocalStorage(k, was.stored[i]));
    for (const screen of plugin.hubScreens) screen.mount();
    await useData(was.folder);
    for (const { l, state } of was.panels) await l.setViewState(state);
    if (was.hadExplorer) app.commands.executeCommandById("work-items:open-explorer");
    if (was.right) rightSplit.collapse();
    else rightSplit.expand();
    if (was.left) leftSplit.collapse();
    else leftSplit.expand();
    leftSplit.setSize(was.leftSize);
    rightSplit.setSize(was.rightSize);
    if (plugin.panelWidth.shown) plugin.panelWidth.shown.size = was.rightSize;
    app.saveLocalStorage(KEYS[0], was.stored[0]);
    if (was.active) workspace.setActiveLeaf(was.active, { focus: true });
    delete plugin.saveData;
    shots.push({ end });
  }
  return [{ error, shots }];
}

const run = promisify(execFile);
const temp = [];

/** Grava uma cena no app e devolve o que falta converter. */
async function film(name) {
  mkdirSync(`Vault/${DIR}`, { recursive: true });
  writeFileSync(`Vault/${DIR}/items.jsonl`, [...kept, ...(name === "prazo" ? launch : loose)].map((i) => JSON.stringify(i)).join("\n") + "\n");
  const frames = mkdtempSync(join(tmpdir(), "wi-gif-"));
  temp.push(frames);
  try {
    const [{ error, shots }] = await runInApp(inApp, [DIR, frames, loose.map((i) => i.id), name, SCENES[name]], 90);
    if (!error) return { name, frames, shots };
    const last = join(frames, shots.at(-2)?.file ?? "nenhum");
    const saved = join(tmpdir(), `wi-gif-${name}.jpg`);
    if (existsSync(last)) copyFileSync(last, saved);
    throw new Error(`${error}\nÚltima tela: ${saved}`);
  } finally {
    rmSync(`Vault/${DIR}`, { recursive: true, force: true });
  }
}

async function convert({ name, frames, shots }) {
  const out = `docs/${name}.gif`;
  // cada quadro dura o que durou de verdade
  const { end } = shots.pop();
  const list = shots.map(({ file, time }, i) => `file '${join(frames, file)}'\nduration ${(((shots[i + 1]?.time ?? end) - time) / 1000).toFixed(3)}`).join("\n");
  writeFileSync(join(frames, "lista.txt"), `${list}\n`);
  const filter = `fps=${FPS},scale=${WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`;
  mkdirSync("docs", { recursive: true });
  await run("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(frames, "lista.txt"), "-vf", filter, "-loop", "0", out]);
  console.log(`${out}: ${((end - shots[0].time) / 1000).toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
}

// o app é um só, então as cenas são gravadas uma de cada vez; a conversão fica para o fim, junta
let ok = true;
const fail = (name) => (e) => {
  console.error(`${name}: ${e.message}`);
  ok = false;
};
const films = [];
for (const name of names.length ? names : Object.keys(SCENES)) films.push(await film(name).catch(fail(name)));
await Promise.all(films.filter(Boolean).map((f) => convert(f).catch(fail(f.name))));
for (const dir of temp) rmSync(dir, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
