// Quadro dos blocos `items` e do hub antigo: colunas por status. O do hub e das bases é o `columns.ts`.
import type { Menu } from "obsidian";
import { isOverdue } from "../model/query";
import { siblingOrder } from "../model/tree";
import type { Item, ItemType, Status } from "../model/types";
import {
  attachContextMenu,
  creatableTypes,
  fmtRange,
  guard,
  menuButton,
  noteButton,
  shortPath,
  titleText,
  typeIcon,
  type ViewContext,
  statusKey,
  statusLabel,
} from "./shared";
import { LazyRows } from "./lazy";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft } from "./draft";

const BASE_COLUMNS: Status[] = ["todo", "doing", "blocked", "done"];
export const DRAG_TYPE = "application/x-wi-id";

export function kanbanColumns(ctx: ViewContext): Status[] {
  const { status } = ctx.config;
  const withCancelled = status ? status.includes("cancelled") : ctx.plugin.settings.showCancelled;
  const cols: Status[] = withCancelled ? [...BASE_COLUMNS, "cancelled"] : [...BASE_COLUMNS];
  cols.splice(cols.indexOf("done"), 0, ...ctx.plugin.ownStatuses());
  // "Pausado" só ocupa espaço quando pedido no bloco ou quando há item pausado
  if (status?.includes("paused") || ctx.rows.some((r) => r.item.status === "paused")) cols.splice(cols.indexOf("done"), 0, "paused");
  return status ? cols.filter((c) => status.includes(c)) : cols;
}

export function renderKanban(el: HTMLElement, ctx: ViewContext): void {
  const { state } = ctx;
  const columns = kanbanColumns(ctx);
  const types = creatableTypes(ctx);
  // o filtro mudou e o rascunho não cabe mais aqui
  const { draft } = state;
  if (draft && (!types.includes(draft.type) || !draft.status || !columns.includes(draft.status))) state.draft = null;

  const lazy = new LazyRows(el, state.heights);
  const board = el.createDiv({ cls: "wi-kanban", attr: { "data-wi-scroll": "kanban" } });
  for (const status of columns) drawColumn(el, board, status, columns, types, ctx, lazy);
  lazy.start();
}

function fillCard(card: HTMLElement, item: Item, ctx: ViewContext, columnMenu: (menu: Menu) => void): void {
  const top = card.createDiv({ cls: "wi-card-top" });
  typeIcon(top, item.type);
  titleText(top, item, ctx, "wi-card-title");
  const path = shortPath(ctx.plugin.store.index, item);
  if (path) card.createDiv({ cls: "wi-card-path", text: path });
  const foot = card.createDiv({ cls: "wi-card-foot" });
  foot.createSpan({ cls: "wi-card-dates", text: fmtRange(item) });
  if (!item.note) noteButton(foot, item, ctx);
  menuButton(foot, item, ctx, columnMenu);
}

function columnHead(col: HTMLElement, ctx: ViewContext, status: Status, count: number): void {
  const head = col.createDiv({ cls: "wi-kanban-head" });
  head.createSpan({ cls: `wi-badge wi-badge-${statusKey(ctx.plugin, status)}`, text: statusLabel(status) });
  head.createSpan({ cls: "wi-kanban-count", text: String(count) });
}

/** O rascunho desta coluna, se aberto, e o "+ Adicionar". */
function drawAdd(el: HTMLElement, list: HTMLElement, col: HTMLElement, status: Status, types: ItemType[], ctx: ViewContext): void {
  const { state } = ctx;
  const isHere = () => state.draft?.status === status;
  if (state.draft && isHere()) {
    const card = list.createDiv({ cls: "wi-card wi-draft" });
    const field = draftTitle(card, state.draft);
    bindDraft(card, field, draftType(card, state.draft, types), ctx);
  }
  if (!types.length) return;
  addButton(col.createDiv({ cls: "wi-kanban-new" }), () => {
    if (!isHere()) {
      // rascunho com nome em outra coluna não se perde
      if (state.draft) saveDraft(ctx, state.draft);
      state.draft = newDraft(ctx, types, { status });
      const scroller = () => el.querySelector<HTMLElement>("[data-wi-scroll]");
      const { scrollLeft = 0, scrollTop = 0 } = scroller() ?? {};
      el.empty();
      renderKanban(el, ctx);
      scroller()?.scrollTo(scrollLeft, scrollTop);
    }
    focusDraft(el);
  });
}

function drawColumn(el: HTMLElement, board: HTMLElement, status: Status, columns: Status[], types: ItemType[], ctx: ViewContext, lazy: LazyRows): void {
  const store = ctx.plugin.store;
  const moveTo = (item: Item, status: Status) => {
    if (item.status !== status) guard(() => store.update(item.id, { status }));
  };
  const columnMenu = (item: Item) => (menu: Menu) => {
    for (const c of columns) {
      if (c === item.status) continue;
      menu.addItem((m) => m.setTitle(`Mover para coluna: ${statusLabel(c)}`).setIcon("columns-3").onClick(() => moveTo(item, c)));
    }
    menu.addSeparator();
  };

  const items = ctx.rows.map((r) => r.item).filter((i) => i.status === status);
  items.sort(siblingOrder);
  const col = board.createDiv({ cls: `wi-kanban-col wi-col-${status}`, attr: { "data-status": status } });
  columnHead(col, ctx, status, items.length);
  const list = col.createDiv({ cls: "wi-kanban-list" });
  for (const item of items) {
    const card = list.createDiv({ cls: `wi-card wi-status-${statusKey(ctx.plugin, item.status)}`, attr: { draggable: "true", "data-id": item.id } });
    if (isOverdue(ctx.plugin.store.index, item, ctx.today)) card.addClass("wi-overdue");
    lazy.add(card, item.id, () => fillCard(card, item, ctx, columnMenu(item)));
    attachContextMenu(card, item, ctx, columnMenu(item));
    card.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(DRAG_TYPE, item.id);
      e.dataTransfer?.setData("text/plain", item.title);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      card.addClass("wi-dragging");
    });
    card.addEventListener("dragend", () => card.removeClass("wi-dragging"));
  }

  drawAdd(el, list, col, status, types, ctx);

  col.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    col.addClass("wi-drop-target");
  });
  col.addEventListener("dragleave", (e) => {
    if (!col.contains(e.relatedTarget as Node | null)) col.removeClass("wi-drop-target");
  });
  col.addEventListener("drop", (e) => {
    col.removeClass("wi-drop-target");
    const id = e.dataTransfer?.getData(DRAG_TYPE);
    if (!id) return;
    e.preventDefault();
    const item = store.get(id);
    if (item) moveTo(item, status);
  });
}
