// Tabela editável.
import type { Column } from "../blocks/config";
import { arrangeRows, type TableRow } from "../blocks/table-layout";
import { isOverdue, siblingsAsSeen } from "../model/query";
import { Notice, setIcon } from "obsidian";
import type { Item, ItemType } from "../model/types";
import { ITEM_VIEW, confirmDeleteMany, editItem, moveItem, openSide } from "../ui/actions";
import { dateInput } from "../ui/date-input";
import { renderCategory, renderDepends } from "../ui/fields";
import {
  TYPE_LABEL,
  attachContextMenu,
  creatableTypes,
  emptyState,
  fmtRange,
  guard,
  menuButton,
  noteButton,
  orphanMark,
  treeToggle,
  typeIcon,
  type Draft,
  type ViewContext,
  type ViewState,
  statusKey,
  statusLabel,
} from "./shared";
import { LazyRows, scrollParent } from "./lazy";
import { renderHeadCell, type Widths } from "./table-head";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft, toolbarButton } from "./draft";

/** Recuo por nível na coluna de título (igual à árvore). */
export const INDENT_EM = 1.25;

/**
 * Largura de cada coluna, em em. Fixa: calculada pelo conteúdo, mudaria a cada projeto aberto ou recolhido.
 * O título fica com a sobra; a medida dele é a mínima, abaixo da qual a tabela rola.
 * Quando o usuário muda alguma, todas passam a ter medida e a sobra vai para a coluna de ações.
 */
const WIDTH: Record<Column, number> = {
  title: 16,
  type: 8.5,
  status: 8.5,
  start: 9.5,
  end: 9.5,
  path: 14,
  note: 5.5,
  parent: 12,
  depends: 14,
  category: 9,
};
/** Início e fim quando há reunião na tabela (data com hora). */
const DATETIME_WIDTH = 13.5;
const HANDLE_PX = 18;
const CHECK_PX = 24;
const ACTIONS_PX = 68;

/** Linha que pode ser arrastada (tabela e Gantt). */
export interface DragRow {
  item: Item;
  depth: number;
  tr: HTMLElement;
}

