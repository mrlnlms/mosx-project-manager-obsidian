// Kanban por status (SPEC §6.2).
import { setIcon, type Menu } from "obsidian";
import { isOverdue } from "../model/query";
import { siblingOrder } from "../model/tree";
import type { Item, Status } from "../model/types";
import {
  STATUS_LABEL,
  attachContextMenu,
  canCreateHere,
  fmtRange,
  guard,
  menuButton,
  newItemInput,
  noteButton,
  shortPath,
  titleText,
  typeIcon,
  type ViewContext,
} from "./shared";

const BASE_COLUMNS: Status[] = ["todo", "doing", "blocked", "done"];
const DRAG_TYPE = "application/x-wi-id";

export function kanbanColumns(ctx: ViewContext): Status[] {
  const { status } = ctx.config;
  const withCancelled = status ? status.includes("cancelled") : ctx.plugin.settings.showCancelled;
  const cols: Status[] = withCancelled ? [...BASE_COLUMNS, "cancelled"] : [...BASE_COLUMNS];
  // "Pausado" só ocupa espaço quando pedido no bloco ou quando há item pausado
  if (status?.includes("paused") || ctx.rows.some((r) => r.item.status === "paused")) cols.splice(cols.indexOf("done"), 0, "paused");
  return status ? cols.filter((c) => status.includes(c)) : cols;
}

export function renderKanban(el: HTMLElement, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const columns = kanbanColumns(ctx);
  const board = el.createDiv({ cls: "wi-kanban", attr: { "data-wi-scroll": "kanban" } });

  const moveTo = (item: Item, status: Status) => {
    if (item.status !== status) guard(() => store.update(item.id, { status }));
  };
  const columnMenu = (item: Item) => (menu: Menu) => {
    for (const c of columns) {
      if (c === item.status) continue;
      menu.addItem((m) => m.setTitle(`Mover para coluna: ${STATUS_LABEL[c]}`).setIcon("columns-3").onClick(() => moveTo(item, c)));
    }
    menu.addSeparator();
  };

  for (const status of columns) {
    const items = ctx.rows
      .map((r) => r.item)
      .filter((i) => i.status === status)
      .sort(siblingOrder);
    const col = board.createDiv({ cls: `wi-kanban-col wi-col-${status}`, attr: { "data-status": status } });
    const head = col.createDiv({ cls: "wi-kanban-head" });
    head.createSpan({ cls: `wi-badge wi-badge-${status}`, text: STATUS_LABEL[status] });
    head.createSpan({ cls: "wi-kanban-count", text: String(items.length) });
    const canCreate = canCreateHere(ctx);
    const add = head.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": `Novo item em ${STATUS_LABEL[status]}` } });
    setIcon(add, "plus");

    const list = col.createDiv({ cls: "wi-kanban-list" });
    for (const item of items) {
      const card = list.createDiv({ cls: `wi-card wi-status-${item.status}`, attr: { draggable: "true", "data-id": item.id } });
      if (isOverdue(item, ctx.today)) card.addClass("wi-overdue");
      const top = card.createDiv({ cls: "wi-card-top" });
      typeIcon(top, item.type);
      titleText(top, item, ctx, "wi-card-title");
      const path = shortPath(store.index, item);
      if (path) card.createDiv({ cls: "wi-card-path", text: path });
      const foot = card.createDiv({ cls: "wi-card-foot" });
      foot.createSpan({ cls: "wi-card-dates", text: fmtRange(item) });
      if (!item.note) noteButton(foot, item, ctx);
      menuButton(foot, item, ctx, columnMenu(item));
      attachContextMenu(card, item, ctx, columnMenu(item));
      card.addEventListener("dragstart", (e) => {
        e.dataTransfer?.setData(DRAG_TYPE, item.id);
        e.dataTransfer?.setData("text/plain", item.title);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
        card.addClass("wi-dragging");
      });
      card.addEventListener("dragend", () => card.removeClass("wi-dragging"));
    }

    if (!canCreate) add.remove();
    else {
      const input = newItemInput(col.createDiv({ cls: "wi-kanban-new" }), ctx, {
        key: `new:${status}`,
        status,
        placeholder: "+ Novo",
      });
      add.addEventListener("click", () => input.focus());
    }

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
}
