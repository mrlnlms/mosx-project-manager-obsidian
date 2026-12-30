// Kanban por status.
import type { Menu } from "obsidian";
import { isOverdue, type Row } from "../model/query";
import { siblingOrder } from "../model/tree";
import type { Item, ItemType, Status } from "../model/types";
import {
  attachContextMenu,
  creatableTypes,
  fmtDate,
  fmtRange,
  guard,
  menuButton,
  noteButton,
  shortPath,
  titleText,
  typeIcon,
  type RowGroup,
  type ViewContext,
  statusKey,
  statusLabel,
} from "./shared";
import { LazyRows } from "./lazy";
import { toggleGroups } from "./table";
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

/** Uma linha de colunas: o quadro inteiro ou, agrupado, a faixa de um grupo. */
interface Lane {
  /** undefined no quadro sem grupos. */
  key: string | undefined;
  rows: Row[];
  parent?: string;
  /** Tipos que dá para criar aqui. */
  types: ItemType[];
}

export function renderKanban(el: HTMLElement, ctx: ViewContext): void {
  const { state, groups } = ctx;
  const columns = kanbanColumns(ctx);
  const laneOf = (g: RowGroup): Lane => {
    const { parent, type } = g.create ?? {};
    const types = g.create ? creatableTypes(ctx, parent ?? ctx.rootId).filter((t) => !type || t === type) : [];
    return { key: g.key, rows: g.rows, parent, types };
  };
  const lanes = groups ? groups.map(laneOf) : [{ key: undefined, rows: ctx.rows, types: creatableTypes(ctx) }];
  /** Sem faixa em que o item novo caiba, ele é criado no alto das colunas e vai para a que for a dele. */
  const top: Lane | null = groups && !lanes.some((l, i) => l.types.length && !groups[i].collapsed) ? { key: "", rows: [], types: creatableTypes(ctx) } : null;

  // o filtro ou o agrupamento mudou e o rascunho não cabe mais aqui
  const { draft } = state;
  const home = draft && (top ?? lanes.find((l) => l.key === draft.lane));
  if (draft && (!home?.types.includes(draft.type) || !draft.status || !columns.includes(draft.status))) state.draft = null;

  const lazy = new LazyRows(el, state.heights);
  const scroll = { "data-wi-scroll": "kanban" };
  if (!groups) drawLane(el, el.createDiv({ cls: "wi-kanban", attr: scroll }), lanes[0], columns, ctx, lazy, true);
  else {
    const box = el.createDiv({ cls: "wi-kanban-lanes", attr: scroll });
    box.style.setProperty("--wi-cols", String(columns.length));
    const above = box.createDiv({ cls: "wi-kanban-top" });
    if (ctx.foldGroups) {
      const folded = groups.some((g) => g.collapsed);
      toggleGroups(above, folded, ctx.foldGroups).createSpan({ text: folded ? "Expandir tudo" : "Recolher tudo" });
    }
    const heads = above.createDiv({ cls: "wi-kanban wi-kanban-heads" });
    for (const status of columns) {
      const col = heads.createDiv({ cls: `wi-kanban-col wi-col-${status}` });
      columnHead(col, status, new Set(ctx.rows.filter((r) => r.item.status === status).map((r) => r.item.id)).size);
      if (top) drawAdd(el, col, col, status, top, ctx);
    }
    groups.forEach((g, i) => {
      box.createDiv({ cls: "wi-kanban-lane-head" }).append(g.heading);
      if (!g.collapsed) drawLane(el, box.createDiv({ cls: "wi-kanban", attr: { "data-lane": g.key } }), lanes[i], columns, ctx, lazy, false);
    });
  }
  lazy.start();
}

/** O conteúdo do cartão; os dois quadros usam o mesmo. */
export function fillCard(card: HTMLElement, item: Item, ctx: ViewContext, columnMenu: (menu: Menu) => void): void {
  const top = card.createDiv({ cls: "wi-card-top" });
  typeIcon(top, item.type);
  titleText(top, item, ctx, "wi-card-title");
  const { path: showPath, start, end, others } = ctx.card ?? { path: true, start: true, end: true };
  const path = showPath && shortPath(ctx.plugin.store.index, item);
  if (path) card.createDiv({ cls: "wi-card-path", text: path });
  for (const { label, text } of others?.(item) ?? []) card.createDiv({ cls: "wi-card-field", text: `${label}: ${text}` });
  const foot = card.createDiv({ cls: "wi-card-foot" });
  foot.createSpan({ cls: "wi-card-dates", text: start && end ? fmtRange(item) : fmtDate(start ? item.start : end ? item.end : null) });
  if (!item.note) noteButton(foot, item, ctx);
  menuButton(foot, item, ctx, columnMenu);
}

function columnHead(col: HTMLElement, status: Status, count: number): void {
  const head = col.createDiv({ cls: "wi-kanban-head" });
  head.createSpan({ cls: `wi-badge wi-badge-${statusKey(status)}`, text: statusLabel(status) });
  head.createSpan({ cls: "wi-kanban-count", text: String(count) });
}

/** O rascunho desta coluna, se aberto, e o "+ Adicionar". */
function drawAdd(el: HTMLElement, list: HTMLElement, col: HTMLElement, status: Status, lane: Lane, ctx: ViewContext): void {
  const { state } = ctx;
  const { types } = lane;
  const isHere = () => state.draft?.status === status && state.draft.lane === lane.key;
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
      state.draft = newDraft(ctx, types, { status, lane: lane.key, parent: lane.parent });
      const scroller = () => el.querySelector<HTMLElement>("[data-wi-scroll]");
      const { scrollLeft = 0, scrollTop = 0 } = scroller() ?? {};
      el.empty();
      renderKanban(el, ctx);
      scroller()?.scrollTo(scrollLeft, scrollTop);
    }
    focusDraft(el);
  });
}

function drawLane(el: HTMLElement, board: HTMLElement, lane: Lane, columns: Status[], ctx: ViewContext, lazy: LazyRows, heads: boolean): void {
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

  for (const status of columns) {
    const items = lane.rows.map((r) => r.item).filter((i) => i.status === status);
    if (!ctx.keepOrder) items.sort(siblingOrder);
    const col = board.createDiv({ cls: `wi-kanban-col wi-col-${status}`, attr: { "data-status": status } });
    if (heads) columnHead(col, status, items.length);
    const list = col.createDiv({ cls: "wi-kanban-list" });
    for (const item of items) {
      const card = list.createDiv({ cls: `wi-card wi-status-${statusKey(item.status)}`, attr: { draggable: "true", "data-id": item.id } });
      if (isOverdue(item, ctx.today)) card.addClass("wi-overdue");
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

    drawAdd(el, list, col, status, lane, ctx);

    col.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
      // soltar em outra faixa não muda o que põe o item na dele: o cartão voltaria
      if (lane.key !== undefined && !board.querySelector(".wi-dragging")) return;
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
}