/** `base` traz todas as linhas do bloco; `ctx`, as que passam nos filtros das colunas, na ordem escolhida. */
export function renderTable(el: HTMLElement, base: ViewContext): void {
  const { config, state } = base;
  const tree = config.sort === "tree";
  const layout = base.layout.get();
  const filtering = config.columns.some((c) => layout.filters[c]);
  const sorted = !!layout.sort && config.columns.includes(layout.sort.column);
  // filtrada, a tabela começa aberta: o que foi achado estaria dentro de um projeto recolhido
  const folded = filtering ? state.filtered : state;
  const rows = arrangeRows(base.plugin.store.index, base.rows, layout, { columns: config.columns, tree, keep: state.filtered.fresh });
  const onScreen: ViewContext["onScreen"] = [
    "child",
    ...(config.columns.includes("title") || config.columns.includes("note") ? (["note"] as const) : []),
    ...(config.columns.includes("depends") ? (["depends"] as const) : []),
  ];
  const ctx: ViewContext = { ...base, rows, onScreen };
  // ordenada por uma coluna, a posição na tela não é a posição manual
  const canDrag = tree && !sorted;
  const wrap = el.createDiv({ cls: "wi-table-wrap", attr: { "data-wi-scroll": "table" } });
  const table = wrap.createEl("table", { cls: "wi-table" });
  // todas as linhas contam, também as recolhidas
  const hasTime = base.rows.some((x) => x.item.type === "meeting");
  const widthOf = (c: Column) => (hasTime && (c === "start" || c === "end") ? DATETIME_WIDTH : WIDTH[c]);
  const cols = table.createEl("colgroup");
  if (tree) cols.createEl("col").style.width = `${HANDLE_PX}px`;
  cols.createEl("col").style.width = `${CHECK_PX}px`;
  const colOf = new Map(config.columns.map((c) => [c, cols.createEl("col")]));
  const actionsCol = cols.createEl("col");
  const applyWidths = (widths: Widths) => {
    const custom = Object.keys(widths).length > 0;
    let sum = 0;
    for (const [c, col] of colOf) {
      const w = widths[c] ?? widthOf(c);
      sum += w;
      col.style.width = c === "title" && !custom ? "" : `${w}em`;
    }
    actionsCol.style.width = custom ? "" : `${ACTIONS_PX}px`;
    table.style.minWidth = `calc(${sum}em + ${CHECK_PX + ACTIONS_PX + (tree ? HANDLE_PX : 0)}px)`;
  };
  applyWidths(layout.widths);

  const head = table.createEl("thead").createEl("tr");
  if (tree) head.createEl("th", { cls: "wi-col-handle" });
  const headCheck = head.createEl("th", { cls: "wi-col-check" });
  for (const c of config.columns) {
    const th = head.createEl("th", { cls: `wi-col-${c}` });
    const box = th.createDiv();
    if (c === "title" && tree) {
      const parents = rows.filter((r, i) => i + 1 < rows.length && rows[i + 1].level > r.level).map((r) => r.item.id);
      box.addClass("wi-title-cell");
      toggleAll(box, parents, folded, () => redraw());
    }
    renderHeadCell(th, box, c, { ctx: base, applyWidths });
  }
  head.createEl("th", { cls: "wi-col-actions" });

  const redraw = () => {
    const { scrollLeft } = wrap;
    el.empty();
    renderTable(el, base);
    const next = el.querySelector(".wi-table-wrap");
    if (next) next.scrollLeft = scrollLeft;
  };
  /** Abre a linha nova; se havia outra com nome, ela é gravada antes. */
  const open = (place: "first" | "last" | undefined, parent?: string) => {
    const cur = state.draft;
    if (!cur || cur.parent !== parent || cur.place !== place) {
      if (cur) saveDraft(ctx, cur);
      const inside = parent ?? ctx.rootId;
      if (inside) folded.collapsed.delete(inside);
      state.draft = newDraft(ctx, creatableTypes(ctx, inside), { parent, place });
      redraw();
    }
    focusDraft(el);
  };

  const body = table.createEl("tbody");
  const selection = new Selection(ctx, rows, wrap, headCheck);
  const lazy = new LazyRows(el, state.heights);
  const minDepth = rows.reduce((m, r) => Math.min(m, r.level), Infinity);
  const shown: DragRow[] = [];
  let hideBelow = Infinity;

  rows.forEach(({ item, depth, level, context }, i) => {
    if (level > hideBelow) return;
    hideBelow = Infinity;
    const hasKids = tree && i + 1 < rows.length && rows[i + 1].level > level;
    const collapsed = hasKids && folded.collapsed.has(item.id);
    if (collapsed) hideBelow = level;

    const tr = body.createEl("tr", { cls: `wi-row wi-status-${statusKey(ctx.plugin, item.status)}`, attr: { "data-id": item.id } });
    if (isOverdue(ctx.plugin.store.index, item, ctx.today)) tr.addClass("wi-overdue");
    if (context) tr.addClass("wi-context");
    const addBox = selection.addRow(tr, item);
    attachContextMenu(tr, item, ctx);
    lazy.add(tr, item.id, () => {
      if (tree) {
        const cell = tr.createEl("td", { cls: "wi-col-handle" });
        if (canDrag) {
          // sem aria-label: o tooltip do Obsidian ficaria por cima da linha durante o arraste
          setIcon(cell.createSpan({ cls: "wi-drag-handle" }), "grip-vertical");
          cell.addEventListener("pointerdown", (e) => startRowDrag(e, item, shown, wrap, ctx, minDepth));
        }
      }
      addBox();
      for (const col of config.columns) {
        const td = tr.createEl("td", { cls: `wi-col-${col}` });
        if (col === "title" && tree) {
          renderTitle(td, item, ctx, level - minDepth, hasKids ? { collapsed, rerender: () => {
            if (folded.collapsed.has(item.id)) folded.collapsed.delete(item.id);
            else folded.collapsed.add(item.id);
            redraw();
          } } : null);
        } else if (col === "title") renderTitle(td, item, ctx, 0, null);
        else renderCell(td, col, item, ctx);
      }
      const actions = tr.createEl("td", { cls: "wi-col-actions" }).createDiv({ cls: "wi-row-actions" });
      // filho além da profundidade do bloco, ou de tipo filtrado, sumiria ao ser gravado
      if ((!config.depth || depth < config.depth) && creatableTypes(ctx, item.id).length) {
        addInside(actions, "list-end", "Adicionar dentro, no fim", () => open("last", item.id));
        addInside(actions, "list-start", "Adicionar dentro, no início", () => open("first", item.id));
      }
      menuButton(actions, item, ctx);
    });
    shown.push({ item, depth: level, tr });
  });

  const at = state.draft && draftPlace(state.draft, shown, ctx);
  if (state.draft && at) renderDraft(body, ctx, state.draft, at, minDepth, rows.length ? undefined : redraw);
  else {
    state.draft = null; // o filtro mudou, ou o item em que ela estava saiu da tela
    if (!rows.length) emptyState(el, filtering && base.rows.length ? "Nenhum item passa nos filtros das colunas." : undefined);
  }
  if (filtering) {
    const note = el.createDiv({ cls: "wi-filter-note" });
    note.createSpan({ text: `Filtros nas colunas: ${rows.filter((r) => !r.context).length} de ${base.rows.length} itens` });
    const clear = note.createEl("button", { text: "Limpar filtros das colunas" });
    clear.addEventListener("click", () => base.layout.set({ filters: {} }));
  }

  const canAdd = creatableTypes(ctx).length > 0;
  const inBar = toolbarButton(ctx, canAdd ? () => open("first") : null);
  if (canAdd && !inBar && rows.length) {
    const row = createDiv({ cls: "wi-add-row" });
    el.prepend(row);
    addButton(row, () => open("first"));
  }
  const foot = el.createDiv({ cls: "wi-add-row" });
  selection.attachBar(foot.createDiv({ cls: "wi-bulk" }));
  if (canAdd) addButton(foot, () => open(undefined));
  lazy.start();
}

