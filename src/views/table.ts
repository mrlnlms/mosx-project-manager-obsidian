// Tabela editável (SPEC §6.2).
import type { Column } from "../blocks/config";
import { isOverdue } from "../model/query";
import { Notice, setIcon } from "obsidian";
import { STATUSES, type Item, type ItemType } from "../model/types";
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

/** Recuo por nível na coluna de título (igual à árvore). */
const INDENT_EM = 1.25;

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

interface Row {
  item: Item;
  depth: number;
  tr: HTMLTableRowElement;
}

export function renderTable(el: HTMLElement, ctx: ViewContext): void {
  const { config, rows, state } = ctx;
  const tree = config.sort === "tree";
  const wrap = el.createDiv({ cls: "wi-table-wrap" });
  const table = wrap.createEl("table", { cls: "wi-table" });
  const head = table.createEl("thead").createEl("tr");
  if (tree) head.createEl("th", { cls: "wi-col-handle" });
  for (const c of config.columns) head.createEl("th", { text: HEADER[c], cls: `wi-col-${c}` });
  head.createEl("th", { cls: "wi-col-actions" });

  const body = table.createEl("tbody");
  const minDepth = rows.reduce((m, r) => Math.min(m, r.depth), Infinity);
  const shown: Row[] = [];
  let hideBelow = Infinity;

  rows.forEach(({ item, depth }, i) => {
    if (depth > hideBelow) return;
    hideBelow = Infinity;
    const hasKids = tree && i + 1 < rows.length && rows[i + 1].depth > depth;
    const collapsed = hasKids && state.collapsed.has(item.id);
    if (collapsed) hideBelow = depth;

    const tr = body.createEl("tr", { cls: `wi-row wi-status-${item.status}`, attr: { "data-id": item.id } });
    if (isOverdue(item, ctx.today)) tr.addClass("wi-overdue");
    if (tree) {
      const cell = tr.createEl("td", { cls: "wi-col-handle" });
      // sem aria-label: o tooltip do Obsidian ficaria por cima da linha durante o arraste
      setIcon(cell.createSpan({ cls: "wi-drag-handle" }), "grip-vertical");
      cell.addEventListener("pointerdown", (e) => startRowDrag(e, item, shown, wrap, ctx, minDepth));
    }
    for (const col of config.columns) {
      const td = tr.createEl("td", { cls: `wi-col-${col}` });
      if (col === "title" && tree) {
        renderTitle(td, item, ctx, depth - minDepth, hasKids ? { collapsed, rerender: () => {
          if (state.collapsed.has(item.id)) state.collapsed.delete(item.id);
          else state.collapsed.add(item.id);
          el.empty();
          renderTable(el, ctx);
        } } : null);
      } else if (col === "title") renderTitle(td, item, ctx, 0, null);
      else renderCell(td, col, item, ctx);
    }
    menuButton(tr.createEl("td", { cls: "wi-col-actions" }), item, ctx);
    attachContextMenu(tr, item, ctx);
    shown.push({ item, depth, tr });
  });

  if (!rows.length) emptyState(el);
  newItemInput(el.createDiv({ cls: "wi-new-row" }), ctx, { key: "new" });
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
    const tog = box.createSpan({ cls: "wi-tree-toggle" });
    if (toggle) {
      tog.addClass("clickable-icon");
      tog.setAttr("aria-label", toggle.collapsed ? "Expandir" : "Recolher");
      setIcon(tog, toggle.collapsed ? "chevron-right" : "chevron-down");
      tog.addEventListener("click", toggle.rerender);
    }
  }
  typeIcon(box, item.type);
  const input = box.createEl("input", {
    type: "text",
    cls: "wi-cell-input wi-title-input",
    value: item.title,
    attr: { "data-wi-key": `title:${item.id}` },
  });
  const saveTitle = (): boolean => {
    const v = input.value.trim();
    if (v === item.title) return true;
    if (guard(() => store.update(item.id, { title: v }))) return true;
    input.value = item.title;
    return false;
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) input.blur();
    else if (e.key === "Escape") {
      input.value = item.title;
      input.blur();
    } else if (e.key === "Tab" && ctx.config.sort === "tree") {
      e.preventDefault();
      if (!saveTitle()) return;
      input.dataset.wiRerender = "1";
      window.setTimeout(() => delete input.dataset.wiRerender, 300);
      if (e.shiftKey) outdent(item, ctx);
      else indent1(item, ctx);
    }
  });
  input.addEventListener("change", () => void saveTitle());
  orphanMark(box, store.index, item);
  noteButton(box, item, ctx);
}

/** Tab: vira o último filho do irmão de cima. */
function indent1(item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const sibs = store.children(item.parent_id);
  const i = sibs.findIndex((s) => s.id === item.id);
  if (i <= 0) return;
  const parent = sibs[i - 1];
  guard(() => store.reorder(item.id, parent.id, store.children(parent.id).length));
}

/** Shift+Tab: sobe um nível, logo abaixo do antigo pai. Não sai do escopo do bloco. */
function outdent(item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const parent = item.parent_id ? store.get(item.parent_id) : undefined;
  if (!parent || parent.id === ctx.rootId) return;
  const at = store.children(parent.parent_id).findIndex((s) => s.id === parent.id) + 1;
  guard(() => store.reorder(item.id, parent.parent_id, at));
}

