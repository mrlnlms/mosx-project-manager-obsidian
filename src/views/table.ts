// Tabela editável (SPEC §6.2).
import type { Column } from "../blocks/config";
import { isOverdue } from "../model/query";
import { Notice, setIcon } from "obsidian";
import { STATUSES, type Item, type ItemType } from "../model/types";
import { QuickEditModal } from "../ui/quick-edit";
import { moveItem, openNote, setArchived } from "../ui/actions";
import { renderCategory, renderDepends, renderNoteLink } from "../ui/fields";
import {
  STATUS_LABEL,
  TYPE_LABEL,
  attachContextMenu,
  creatableTypes,
  createHere,
  emptyState,
  fmtRange,
  guard,
  menuButton,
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
  category: "Categoria",
  archived: "Situação",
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
    const actions = tr.createEl("td", { cls: "wi-col-actions" }).createDiv({ cls: "wi-row-actions" });
    const edit = actions.createEl("button", { cls: "wi-icon-btn clickable-icon wi-edit-btn", attr: { "aria-label": "Editar" } });
    setIcon(edit, "pencil");
    edit.addEventListener("click", () => new QuickEditModal(ctx.plugin, item).open());
    menuButton(actions, item, ctx);
    attachContextMenu(tr, item, ctx);
    shown.push({ item, depth, tr });
  });

  const types = creatableTypes(ctx);
  if (state.draft && !types.includes(state.draft.type)) state.draft = null; // o filtro mudou
  const redraw = () => {
    el.empty();
    renderTable(el, ctx);
  };
  if (state.draft) renderDraft(body, ctx, types, redraw);
  else if (!rows.length) emptyState(el);
  if (!types.length) return;
  const add = el.createDiv({ cls: "wi-add-row" }).createEl("button", { cls: "wi-add-btn", text: "+ Adicionar" });
  // o clique não tira o foco da linha aberta: ela seria gravada e fechada antes do clique chegar
  add.addEventListener("mousedown", (e) => e.preventDefault());
  add.addEventListener("click", () => {
    if (!state.draft) {
      const { new_type } = config;
      state.draft = { type: types.includes(new_type) ? new_type : types[0], title: "" };
      redraw();
    }
    const input = el.querySelector<HTMLElement>(".wi-draft-title");
    input?.focus();
    input?.closest("tr")?.scrollIntoView({ block: "nearest" });
  });
}

/**
 * Linha nova, ainda não gravada: nome e tipo. Enter grava e deixa outra linha aberta;
 * sair da linha grava o que tem nome; Esc descarta.
 */
function renderDraft(body: HTMLElement, ctx: ViewContext, types: ItemType[], redraw: () => void): void {
  const { config, state } = ctx;
  const draft = state.draft;
  if (!draft) return;
  const tr = body.createEl("tr", { cls: "wi-row wi-draft" });
  if (config.sort === "tree") tr.createEl("td", { cls: "wi-col-handle" });

  const typeSelect = (parent: HTMLElement) => {
    const sel = parent.createEl("select", { cls: "wi-cell-input dropdown wi-type-select", attr: { "aria-label": "Tipo" } });
    for (const t of types) sel.createEl("option", { value: t, text: TYPE_LABEL[t] });
    sel.value = draft.type;
    sel.addEventListener("change", () => {
      draft.type = sel.value as ItemType;
      input?.focus();
    });
  };
  let input: HTMLInputElement | null = null;
  const titleCell = (td: HTMLElement) => {
    const box = td.createDiv({ cls: "wi-title-cell" });
    if (config.sort === "tree") box.createSpan({ cls: "wi-tree-toggle" });
    if (!config.columns.includes("type")) typeSelect(box);
    input = box.createEl("input", {
      type: "text",
      cls: "wi-new-input wi-draft-title",
      value: draft.title,
      attr: { placeholder: "Nome", "data-wi-key": "draft" },
    });
  };
  for (const col of config.columns) {
    const td = tr.createEl("td", { cls: `wi-col-${col}` });
    if (col === "title") titleCell(td);
    else if (col === "type") typeSelect(td);
  }
  const last = tr.createEl("td", { cls: "wi-col-actions" });
  // bloco sem a coluna de título: o nome precisa de algum lugar
  if (!config.columns.includes("title")) titleCell(last);

  const field = input as HTMLInputElement | null;
  if (!field) return;
  const save = (): boolean => {
    const title = field.value.trim();
    if (!title || !createHere(ctx, draft.type, title)) return false;
    draft.title = "";
    field.value = "";
    return true;
  };
  const close = () => {
    state.draft = null;
    redraw();
  };
  field.addEventListener("input", () => (draft.title = field.value));
  field.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      save();
    }
  });
  tr.addEventListener("focusout", () => {
    // depois do ciclo: saber para onde o foco foi e se a linha não saiu por um redesenho
    window.setTimeout(() => {
      if (!tr.isConnected || state.draft !== draft || tr.contains(tr.ownerDocument.activeElement)) return;
      if (field.value.trim() && !save()) return; // recusado: a linha continua aberta com o texto
      close();
    }, 0);
  });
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
  // com a coluna Nota, o ícone aqui repetiria a mesma ação
  if (!ctx.config.columns.includes("note")) noteButton(box, item, ctx);
}