/** Caixas de seleção da tabela e a barra de ações em lote, que fica no rodapé para nada sair do lugar. */
class Selection {
  private readonly boxes: { id: string; tr: HTMLElement; box: HTMLInputElement | null }[] = [];
  /** "Selecionar tudo" e o intervalo do Shift pulam os pais mostrados só como contexto. */
  private readonly matches: Set<string>;
  private readonly all: HTMLInputElement;
  private bar: HTMLElement | null = null;
  /** Última caixa clicada: com Shift, marca tudo até ela. */
  private last = -1;

  constructor(
    private readonly ctx: ViewContext,
    rows: TableRow[],
    private readonly wrap: HTMLElement,
    head: HTMLElement,
  ) {
    const { state } = ctx;
    this.matches = new Set(rows.filter((r) => !r.context).map((r) => r.item.id));
    // o que saiu do filtro, ou foi excluído, sai da seleção: nada é alterado sem estar na tabela
    const present = new Set(rows.map((r) => r.item.id));
    for (const id of state.selected) if (!present.has(id)) state.selected.delete(id);
    this.all = head.createEl("input", { type: "checkbox", cls: "wi-check", attr: { "aria-label": "Selecionar tudo" } });
    this.all.disabled = !this.matches.size;
    this.all.addEventListener("change", () => {
      state.selected.clear();
      if (this.all.checked) for (const id of this.matches) state.selected.add(id);
      this.refresh();
    });
  }

  /** Registra a linha; a função devolvida cria a caixa quando ela é preenchida. */
  addRow(tr: HTMLElement, item: Item): () => void {
    const { selected } = this.ctx.state;
    const at = this.boxes.push({ id: item.id, tr, box: null }) - 1;
    return () => {
      const box = tr.createEl("td", { cls: "wi-col-check" }).createEl("input", {
        type: "checkbox",
        cls: "wi-check",
        attr: { "aria-label": `Selecionar ${item.title}`, "data-wi-key": `check:${item.id}` },
      });
      box.checked = selected.has(item.id);
      this.boxes[at].box = box;
      box.addEventListener("click", (e) => {
        const from = e.shiftKey && this.last >= 0 ? this.last : at;
        for (const b of this.boxes.slice(Math.min(from, at), Math.max(from, at) + 1)) {
          if (b.id !== item.id && !this.matches.has(b.id)) continue;
          if (box.checked) selected.add(b.id);
          else selected.delete(b.id);
        }
        this.last = at;
        this.refresh();
      });
    };
  }

  attachBar(bar: HTMLElement): void {
    this.bar = bar;
    this.refresh();
  }