/**
 * Arrastar pela alça: a altura escolhe entre quais linhas cai; o deslocamento horizontal
 * escolhe o recuo (dentro de qual item fica), limitado pelas linhas vizinhas.
 */
function startRowDrag(down: PointerEvent, item: Item, shown: Row[], wrap: HTMLElement, ctx: ViewContext, baseDepth: number): void {
  if (down.button !== 0) return;
  down.preventDefault();
  const store = ctx.plugin.store;
  const index = store.index;
  const handle = down.currentTarget as HTMLElement;
  const block = wrap.closest(".wi-block");
  const from = shown.findIndex((r) => r.item.id === item.id);
  if (from < 0) return;
  const self = shown[from];
  let to = from + 1;
  while (to < shown.length && shown[to].depth > self.depth) to++;
  const moving = shown.slice(from, to);
  const others = [...shown.slice(0, from), ...shown.slice(to)];
  const indentPx = parseFloat(getComputedStyle(self.tr).fontSize) * INDENT_EM;
  const titleCell = self.tr.querySelector<HTMLElement>(".wi-col-title") ?? self.tr;
  const line = wrap.createDiv({ cls: "wi-drop-line" });
  line.hide();
  let target: { parent: string | null; index: number; ok: boolean } | null = null;
  let started = false;
  handle.setPointerCapture(down.pointerId);

  const onMove = (e: PointerEvent) => {
    if (!started) {
      if (Math.abs(e.clientY - down.clientY) < 3 && Math.abs(e.clientX - down.clientX) < 3) return;
      started = true;
      block?.addClass("wi-drag-active");
      for (const r of moving) r.tr.addClass("wi-row-dragging");
    }
    let g = 0;
    while (g < others.length) {
      const b = others[g].tr.getBoundingClientRect();
      if (e.clientY < b.top + b.height / 2) break;
      g++;
    }
    const prev = others[g - 1];
    const next = others[g];
    const maxD = prev ? prev.depth + 1 : baseDepth;
    const minD = Math.min(maxD, next ? next.depth : baseDepth);
    const d = Math.max(minD, Math.min(maxD, self.depth + Math.round((e.clientX - down.clientX) / indentPx)));

    let parent: string | null;
    let at: number;
    if (prev && d === prev.depth + 1) {
      parent = prev.item.id;
      at = 0;
    } else if (prev) {
      let anchor = prev.item;
      for (let k = prev.depth; k > d; k--) anchor = (anchor.parent_id && index.get(anchor.parent_id)) || anchor;
      parent = anchor.parent_id;
      at = index.children(parent).filter((s) => s.id !== item.id).findIndex((s) => s.id === anchor.id) + 1;
    } else {
      parent = next ? next.item.parent_id : item.parent_id;
      at = 0;
    }
    const ok = parent === item.parent_id || index.canMove(item.id, parent).ok;
    target = { parent, index: at, ok };

    const w = wrap.getBoundingClientRect();
    const y = prev ? prev.tr.getBoundingClientRect().bottom : (next?.tr.getBoundingClientRect().top ?? w.top);
    const left = titleCell.getBoundingClientRect().left - w.left + (d - baseDepth) * indentPx + 4;
    line.show();
    line.toggleClass("wi-drop-invalid", !ok);
    line.style.top = `${y - w.top + wrap.scrollTop - 1}px`;
    line.style.left = `${left + wrap.scrollLeft}px`;
    line.style.width = `${Math.max(40, w.width - left - 8)}px`;
  };
  const finish = (e: PointerEvent) => {
    handle.removeEventListener("pointermove", onMove);
    handle.removeEventListener("pointerup", finish);
    handle.removeEventListener("pointercancel", finish);
    line.remove();
    for (const r of moving) r.tr.removeClass("wi-row-dragging");
    block?.removeClass("wi-drag-active");
    if (!started || e.type !== "pointerup" || !target) return;
    if (!target.ok) {
      const why = index.canMove(item.id, target.parent);
      new Notice(why.ok ? "Não dá para mover aqui." : why.reason);
      return;
    }
    const sameSpot = target.parent === item.parent_id && index.children(item.parent_id).findIndex((s) => s.id === item.id) === target.index;
    if (sameSpot) return;
    const { parent, index: at } = target;
    guard(() => store.reorder(item.id, parent, at));
  };
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
}

function renderCell(td: HTMLElement, col: Column, item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  switch (col) {
    case "title":
      return;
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
    case "type": {
      const choices = store.index.typeChoices(item.id);
      if (choices.length < 2) {
        td.setText(TYPE_LABEL[item.type]);
        return;
      }
      const sel = td.createEl("select", { cls: "wi-cell-input dropdown wi-type-select" });
      for (const t of choices) sel.createEl("option", { value: t, text: TYPE_LABEL[t] });
      sel.value = item.type;
      sel.addEventListener("change", () => {
        if (!guard(() => store.changeType(item.id, sel.value as ItemType))) sel.value = item.type;
      });
      return;
    }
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