/** Aviso quando a regra de tipo converteu o item ao mover. */
function moved(r: { item: Item; converted: boolean } | undefined): void {
  if (r?.converted) new Notice(`"${r.item.title}" virou tarefa: atividade só fica direto dentro de projeto.`);
}

/** Tab: vira o último filho do irmão de cima. */
function indent1(item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const sibs = store.children(item.parent_id);
  const i = sibs.findIndex((s) => s.id === item.id);
  if (i <= 0) return;
  const parent = sibs[i - 1];
  moved(guard(() => store.reorder(item.id, parent.id, store.children(parent.id).length)));
}

/** Shift+Tab: sobe um nível, logo abaixo do antigo pai. Não sai do escopo do bloco. */
function outdent(item: Item, ctx: ViewContext): void {
  const store = ctx.plugin.store;
  const parent = item.parent_id ? store.get(item.parent_id) : undefined;
  if (!parent || parent.id === ctx.rootId) return;
  const at = store.children(parent.parent_id).findIndex((s) => s.id === parent.id) + 1;
  moved(guard(() => store.reorder(item.id, parent.parent_id, at)));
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

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Arrastar pela alça. Sobre o meio de uma linha: entra nela (vira o último filho).
 * Entre linhas: a altura escolhe a posição e o deslocamento horizontal escolhe o recuo,
 * limitado pelas linhas vizinhas.
 */
function startRowDrag(down: PointerEvent, item: Item, shown: Row[], wrap: HTMLElement, ctx: ViewContext, baseDepth: number): void {
  if (down.button !== 0) return;
  down.preventDefault();
  const store = ctx.plugin.store;
  const index = store.index;
  const handle = down.currentTarget as HTMLElement;
  const doc = handle.ownerDocument;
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
  const scroller = scrollParent(wrap);
  const canGo = (parent: string | null) =>
    parent === item.parent_id || index.canMove(item.id, parent).ok || (item.type === "activity" && index.canMove(item.id, parent, "task").ok);

  const line = wrap.createDiv({ cls: "wi-drop-line" });
  line.hide();
  let ghost: HTMLElement | null = null;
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
        target = { parent, index: index.children(parent).filter((s) => s.id !== item.id).length, ok };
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
      at = next ? index.children(parent).filter((s) => s.id !== item.id).findIndex((s) => s.id === next.item.id) : 0;
    }
    const ok = canGo(parent);
    target = { parent, index: Math.max(0, at), ok };

    const w = wrap.getBoundingClientRect();
    const top = prev ? prev.tr.getBoundingClientRect().bottom : (next?.tr.getBoundingClientRect().top ?? w.top);
    const left = titleCell.getBoundingClientRect().left - w.left + (d - baseDepth) * indentPx + 4;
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
      if (moving.length > 1) ghost.createSpan({ cls: "wi-drag-ghost-count", text: `+${moving.length - 1}` });
    }
    if (ghost) {
      ghost.style.left = `${e.clientX + 14}px`;
      ghost.style.top = `${e.clientY + 10}px`;
    }
    locate(e);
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
    const t = target;
    if (!started || e.type !== "pointerup" || !t) return;
    if (!t.ok) {
      const why = index.canMove(item.id, t.parent);
      new Notice(why.ok ? "Não dá para mover aqui." : why.reason);
      return;
    }
    const sameSpot = t.parent === item.parent_id && index.children(item.parent_id).findIndex((s) => s.id === item.id) === t.index;
    if (sameSpot) return;
    moved(guard(() => store.reorder(item.id, t.parent, t.index)));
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
        const next = guard(() => store.changeType(item.id, sel.value as ItemType));
        if (!next) sel.value = item.type;
        else if (next.type === "meeting") new Notice(`"${next.title}" virou reunião: ${fmtRange(next)}. Ajuste o horário nas colunas de data.`);
      });
      return;
    }
    case "path":
      td.addClass("wi-muted");
      td.setText(store.index.pathOf(item.id).text);
      td.title = store.index.pathOf(item.id).text;
      return;
    case "note":
      renderNoteLink(td, item, ctx.plugin);
      return;
    case "archived": {
      if (item.type !== "project") {
        td.addClass("wi-muted");
        if (store.index.projectOf(item.id)) td.setText(store.index.isArchived(item.id) ? "Arquivado" : "Ativo");
        return;
      }
      const sel = td.createEl("select", { cls: "wi-cell-input dropdown" });
      sel.createEl("option", { value: "active", text: "Ativo" });
      sel.createEl("option", { value: "archived", text: "Arquivado" });
      sel.value = item.archived ? "archived" : "active";
      sel.addEventListener("change", () => setArchived(ctx.plugin, item, sel.value === "archived"));
      return;
    }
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
      const p = item.parent_id ? store.get(item.parent_id) : undefined;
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