  private refresh(): void {
    const { plugin, rows, state } = this.ctx;
    const { selected } = state;
    const n = selected.size;
    for (const b of this.boxes) {
      const on = selected.has(b.id);
      if (b.box) b.box.checked = on;
      b.tr.toggleClass("wi-selected", on);
    }
    const every = n > 0 && [...this.matches].every((id) => selected.has(id));
    this.all.checked = every;
    this.all.indeterminate = n > 0 && !every;
    this.wrap.toggleClass("wi-has-selection", n > 0);
    const bar = this.bar;
    if (!bar) return;
    bar.empty();
    if (!n) return;

    /** Na ordem da tabela. */
    const items = () => rows.map((r) => r.item.id).filter((id) => selected.has(id));
    bar.createSpan({ cls: "wi-bulk-count", text: n === 1 ? "1 selecionado" : `${n} selecionados` });
    const status = bar.createEl("select", { cls: "dropdown", attr: { "aria-label": "Mudar status" } });
    status.createEl("option", { value: "", text: "Status…" });
    for (const s of plugin.statuses()) status.createEl("option", { value: s, text: statusLabel(s) });
    status.addEventListener("change", () => {
      const next = plugin.statuses().find((s) => s === status.value);
      if (!next) return;
      status.value = "";
      for (const id of items()) if (plugin.store.get(id)?.status !== next) guard(() => plugin.store.update(id, { status: next }));
    });
    const button = (icon: string, text: string, run: () => void) => {
      const b = bar.createEl("button", { cls: "wi-add-child-btn" });
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), icon);
      b.createSpan({ text });
      b.addEventListener("click", run);
      return b;
    };
    button("folder-input", "Mover para…", () => moveItem(plugin, ...plugin.store.index.topmost(items())));
    button("trash-2", "Excluir", () => confirmDeleteMany(plugin, plugin.store.index.topmost(items()))).addClass("mod-warning");
    const clear = bar.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": "Limpar seleção" } });
    setIcon(clear, "x");
    clear.addEventListener("click", () => {
      selected.clear();
      this.refresh();
    });
  }
}

/** Botão do cabeçalho que abre tudo ou, se já está tudo aberto, recolhe tudo. */
export function toggleAll(box: HTMLElement, parents: string[], state: Pick<ViewState, "collapsed">, redraw: () => void): void {
  const tog = box.createSpan({ cls: "wi-tree-toggle" });
  if (!parents.length) return;
  const expand = parents.some((id) => state.collapsed.has(id));
  tog.addClass("clickable-icon", "wi-toggle-all");
  tog.setAttr("aria-label", expand ? "Expandir tudo" : "Recolher tudo");
  setIcon(tog, expand ? "chevrons-up-down" : "chevrons-down-up");
  tog.addEventListener("click", () => {
    for (const id of parents) {
      if (expand) state.collapsed.delete(id);
      else state.collapsed.add(id);
    }
    redraw();
  });
}

/** O mesmo para os grupos do Bases: abre todos se algum está recolhido. */
export function toggleGroups(box: HTMLElement, someCollapsed: boolean, fold: (collapse: boolean) => void): HTMLElement {
  const label = someCollapsed ? "Expandir todos os grupos" : "Recolher todos os grupos";
  const b = box.createEl("button", { cls: "wi-toggle-groups clickable-icon", attr: { "aria-label": label } });
  setIcon(b, someCollapsed ? "lucide-unfold-vertical" : "lucide-fold-vertical");
  b.addEventListener("click", () => fold(!someCollapsed));
  return b;
}

function addInside(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
  const b = parent.createEl("button", { cls: "wi-icon-btn clickable-icon wi-add-inside", attr: { "aria-label": label } });
  setIcon(b, icon);
  // mesmo motivo do addButton: não fechar a linha aberta antes do clique
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", onClick);
}

interface DraftPlace {
  types: ItemType[];
  depth: number;
  /** Linha antes da qual entra; null = no fim. */
  before: HTMLElement | null;
}

/** Onde a linha nova aparece, ou null se ela não cabe mais na tabela. */
function draftPlace(draft: Draft, shown: DragRow[], ctx: ViewContext): DraftPlace | null {
  const inside = draft.parent ?? ctx.rootId;
  const types = creatableTypes(ctx, inside);
  if (!types.includes(draft.type)) return null;
  const i = shown.findIndex((r) => r.item.id === inside);
  if (draft.parent && i < 0) return null;
  // a raiz do bloco nem sempre é uma linha
  if (i < 0) return { types, depth: 1, before: draft.place === "first" ? (shown[0]?.tr ?? null) : null };
  const { depth } = shown[i];
  let next = i + 1;
  if (draft.place !== "first" && ctx.config.sort === "tree") while (next < shown.length && shown[next].depth > depth) next++;
  return { types, depth: depth + 1, before: shown[next]?.tr ?? null };
}

