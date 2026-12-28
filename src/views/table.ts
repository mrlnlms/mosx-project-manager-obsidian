// Tabela editável (SPEC §6.2).
import type { Column } from "../blocks/config";
import { isOverdue } from "../model/query";
import { Notice, setIcon } from "obsidian";
import { STATUSES, type Item, type ItemType } from "../model/types";
import { ITEM_VIEW, editItem, moveItem } from "../ui/actions";
import { renderCategory, renderDepends } from "../ui/fields";
import {
  STATUS_LABEL,
  TYPE_LABEL,
  attachContextMenu,
  creatableTypes,
  emptyState,
  fmtRange,
  guard,
  noteButton,
  orphanMark,
  typeIcon,
  type Draft,
  type ViewContext,
} from "./shared";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft } from "./draft";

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
};

/**
 * Largura de cada coluna, em em. Fixa: calculada pelo conteúdo, mudaria a cada projeto aberto ou recolhido.
 * O título fica com a sobra; a medida dele é a mínima, abaixo da qual a tabela rola.
 */
const WIDTH: Record<Column, number> = {
  title: 16,
  type: 8.5,
  status: 8.5,
  start: 9.5,
  end: 9.5,
  tags: 10,
  path: 14,
  note: 4,
  parent: 12,
  depends: 14,
  category: 9,
};
/** Início e fim quando há reunião na tabela (data com hora). */
const DATETIME_WIDTH = 13.5;
const HANDLE_PX = 18;
const ACTIONS_PX = 48;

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
  // todas as linhas contam, também as recolhidas
  const hasTime = rows.some((x) => x.item.type === "meeting");
  const widthOf = (c: Column) => (hasTime && (c === "start" || c === "end") ? DATETIME_WIDTH : WIDTH[c]);
  const cols = table.createEl("colgroup");
  if (tree) cols.createEl("col").style.width = `${HANDLE_PX}px`;
  for (const c of config.columns) {
    const col = cols.createEl("col");
    if (c !== "title") col.style.width = `${widthOf(c)}em`;
  }
  cols.createEl("col").style.width = `${ACTIONS_PX}px`;
  table.style.minWidth = `calc(${config.columns.reduce((sum, c) => sum + widthOf(c), 0)}em + ${ACTIONS_PX + (tree ? HANDLE_PX : 0)}px)`;

  const head = table.createEl("thead").createEl("tr");
  if (tree) head.createEl("th", { cls: "wi-col-handle" });
  for (const c of config.columns) {
    const th = head.createEl("th", { cls: `wi-col-${c}` });
    if (c === "title" && tree) toggleAll(th.createDiv({ cls: "wi-title-cell" }), ctx, () => redraw());
    else th.setText(HEADER[c]);
  }
  head.createEl("th", { cls: "wi-col-actions" });

  const redraw = () => {
    const { scrollLeft } = wrap;
    el.empty();
    renderTable(el, ctx);
    const next = el.querySelector(".wi-table-wrap");
    if (next) next.scrollLeft = scrollLeft;
  };
  /** Abre a linha nova; se havia outra com nome, ela é gravada antes. */
  const open = (place: "first" | "last" | undefined, parent?: string) => {
    const cur = state.draft;
    if (!cur || cur.parent !== parent || cur.place !== place) {
      if (cur) saveDraft(ctx, cur);
      const inside = parent ?? ctx.rootId;
      if (inside) state.collapsed.delete(inside);
      state.draft = newDraft(ctx, creatableTypes(ctx, inside), { parent, place });
      redraw();
    }
    focusDraft(el);
  };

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
    attachContextMenu(tr, item, ctx);
    shown.push({ item, depth, tr });
  });

  const at = state.draft && draftPlace(state.draft, shown, ctx);
  if (state.draft && at) renderDraft(body, ctx, state.draft, at, minDepth, rows.length ? undefined : redraw);
  else {
    state.draft = null; // o filtro mudou, ou o item em que ela estava saiu da tela
    if (!rows.length) emptyState(el);
  }

  // o redesenho da tabela não refaz a barra: tira o botão anterior
  ctx.toolbar?.querySelector(".wi-add-top")?.remove();
  if (!creatableTypes(ctx).length) return;
  if (ctx.toolbar) addButton(ctx.toolbar, () => open("first")).addClass("wi-add-top");
  else if (rows.length) {
    const row = createDiv({ cls: "wi-add-row" });
    el.prepend(row);
    addButton(row, () => open("first"));
  }
  addButton(el.createDiv({ cls: "wi-add-row" }), () => open(undefined));
}

/** Cabeçalho do título, com o botão que abre tudo ou, se já está tudo aberto, recolhe tudo. */
function toggleAll(box: HTMLElement, { rows, state }: ViewContext, redraw: () => void): void {
  const parents = rows.filter((r, i) => i + 1 < rows.length && rows[i + 1].depth > r.depth).map((r) => r.item.id);
  const tog = box.createSpan({ cls: "wi-tree-toggle" });
  box.createSpan({ text: HEADER.title });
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
function draftPlace(draft: Draft, shown: Row[], ctx: ViewContext): DraftPlace | null {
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
    const tog = box.createSpan({ cls: "wi-tree-toggle" });
    if (toggle) {
      tog.addClass("clickable-icon");
      tog.setAttr("aria-label", toggle.collapsed ? "Expandir" : "Recolher");
      setIcon(tog, toggle.collapsed ? "chevron-right" : "chevron-down");
      tog.addEventListener("click", toggle.rerender);
    }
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
  const open = icons.createEl("button", { cls: "wi-icon-btn clickable-icon wi-open-panel", attr: { "aria-label": "Abrir no painel" } });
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
  field.addEventListener("blur", () => {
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
        if (next.id !== item.id && panel?.item === item.id) void editItem(ctx.plugin, next);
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
