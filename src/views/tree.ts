// Árvore com expandir/recolher (SPEC §6.2).
import { setIcon } from "obsidian";
import { isOverdue } from "../model/query";
import { addChild } from "../ui/actions";
import {
  attachContextMenu,
  creatableTypes,
  childType,
  emptyState,
  fmtRange,
  guard,
  menuButton,
  noteButton,
  orphanMark,
  statusBadge,
  titleText,
  typeIcon,
  type ViewContext,
} from "./shared";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft } from "./draft";

export function renderTree(el: HTMLElement, ctx: ViewContext): void {
  const { rows, plugin, state } = ctx;
  const store = plugin.store;
  const list = el.createDiv({ cls: "wi-tree" });
  const minDepth = rows.reduce((m, r) => Math.min(m, r.depth), Infinity);
  let hideBelow = Infinity;

  rows.forEach(({ item, depth }, i) => {
    if (depth > hideBelow) return;
    hideBelow = Infinity;
    const hasKids = i + 1 < rows.length && rows[i + 1].depth > depth;
    const collapsed = state.collapsed.has(item.id);
    if (hasKids && collapsed) hideBelow = depth;

    const row = list.createDiv({ cls: `wi-tree-row wi-status-${item.status}`, attr: { "data-id": item.id } });
    if (isOverdue(item, ctx.today)) row.addClass("wi-overdue");
    row.style.paddingInlineStart = `${(depth - minDepth) * 1.25}em`;

    const tog = row.createSpan({ cls: "wi-tree-toggle" });
    if (hasKids) {
      tog.addClass("clickable-icon");
      tog.setAttr("aria-label", collapsed ? "Expandir" : "Recolher");
      setIcon(tog, collapsed ? "chevron-right" : "chevron-down");
      tog.addEventListener("click", () => {
        if (state.collapsed.has(item.id)) state.collapsed.delete(item.id);
        else state.collapsed.add(item.id);
        el.empty();
        renderTree(el, ctx);
      });
    }

    const cb = row.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox wi-tree-check" });
    cb.checked = item.status === "done";
    cb.addEventListener("change", () => {
      const next = cb.checked ? "done" : "todo";
      if (!guard(() => store.update(item.id, { status: next }))) cb.checked = !cb.checked;
    });

    typeIcon(row, item.type);
    titleText(row, item, ctx, "wi-tree-title");
    orphanMark(row, store.index, item);
    statusBadge(row, item.status);
    const dates = fmtRange(item);
    if (dates) row.createSpan({ cls: "wi-tree-dates", text: dates });

    const actions = row.createSpan({ cls: "wi-tree-actions" });
    const add = actions.createEl("button", { cls: "wi-icon-btn clickable-icon wi-add-child", attr: { "aria-label": "+ filho" } });
    setIcon(add, "plus");
    add.addEventListener("click", () => addChild(plugin, item, childType(store.index, item.id, ctx.config.new_type)));
    if (!item.note) noteButton(actions, item, ctx);
    menuButton(actions, item, ctx);
    attachContextMenu(row, item, ctx);
  });

  const types = creatableTypes(ctx);
  if (state.draft && !types.includes(state.draft.type)) state.draft = null;
  const redraw = () => {
    el.empty();
    renderTree(el, ctx);
  };
  if (state.draft) {
    const row = list.createDiv({ cls: "wi-tree-row wi-draft" });
    row.createSpan({ cls: "wi-tree-toggle" });
    const type = draftType(row, state.draft, types);
    bindDraft(row, draftTitle(row, state.draft), type, ctx, rows.length ? undefined : redraw);
  } else if (!rows.length) emptyState(el);
  if (types.length)
    addButton(el.createDiv({ cls: "wi-add-row" }), () => {
      if (!state.draft) {
        state.draft = newDraft(ctx, types);
        redraw();
      }
      focusDraft(el);
    });
}