/** Linha nova: o nome na coluna de título e o tipo na dele (ou ao lado do nome, se a tabela não a mostra). */
function renderDraft(body: HTMLElement, ctx: ViewContext, draft: Draft, at: DraftPlace, minDepth: number, onClose?: () => void): void {
  const { config } = ctx;
  const tree = config.sort === "tree";
  const tr = createEl("tr", { cls: "wi-row wi-draft" });
  body.insertBefore(tr, at.before);
  if (tree) tr.createEl("td", { cls: "wi-col-handle" });
  tr.createEl("td", { cls: "wi-col-check" });
  const cells = new Map(config.columns.map((c) => [c, tr.createEl("td", { cls: `wi-col-${c}` })]));
  const actions = tr.createEl("td", { cls: "wi-col-actions" });
  const box = (cells.get("title") ?? actions).createDiv({ cls: "wi-title-cell" });
  if (tree) {
    if (at.depth > minDepth) box.style.paddingInlineStart = `${(at.depth - minDepth) * INDENT_EM}em`;
    box.createSpan({ cls: "wi-tree-toggle" });
  }
  const type = draftType(cells.get("type") ?? box, draft, at.types);
  bindDraft(tr, draftTitle(box, draft), type, ctx, onClose);
}

function renderTitle(
  td: HTMLElement,
  item: Item,
  ctx: ViewContext,
  indent: number,
  toggle: { collapsed: boolean; rerender: () => void } | null,
): void {
  const store = ctx.plugin.store;
  const box = td.createDiv({ cls: "wi-title-cell" });
  if (indent > 0) box.style.paddingInlineStart = `${indent * INDENT_EM}em`;
  if (ctx.config.sort === "tree") {
    treeToggle(box, toggle?.collapsed ?? null, () => toggle?.rerender());
  }
  typeIcon(box, item.type);
  // em linha com o texto: os ícones vêm logo depois do nome, qualquer que seja o tamanho
  const text = box.createDiv({ cls: "wi-title-text" });
  const name = text.createSpan({ cls: "wi-title-name", text: item.title, attr: { tabindex: "0", "data-wi-key": `title:${item.id}` } });
  name.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); // o foco vai direto para o campo, com o cursor onde se clicou
    editTitle(name, item, ctx, name.ownerDocument.caretRangeFromPoint(e.clientX, e.clientY)?.startOffset);
  });
  name.addEventListener("focus", () => editTitle(name, item, ctx));

  const icons = text.createSpan({ cls: "wi-title-icons" });
  // o clique não tira o foco do nome em edição: gravar redesenha a tabela e o ícone sumiria no meio do clique
  icons.addEventListener("mousedown", (e) => e.preventDefault());
  icons.addEventListener("click", () => text.querySelector("textarea")?.blur(), { capture: true });
  // com a coluna Nota, o ícone aqui repetiria a mesma ação
  if (!ctx.config.columns.includes("note")) noteButton(icons, item, ctx);
  const open = icons.createEl("button", { cls: "wi-icon-btn clickable-icon wi-open-panel", attr: { "aria-label": "Abrir" } });
  setIcon(open, "arrow-up-right");
  open.addEventListener("click", () => void editItem(ctx.plugin, item));
  text.style.setProperty("--wi-title-icons", String(icons.childElementCount));
  orphanMark(text, store.index, item);
}

/** Troca o nome por um campo que cresce com o texto. Enter ou sair grava; Esc desfaz; Tab muda o recuo. */
function editTitle(name: HTMLElement, item: Item, ctx: ViewContext, caret?: number): void {
  const store = ctx.plugin.store;
  const field = createEl("textarea", { cls: "wi-title-edit", attr: { rows: "1", "aria-label": "Nome", "data-wi-key": `title:${item.id}` } });
  field.value = item.title;
  name.replaceWith(field);
  field.focus();
  const at = caret ?? field.value.length;
  field.setSelectionRange(at, at);

  const save = (): boolean => {
    const v = field.value.replace(/\s+/g, " ").trim();
    if (v === (store.get(item.id)?.title ?? item.title)) return true;
    if (guard(() => store.update(item.id, { title: v }))) return true;
    field.value = item.title;
    return false;
  };
  // focusout, não blur: trocar o campo no blur o tira do DOM e o bloco não saberia que a edição acabou
  field.addEventListener("focusout", () => {
    if (!field.isConnected) return; // saiu por um redesenho
    save();
    name.setText(store.get(item.id)?.title ?? item.title);
    field.replaceWith(name);
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      field.blur();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      field.value = store.get(item.id)?.title ?? item.title;
      field.blur();
    } else if (e.key === "Tab" && ctx.config.sort === "tree") {
      e.preventDefault();
      if (!save()) return;
      field.dataset.wiRerender = "1";
      window.setTimeout(() => delete field.dataset.wiRerender, 300);
      if (e.shiftKey) outdent(item, ctx);
      else indent1(item, ctx);
    }
  });
}

