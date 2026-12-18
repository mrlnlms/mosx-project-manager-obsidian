// Tabela editável (SPEC §6.2).
import type { Column } from "../blocks/config";
import { isOverdue } from "../model/query";
import { STATUSES, type Item } from "../model/types";
import { openNote } from "../ui/actions";
import { renderDepends } from "../ui/fields";
import {
  STATUS_LABEL,
  TYPE_LABEL,
  attachContextMenu,
  emptyState,
  guard,
  menuButton,
  newItemInput,
  noteButton,
  orphanMark,
  typeIcon,
  type ViewContext,
} from "./shared";

const HEADER: Record<Column, string> = {
  title: "Título",
  type: "Tipo",
  status: "Status",
  start: "Início",
  end: "Fim",
  tags: "Tags",
  path: "Caminho",
  note: "Nota",
  parent: "Pai",
  depends: "Depende de",
};

export function renderTable(el: HTMLElement, ctx: ViewContext): void {
  const { config, rows } = ctx;
  const wrap = el.createDiv({ cls: "wi-table-wrap" });
  const table = wrap.createEl("table", { cls: "wi-table" });
  const head = table.createEl("thead").createEl("tr");
  for (const c of config.columns) head.createEl("th", { text: HEADER[c], cls: `wi-col-${c}` });
  head.createEl("th", { cls: "wi-col-actions" });

  const body = table.createEl("tbody");
  const tree = config.sort === "tree";
  const minDepth = rows.reduce((m, r) => Math.min(m, r.depth), Infinity);

  for (const { item, depth } of rows) {
    const tr = body.createEl("tr", { cls: `wi-row wi-status-${item.status}`, attr: { "data-id": item.id } });
    if (isOverdue(item, ctx.today)) tr.addClass("wi-overdue");
    for (const col of config.columns) {
      const td = tr.createEl("td", { cls: `wi-col-${col}` });
      renderCell(td, col, item, ctx, tree ? depth - minDepth : 0);
    }
    menuButton(tr.createEl("td", { cls: "wi-col-actions" }), item, ctx);
    attachContextMenu(tr, item, ctx);
  }

  if (!rows.length) emptyState(el);
  newItemInput(el.createDiv({ cls: "wi-new-row" }), ctx, { key: "new" });
}

function renderCell(td: HTMLElement, col: Column, item: Item, ctx: ViewContext, indent: number): void {
  const store = ctx.plugin.store;
  switch (col) {
    case "title": {
      const box = td.createDiv({ cls: "wi-title-cell" });
      if (indent > 0) box.style.paddingInlineStart = `${indent * 1.25}em`;
      typeIcon(box, item.type);
      const input = box.createEl("input", { type: "text", cls: "wi-cell-input wi-title-input", value: item.title });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) input.blur();
        else if (e.key === "Escape") {
          input.value = item.title;
          input.blur();
        }
      });
      input.addEventListener("change", () => {
        const v = input.value.trim();
        if (v === item.title) return;
        if (!guard(() => store.update(item.id, { title: v }))) input.value = item.title;
      });
      orphanMark(box, store.index, item);
      noteButton(box, item, ctx);
      return;
    }
    case "status": {
      const sel = td.createEl("select", { cls: "wi-cell-input dropdown wi-status-select" });
      for (const s of STATUSES) sel.createEl("option", { value: s, text: STATUS_LABEL[s] });
      sel.value = item.status;
      sel.addEventListener("change", () => {
        if (!guard(() => store.update(item.id, { status: sel.value as Item["status"] }))) sel.value = item.status;
      });
      return;
    }
    case "start":
    case "end": {
      const input = td.createEl("input", {
        type: item.type === "meeting" ? "datetime-local" : "date",
        cls: "wi-cell-input wi-date-input",
      });
      input.value = item[col] ?? "";
      input.addEventListener("change", () => {
        const v = input.value || null;
        if (v === item[col]) return;
        if (!guard(() => store.update(item.id, { [col]: v }))) input.value = item[col] ?? "";
      });
      return;
    }
    case "tags": {
      const text = item.tags.join(", ");
      const input = td.createEl("input", { type: "text", cls: "wi-cell-input wi-tags-input", value: text, attr: { placeholder: "—" } });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) input.blur();
      });
      input.addEventListener("change", () => {
        const tags = input.value
          .split(",")
          .map((t) => t.trim().replace(/^#/, ""))
          .filter(Boolean);
        if (tags.join(", ") === text) return;
        if (!guard(() => store.update(item.id, { tags }))) input.value = text;
      });
      return;
    }
    case "type":
      td.setText(TYPE_LABEL[item.type]);
      return;
    case "path":
      td.addClass("wi-muted");
      td.setText(store.index.pathOf(item.id).text);
      td.title = store.index.pathOf(item.id).text;
      return;
    case "note":
      if (item.note) {
        const a = td.createEl("a", { cls: "wi-note-link", text: item.note.split("/").pop()?.replace(/\.md$/, "") ?? item.note });
        a.addEventListener("click", (e) => {
          e.preventDefault();
          void openNote(ctx.plugin, item);
        });
      }
      return;
    case "depends":
      renderDepends(td, item, ctx.plugin);
      return;
    case "parent": {
      const p = item.parent_id ? store.get(item.parent_id) : undefined;
      td.addClass("wi-muted");
      td.setText(p?.title ?? "");
      return;
    }
  }
}