/** Aviso quando a regra de tipo converteu o item ao mover. */
function moved(r: { item: Item; converted: boolean } | undefined): void {
  if (r?.converted) new Notice(`"${r.item.title}" virou tarefa: atividade só fica direto dentro de projeto.`);
}

/** Tab: vira o último filho do irmão de cima. */
export function indent1(item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const parentId = store.index.parentOf(item)?.id ?? null;
  // ordenada por uma coluna, o irmão de cima é o que se vê, não o da posição manual
  const sibs = ctx.layout.get().sort
    ? ctx.rows.map((r) => r.item).filter((i) => (store.index.parentOf(i)?.id ?? null) === parentId)
    : store.children(parentId);
  const i = sibs.findIndex((s) => s.id === item.id);
  if (i <= 0) return;
  const parent = sibs[i - 1];
  moved(guard(() => store.reorder(item.id, parent.id, store.children(parent.id).length)));
}

/** Shift+Tab: sobe um nível, logo abaixo do antigo pai. Não sai do escopo do bloco. */
export function outdent(item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const parent = store.index.parentOf(item);
  if (!parent || parent.id === ctx.rootId) return;
  const above = store.index.parentOf(parent)?.id ?? null;
  const at = store.children(above).findIndex((s) => s.id === parent.id) + 1;
  moved(guard(() => store.reorder(item.id, above, at)));
}

/** Faixa do meio da linha (fração da altura) que significa "soltar dentro". */
const INTO_BAND = 0.4;
/** Distância da borda do painel que dispara a rolagem automática. */
const SCROLL_EDGE = 48;
const SCROLL_STEP = 14;

interface DropTarget {
  parent: string | null;
  index: number;
  ok: boolean;
}

/**
 * Arrastar pela alça. Sobre o meio de uma linha: entra nela (vira o último filho).
 * Entre linhas: a altura escolhe a posição e o deslocamento horizontal escolhe o recuo,
 * limitado pelas linhas vizinhas. Arrastar uma linha marcada leva todas as marcadas.
 * `seen`: posições na tela, quando ela não segue a ordem natural (Gantt).
 * `tellPlace`: escreve junto do cursor onde vai cair, para quem arrasta longe dos nomes.
 * `leaveBelow`: levar o último filho reto para baixo tira um nível, em vez de soltar no mesmo lugar.
 */
export function startRowDrag(
  down: PointerEvent,
  item: Item,
  shown: DragRow[],
  wrap: HTMLElement,
  ctx: ViewContext,
  baseDepth: number,
  seen: ReadonlyMap<string, number> = new Map(),
  leaveBelow = false,
  tellPlace = false,
): void {
  if (down.button !== 0) return;
  down.preventDefault();
  const store = ctx.plugin.store;
  const index = store.index;
  const doc = wrap.ownerDocument;
  const block = wrap.closest(".wi-block");
  const from = shown.findIndex((r) => r.item.id === item.id);
  if (from < 0) return;
  const self = shown[from];
  const { selected } = ctx.state;
  const inOrder = ctx.rows.map((r) => r.item.id).filter((id) => selected.has(id));
  const roots = selected.has(item.id) ? index.topmost(inOrder) : [item];
  const ids = roots.map((i) => i.id);
  const carried = (id: string) => ids.some((root) => root === id || index.isDescendant(id, root));
  const moving = shown.filter((r) => carried(r.item.id));
  const others = shown.filter((r) => !carried(r.item.id));
  const ownGap = shown.slice(0, from).filter((r) => !carried(r.item.id)).length;
  const inPlace = (parent: string | null) => siblingsAsSeen(index.children(parent), seen, (s) => s);
  const siblingsOf = (parent: string | null) => inPlace(parent).filter((s) => !ids.includes(s.id));
  const indentPx = parseFloat(getComputedStyle(self.tr).fontSize) * INDENT_EM;
  const toggle = self.tr.querySelector<HTMLElement>(".wi-tree-toggle") ?? self.tr;
  const scroller = scrollParent(wrap);
  const canGo = (parent: string | null) =>
    roots.every((i) => parent === i.parent_id || index.canMove(i.id, parent).ok || (i.type === "activity" && index.canMove(i.id, parent, "task").ok));

  const line = wrap.createDiv({ cls: "wi-drop-line" });
  line.hide();
  let ghost: HTMLElement | null = null;
  let place: HTMLElement | null = null;
  let into: HTMLElement | null = null;
  let target: DropTarget | null = null;
  let started = false;
  let last = down;
  let raf = 0;
  // trava o redesenho já no clique: um blur de campo pode redesenhar a tabela antes do primeiro movimento
  block?.addClass("wi-drag-active");
  // quem arrasta não está editando: sem isto o campo focado adia o redesenho até o blur e a tela parece travada
  const focused = doc.activeElement;
  if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();

  const setInto = (tr: HTMLElement | null, ok = true) => {
    if (into !== tr) into?.removeClass("wi-drop-into", "wi-drop-invalid");
    into = tr;
    if (tr) {
      tr.addClass("wi-drop-into");
      tr.toggleClass("wi-drop-invalid", !ok);
    }
  };

  const locate = (e: PointerEvent) => {
    const y = e.clientY;
    const over = others.find((r) => {
      const b = r.tr.getBoundingClientRect();
      return y >= b.top && y < b.bottom;
    });
    if (over) {
      const b = over.tr.getBoundingClientRect();
      const f = (y - b.top) / b.height;
      if (f > (1 - INTO_BAND) / 2 && f < (1 + INTO_BAND) / 2) {
        const parent = over.item.id;
        const ok = canGo(parent);
        target = { parent, index: siblingsOf(parent).length, ok };
        line.hide();
        setInto(over.tr, ok);
        return;
      }
    }
    setInto(null);

    let g = 0;
    while (g < others.length) {
      const b = others[g].tr.getBoundingClientRect();
      if (y < b.top + b.height / 2) break;
      g++;
    }
    const prev = others[g - 1];
    const next = others[g];
    const maxD = prev ? prev.depth + 1 : baseDepth;
    const minD = Math.min(maxD, next ? next.depth : baseDepth);
    const leaving = leaveBelow && roots.length === 1 && g === ownGap && y > moving[moving.length - 1].tr.getBoundingClientRect().bottom;
    const d = Math.max(minD, Math.min(maxD, self.depth - (leaving ? 1 : 0) + Math.round((e.clientX - down.clientX) / indentPx)));

    let parent: string | null;
    let at: number;
    if (prev && d === prev.depth + 1) {
      parent = prev.item.id;
      at = 0;
    } else if (prev) {
      let anchor = prev.item;
      for (let k = prev.depth; k > d; k--) anchor = index.parentOf(anchor) ?? anchor;
      parent = index.parentOf(anchor)?.id ?? null;
      at = siblingsOf(parent).findIndex((s) => s.id === anchor.id) + 1;
    } else {
      parent = index.parentOf(next ? next.item : item)?.id ?? null;
      at = next ? siblingsOf(parent).findIndex((s) => s.id === next.item.id) : 0;
    }
    const ok = canGo(parent);
    target = { parent, index: Math.max(0, at), ok };

    const w = wrap.getBoundingClientRect();
    const top = prev ? prev.tr.getBoundingClientRect().bottom : (next?.tr.getBoundingClientRect().top ?? w.top);
    const left = toggle.getBoundingClientRect().left - w.left + (d - self.depth) * indentPx;
    line.show();
    line.toggleClass("wi-drop-invalid", !ok);
    line.style.top = `${top - w.top - 1}px`;
    line.style.left = `${left}px`;
    line.style.width = `${Math.max(40, w.width - left - 8)}px`;
  };

  const tick = () => {
    raf = 0;
    if (!scroller) return;
    const b = scroller.getBoundingClientRect();
    let dy = 0;
    if (last.clientY < b.top + SCROLL_EDGE) dy = -SCROLL_STEP;
    else if (last.clientY > b.bottom - SCROLL_EDGE) dy = SCROLL_STEP;
    if (!dy) return;
    const before = scroller.scrollTop;
    scroller.scrollTop += dy;
    if (scroller.scrollTop !== before) {
      locate(last);
      raf = requestAnimationFrame(tick);
    }
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    last = e;
    if (!started) {
      if (Math.abs(e.clientY - down.clientY) < 3 && Math.abs(e.clientX - down.clientX) < 3) return;
      started = true;
      for (const r of moving) r.tr.addClass("wi-row-dragging");
      ghost = doc.body.createDiv({ cls: "wi-drag-ghost" });
      typeIcon(ghost, item.type);
      ghost.createSpan({ text: item.title });
      const more = (roots.length > 1 ? roots.length : moving.length) - 1;
      if (more) ghost.createSpan({ cls: "wi-drag-ghost-count", text: `+${more}` });
      if (tellPlace) place = ghost.createSpan({ cls: "wi-drag-ghost-count" });
    }
    if (ghost) {
      ghost.style.left = `${e.clientX + 14}px`;
      ghost.style.top = `${e.clientY + 10}px`;
    }
    locate(e);
    if (target) {
      const parent = target.parent && store.get(target.parent)?.title;
      place?.setText(!target.ok ? "não pode ficar aqui" : parent ? `em ${parent}` : item.type === "project" ? "" : "fora de projeto");
    }
    if (!raf) raf = requestAnimationFrame(tick);
  };

  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    if (raf) cancelAnimationFrame(raf);
    line.remove();
    ghost?.remove();
    setInto(null);
    for (const r of moving) r.tr.removeClass("wi-row-dragging");
    block?.removeClass("wi-drag-active");
    // soltar na mesma linha ainda gera um clique nela, que abriria o painel lateral
    if (started) {
      const swallow = (c: MouseEvent) => c.stopPropagation();
      doc.addEventListener("click", swallow, true);
      setTimeout(() => doc.removeEventListener("click", swallow, true));
    }
    const t = target;
    if (!started || e.type !== "pointerup" || !t) return;
    if (!t.ok) {
      const why = roots.map((i) => index.canMove(i.id, t.parent)).find((c) => !c.ok);
      new Notice(why && !why.ok ? why.reason : "Não dá para mover aqui.");
      return;
    }
    if (roots.length > 1) {
      const converted = guard(() => store.reorderMany(ids, t.parent, t.index, seen));
      if (converted) new Notice(`${converted === 1 ? "1 atividade virou tarefa" : `${converted} atividades viraram tarefas`}: atividade só fica direto dentro de projeto.`);
      return;
    }
    const sameSpot = t.parent === item.parent_id && inPlace(item.parent_id).findIndex((s) => s.id === item.id) === t.index;
    if (sameSpot) return;
    moved(guard(() => store.reorder(item.id, t.parent, t.index, seen)));
  };
  // no documento, não na alça: se a tabela for redesenhada a alça sai do DOM, mas o soltar ainda chega
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}

function renderCell(td: HTMLElement, col: Column, item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  switch (col) {
    case "title":
      return;
    case "status": {
      const sel = td.createEl("select", { cls: "wi-cell-input dropdown wi-status-select" });
      for (const s of ctx.plugin.statuses()) sel.createEl("option", { value: s, text: statusLabel(s) });
      sel.value = item.status;
      sel.addEventListener("change", () => {
        if (!guard(() => store.update(item.id, { status: sel.value as Item["status"] }))) sel.value = item.status;
      });
      return;
    }
    case "start":
    case "end":
      dateInput(td, item, col, store);
      return;
    case "type": {
      const choices = store.index.typeChoices(item.id);
      if (choices.length < 2) {
        td.createSpan({ cls: "wi-cell-text", text: TYPE_LABEL[item.type] });
        return;
      }
      const sel = td.createEl("select", { cls: "wi-cell-input dropdown wi-type-select" });
      for (const t of choices) sel.createEl("option", { value: t, text: TYPE_LABEL[t] });
      sel.value = item.type;
      sel.addEventListener("change", () => {
        const next = guard(() => store.changeType(item.id, sel.value as ItemType));
        if (!next) {
          sel.value = item.type;
          return;
        }
        // virar ou deixar de ser projeto troca o id: o painel aberto acompanha
        const panel = ctx.plugin.app.workspace.getLeavesOfType(ITEM_VIEW)[0]?.getViewState().state;
        if (next.id !== item.id && panel?.item === item.id) void openSide(ctx.plugin, next.id);
        if (next.type === "meeting") new Notice(`"${next.title}" virou reunião: ${fmtRange(next)}. Ajuste o horário nas colunas de data.`);
      });
      return;
    }
    case "path":
      td.addClass("wi-muted");
      td.setText(store.index.pathOf(item.id).text);
      td.title = store.index.pathOf(item.id).text;
      return;
    case "note":
      noteButton(td, item, ctx);
      return;
    case "category":
      if (item.type === "project") renderCategory(td, item, ctx.plugin);
      else {
        td.addClass("wi-muted");
        td.setText(store.index.projectOf(item.id)?.category ?? "");
      }
      return;
    case "depends":
      renderDepends(td, item, ctx.plugin);
      return;
    case "parent": {
      const p = store.index.parentOf(item);
      if (!p && item.type !== "project") {
        const b = td.createEl("button", { cls: "wi-move-btn", text: "Mover para…" });
        b.addEventListener("click", () => moveItem(ctx.plugin, item));
        return;
      }
      td.addClass("wi-muted");
      td.setText(p?.title ?? "");
      return;
    }
  }
}
