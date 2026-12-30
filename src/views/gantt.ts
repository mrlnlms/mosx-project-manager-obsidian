// Gantt, com arrastar datas e desenhar dependências.
import { setIcon } from "obsidian";
import type { Zoom } from "../blocks/config";
import { axisDates, dependencyConflict, dragDates, drawnDates, ganttSpan, withMargin, type DragMode } from "../model/calendar";
import { addDays, diffDays, parseDate } from "../model/dates";
import { planOf, planParts, slackDays } from "../model/plan";
import { keepOrder, rememberOrder } from "../model/query";
import { slotDays } from "../model/slots";
import type { Inside } from "../model/tree";
import type { Item, ItemType } from "../model/types";
import { editItem } from "../ui/actions";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft, toolbarButton } from "./draft";
import { barColor, creatableTypes, emptyState, fmtDate, fmtRange, guard, treeToggle, typeIcon, type Draft, type ViewContext, statusKey, statusLabel } from "./shared";
import { LazyRows } from "./lazy";
import { mark as markBar, markable } from "./mark";
import { INDENT_EM, startRowDrag, toggleAll, type DragRow } from "./table";
import { newMenu } from "../ui/menu";

const PX_PER_DAY: Record<Zoom, number> = { day: 28, week: 10, month: 3.5 };
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Altura de cada linha (igual ao CSS .wi-gantt-row). */
const ROW_H = 24;
const rowHeight = (ctx: ViewContext) => ctx.nameColumn?.rowHeight ?? ROW_H;
const DRAG_THRESHOLD = 3;
/** Largura da coluna de nomes, em em (igual ao CSS --wi-gantt-label). */
const LABEL_EM = 18;
/** Distância da bolinha de dependência até o fim da barra. */
const LINK_GAP = 12;

export const undatedLabel = ({ undated }: Inside) => `${undated} sem data`;

interface GanttRow {
  item: Item;
  depth: number;
  span: ReturnType<typeof ganttSpan>;
  /** Recolhido ou aberto; null = nada dentro. */
  collapsed: boolean | null;
}

interface Geometry {
  from: string;
  px: number;
  x: (day: string) => number;
}

/** O período desenhado e a escala. */
export interface TimeRange extends Geometry {
  to: string;
  width: number;
}

/** Uma linha à vista, com o centro dela em px. */
export interface PlacedRow {
  item: Item;
  span: ReturnType<typeof ganttSpan>;
  y: number;
}

/** Os trechos do eixo que as linhas ocupam: as datas de cada item e o planejado dentro dele. */
export function rowSpans(items: Item[], { plugin }: ViewContext): ReturnType<typeof ganttSpan>[] {
  return items.flatMap((i) => {
    const plan = planOf(plugin.store.index, i);
    return [ganttSpan(i), ...slotDays(i).map((d) => ({ shape: "bar" as const, ...d })), ...(plan?.start ? [{ shape: "bar" as const, from: plan.start, to: plan.end }] : [])];
  });
}

/** Do primeiro ao último dia dos itens, com folga; `room` é a largura que o eixo ao menos preenche. */
export function timeRange(spans: ReturnType<typeof ganttSpan>[], today: string, zoom: Zoom, room: number): TimeRange {
  const px = PX_PER_DAY[zoom];
  const dates = axisDates(spans.flatMap((s) => (s.from && s.to ? [s.from, s.to] : [])), today);
  // para marcar datas é preciso ter o hoje à mão
  if (!dates.length || spans.some((s) => s.shape === "none")) dates.push(today);
  dates.sort();
  const { from, to } = withMargin(dates[0], dates[dates.length - 1], zoom);
  // completa o painel: sobra espaço para marcar períodos à frente
  const days = Math.max(diffDays(from, to) + 1, Math.floor(room / px));
  return { from, to: addDays(from, days - 1), px, width: Math.max(Math.round(days * px), Math.floor(room)), x: (day) => diffDays(from, day) * px };
}

export function drawAxis(track: HTMLElement, range: TimeRange, zoom: Zoom): void {
  for (const tick of ticks(range.from, range.to, zoom)) track.createDiv({ cls: "wi-gantt-tick", text: tick.label }).style.left = `${range.x(tick.day)}px`;
}

export function drawToday(body: HTMLElement, today: string, range: TimeRange): void {
  if (today < range.from || today > range.to) return;
  const line = body.createDiv({ cls: "wi-gantt-today", attr: { "data-day": today, "aria-label": "Hoje" } });
  line.style.left = `calc(var(--wi-gantt-label) + ${range.x(today) + range.px / 2}px)`;
}

export function renderGantt(el: HTMLElement, ctx: ViewContext): void {
  const { state } = ctx;
  const { show_undated: showUndated } = ctx.config;
  const kept = keepOrder(ctx.rows, state.ganttOrder);
  rememberOrder(kept, state.ganttOrder);
  const minDepth = kept.reduce((m, r) => Math.min(m, r.depth), Infinity);
  const all: GanttRow[] = kept.map((r) => ({ item: r.item, depth: r.depth - minDepth, span: ganttSpan(r.item), collapsed: null }));
  const dated = all.filter((r) => r.span.shape !== "none" || slotDays(r.item).length || state.filtered.fresh.has(r.item.id));
  const rows = showUndated ? all : dated;
  const hidden = all.length - rows.length;

  // pelo parentesco, não pelo recuo: com os sem data ocultos, a linha seguinte pode ser de outro pai
  const { index } = ctx.plugin.store;
  const visible: GanttRow[] = [];
  const parents: string[] = [];
  let closed: string | null = null;
  rows.forEach((r, i) => {
    const { id } = r.item;
    const isParent = i + 1 < rows.length && index.isDescendant(rows[i + 1].item.id, id);
    if (isParent) parents.push(id);
    if (closed && index.isDescendant(id, closed)) return;
    const collapsed = isParent ? state.collapsed.has(id) : null;
    closed = collapsed ? id : null;
    visible.push({ ...r, collapsed });
  });

  // o item novo nasce sem data: com esses ocultos, sumiria ao ser gravado
  const types = showUndated ? creatableTypes(ctx) : [];
  if (state.draft && !types.includes(state.draft.type)) state.draft = null;
  const redraw = () => {
    const old = el.querySelector<HTMLElement>(".wi-gantt");
    const left = old && old.scrollLeft + Number(old.dataset.wiOrigin);
    const top = old?.scrollTop ?? 0;
    el.empty();
    renderGantt(el, ctx);
    const next = el.querySelector<HTMLElement>(".wi-gantt");
    if (next && left !== null) next.scrollLeft = left - Number(next.dataset.wiOrigin);
    if (next) next.scrollTop = top;
  };
  const open = (place?: "first") => {
    if (!state.draft || state.draft.place !== place) {
      if (state.draft) saveDraft(ctx, state.draft);
      state.draft = newDraft(ctx, types, { place });
      redraw();
    }
    focusDraft(el);
  };
  const inBar = toolbarButton(ctx, types.length ? () => open("first") : null);
  if (types.length && !inBar && rows.length) addButton(el.createDiv({ cls: "wi-add-row" }), () => open("first"));

  if (hidden) el.createDiv({ cls: "wi-muted wi-gantt-note", text: `${hidden} sem data (ocultos).` });
  if (rows.length || state.draft) drawChart(el, { rows: visible, all: rows, parents }, ctx, types, redraw);
  else if (!hidden) emptyState(el);
  if (types.length) (ctx.nameColumn?.addButton ?? addButton)(el.createDiv({ cls: "wi-add-row" }), () => open());
}

interface ChartRows {
  /** O que aparece. */
  rows: GanttRow[];
  /** Com o que está recolhido: o eixo não muda ao abrir e recolher. */
  all: GanttRow[];
  parents: string[];
}

function drawChart(el: HTMLElement, { rows, all, parents }: ChartRows, ctx: ViewContext, types: ItemType[], redraw: () => void): void {
  const onDraftClose = rows.length ? undefined : redraw;
  const { zoom } = ctx.config;
  const { draft } = ctx.state;
  const { nameColumn } = ctx;
  const labelWidth = nameColumn?.width ?? LABEL_EM * parseFloat(getComputedStyle(el).fontSize || "13");
  const room = (el.clientWidth || 900) - labelWidth - (nameColumn ? 0 : 2);
  const geo = timeRange(rowSpans(all.map((r) => r.item), ctx), ctx.today, zoom, room);
  const { width } = geo;

  const scroller = el.createDiv({ cls: "wi-gantt", attr: { "data-wi-scroll": "gantt", "data-wi-origin": String(diffDays("2000-01-01", geo.from) * geo.px) } });
  scroller.style.setProperty("--wi-gantt-width", `${width}px`);
  if (nameColumn) scroller.style.setProperty("--wi-gantt-label", `${nameColumn.width}px`);

  const axis = scroller.createDiv({ cls: "wi-gantt-row wi-gantt-axis" });
  const label = axis.createDiv({ cls: "wi-gantt-label" });
  toggleAll(label, parents, ctx.state, redraw);
  if (nameColumn) {
    const head = label.createDiv({ cls: "bases-table-header-label" });
    setIcon(head.createDiv({ cls: "bases-table-header-icon" }), "text");
    head.createDiv({ cls: "bases-table-header-name", text: nameColumn.label });
  } else label.createSpan({ text: "Título" });
  drawAxis(axis.createDiv({ cls: "wi-gantt-track" }), geo, zoom);

  // fora do corpo: as setas de dependência contam as linhas dele
  if (draft?.place === "first") draftRow(scroller, draft, ctx, types, onDraftClose);
  const body = scroller.createDiv({ cls: "wi-gantt-body" });
  const svg = body.createSvg("svg", { cls: "wi-gantt-links" });
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(rows.length * rowHeight(ctx)));
  const arrow = defineArrowheads(svg);

  const shown: DragRow[] = [];
  const drag = (e: PointerEvent, item: Item, far: boolean) => startRowDrag(e, item, shown, body, ctx, 0, ctx.state.ganttOrder, !!nameColumn, far);
  const rowCtx: ViewContext = { ...ctx, dragRow: (e, item) => drag(e, item, true) };
  const lazy = new LazyRows(el, ctx.state.heights);
  for (const r of rows) {
    const tr = body.createDiv({ cls: `wi-gantt-row wi-status-${statusKey(ctx.plugin, r.item.status)}`, attr: { "data-id": r.item.id } });
    shown.push({ item: r.item, depth: r.depth, tr });
    lazy.add(tr, r.item.id, () => {
      const handle = fillRow(tr, body, svg, r, rowCtx, geo, redraw).createSpan({ cls: "wi-drag-handle" });
      setIcon(handle, "grip-vertical");
      handle.addEventListener("click", (e) => e.stopPropagation());
      handle.addEventListener("pointerdown", (e) => drag(e, r.item, false));
    });
  }
  const h = rowHeight(ctx);
  drawDependencies(svg, rows.map((r, i) => ({ item: r.item, span: r.span, y: (i + 0.5) * h })), ctx, geo, arrow);
  if (draft && !draft.place) draftRow(scroller, draft, ctx, types, onDraftClose);

  drawToday(body, ctx.today, geo);
  // abre no hoje; um redesenho repõe a posição em que estava
  if (width > room) scroller.scrollLeft = Math.max(0, geo.x(ctx.today) - room / 4);
  lazy.start();
}

/** Linha nova: o nome na coluna de nomes e o tipo ao lado. */
function draftRow(parent: HTMLElement, draft: Draft, ctx: ViewContext, types: ItemType[], onClose?: () => void): void {
  const line = parent.createDiv({ cls: "wi-gantt-row wi-draft" });
  const label = line.createDiv({ cls: "wi-gantt-label" });
  const track = line.createDiv({ cls: "wi-gantt-track" });
  bindDraft(line, draftTitle(label, draft), draftType(track, draft, types), ctx, onClose);
}

/** Conteúdo de uma linha; devolve a célula do nome. */
function fillRow(line: HTMLElement, body: HTMLElement, svg: SVGSVGElement, r: GanttRow, ctx: ViewContext, geo: Geometry, redraw: () => void): HTMLElement {
  const { item, span } = r;
  const label = line.createDiv({ cls: "wi-gantt-label" });
  label.style.paddingInlineStart = `calc(var(--wi-gantt-grip) + ${r.depth * INDENT_EM}em)`;
  treeToggle(label, r.collapsed, () => {
    if (r.collapsed) ctx.state.collapsed.delete(item.id);
    else ctx.state.collapsed.add(item.id);
    redraw();
  });
  typeIcon(label, item.type);
  label.createSpan({ cls: "wi-gantt-title", text: item.title });
  if (ctx.nameColumn) {
    // o clique é o da própria célula, que já abre o painel
    setIcon(label.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": "Abrir" } }), "arrow-up-right");
  }
  label.addEventListener("click", () => void editItem(ctx.plugin, item));
  fillTrack(line.createDiv({ cls: "wi-gantt-track" }), body, svg, item, span, ctx, geo);
  return label;
}

const days = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

/** O que o título da barra diz do planejado dentro. */
export function planTip(item: Item, plan: Inside): string {
  const lines: string[] = [];
  if (plan.start && plan.end) {
    lines.push(`Planejado dentro: ${fmtDate(plan.start)} → ${fmtDate(plan.end)}`);
    const early = item.start ? diffDays(plan.start, item.start) : 0;
    if (early > 0) lines.push(`Começa ${days(early)} antes`);
    const slack = slackDays(item, plan);
    if (slack) lines.push(slack > 0 ? `Folga no fim: ${days(slack)}` : `Passa do prazo: ${days(-slack)}`);
  }
  if (plan.undated) lines.push(`Sem data: ${plan.undated} de ${plan.total} itens`);
  return lines.join("\n");
}

/** A barra (ou o marco) de um item, com os arrastes, e a diferença para o que está planejado dentro dele. */
export function fillTrack(track: HTMLElement, body: HTMLElement, svg: SVGSVGElement, item: Item, span: ReturnType<typeof ganttSpan>, ctx: ViewContext, geo: Geometry): void {
  enableDraw(track, item, ctx, geo);
  const plan = planOf(ctx.plugin.store.index, item);
  const planned = plan ? planTip(item, plan) : "";
  const parts = planParts(item, plan).map((p) => ({ ...p, left: geo.x(p.from), width: (diffDays(p.from, p.to) + 1) * geo.px }));
  for (const p of parts) {
    if (p.kind === "slack") continue;
    const el = track.createDiv({ cls: `wi-gantt-plan mod-${p.kind} ${barColor(ctx, item)}` });
    el.setCssStyles({ left: `${p.left}px`, width: `${p.width}px` });
    if (p.kind === "only") continue; // por baixo do arraste que marca o período
    el.title = `${item.title}\n${planned}`;
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    markable(el, item, ctx);
    el.addEventListener("click", () => {
      markBar(el);
      void editItem(ctx.plugin, item);
    });
  }
  // sem início nem fim, a tarefa aparece nos dias em que tem horário
  for (const d of slotDays(item)) {
    const el = track.createDiv({ cls: `wi-gantt-plan mod-only mod-slot ${barColor(ctx, item)}` });
    el.setCssStyles({ left: `${geo.x(d.from)}px`, width: `${(diffDays(d.from, d.to) + 1) * geo.px}px` });
    el.title = [item.title, ...item.slots.map((s) => `Horário: ${fmtDate(s.start)} – ${s.end.slice(11, 16)}`)].join("\n");
    // o resto da linha continua marcando o período
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.addEventListener("click", () => void editItem(ctx.plugin, item));
  }
  const tail = (x: number) => {
    if (!plan?.undated) return;
    const end = Math.max(x, ...parts.map((p) => p.left + p.width));
    track.createSpan({ cls: "wi-gantt-undated", text: undatedLabel(plan) }).style.left = `${end + 2 * LINK_GAP}px`;
  };
  if (span.shape === "none") {
    if (planned) track.title = planned;
    if (parts.length) tail(0);
    return;
  }
  const from = span.from as string;
  const to = span.to as string;
  const tip = [`${item.title} — ${statusLabel(item.status)} — ${fmtRange(item)}`, planned].filter(Boolean).join("\n");

  let mark: HTMLElement;
  let endX: number;
  if (span.shape === "bar") {
    const w = Math.max((diffDays(from, to) + 1) * geo.px, 6);
    mark = track.createDiv({ cls: `wi-gantt-bar ${barColor(ctx, item)}`, attr: { "data-shape": "bar" } });
    mark.style.left = `${geo.x(from)}px`;
    mark.style.width = `${w}px`;
    endX = geo.x(from) + w;
    for (const p of parts)
      if (p.kind === "slack") mark.createDiv({ cls: `wi-gantt-slack${p.from === from ? " mod-start" : ""}` }).setCssStyles({ left: `${p.left - geo.x(from)}px`, width: `${p.width}px` });
    if (item.type !== "meeting") {
      mark.createDiv({ cls: "wi-gantt-handle wi-handle-start", attr: { "data-mode": "start", "aria-label": "Arrastar início" } });
      mark.createDiv({ cls: "wi-gantt-handle wi-handle-end", attr: { "data-mode": "end", "aria-label": "Arrastar fim" } });
    }
  } else {
    mark = track.createDiv({ cls: `wi-gantt-${span.shape} ${barColor(ctx, item)}`, attr: { "data-shape": span.shape } });
    mark.style.left = `${geo.x(from) + geo.px / 2}px`;
    endX = geo.x(from) + geo.px / 2 + 5;
  }
  mark.title = tip;
  markable(mark, item, ctx);
  tail(endX);
  const link = track.createDiv({ cls: "wi-gantt-link", attr: { "aria-label": "Arraste até outra linha: ela passa a depender desta" } });
  link.style.left = `${endX + LINK_GAP}px`;

  enableDateDrag(mark, link, svg, item, ctx, geo);
  enableLinkDrag(link, svg, body, item, ctx);
}

/**
 * Linha de item sem data, ou só com uma delas: clicar marca o dia e arrastar marca o período.
 * O que vai ser marcado aparece já ao passar o cursor. No toque, arrastar rola; tocar marca.
 */
function enableDraw(track: HTMLElement, item: Item, ctx: ViewContext, geo: Geometry): void {
  if (item.type === "meeting" || (item.start && item.end)) return;
  track.addClass("wi-gantt-drawable");
  const doc = track.ownerDocument;
  let ghost: HTMLElement | null = null;
  let anchor: string | null = null;

  const dayAt = (e: PointerEvent) => addDays(geo.from, Math.max(0, Math.floor((e.clientX - track.getBoundingClientRect().left) / geo.px)));
  const clear = () => {
    ghost?.remove();
    ghost = null;
  };
  const show = (e: PointerEvent) => {
    const day = dayAt(e);
    const next = drawnDates(item, anchor ?? day, day);
    ghost ??= track.createDiv({ cls: "wi-gantt-draw" });
    ghost.style.left = `${geo.x(next.start)}px`;
    ghost.style.width = `${(diffDays(next.start, next.end) + 1) * geo.px}px`;
    ghost.dataset.dates = next.start === next.end ? fmtDate(next.start) : fmtRange({ ...item, ...next });
    return next;
  };
  track.addEventListener("pointermove", (e) => {
    if (anchor || e.pointerType === "touch" || track.closest(".wi-drag-active")) return;
    // sobre o marco ou a bolinha de dependência, o clique é deles
    if (e.target === track || e.target === ghost) show(e);
    else clear();
  });
  track.addEventListener("pointerleave", () => {
    if (!anchor) clear();
  });
  track.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    if (down.pointerType !== "touch") down.preventDefault();
    anchor = dayAt(down);
    // trava o redesenho já no clique (ver table.ts: startRowDrag)
    const block = track.closest(".wi-block");
    block?.addClass("wi-drag-active");
    const focused = doc.activeElement;
    if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();
    show(down);
    let drawing = false;
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (!drawing && ctx.dragRow && wentVertical(down, e)) {
        stop();
        anchor = null;
        clear();
        ctx.dragRow(down, item);
        return;
      }
      drawing ||= Math.abs(e.clientX - down.clientX) >= DRAG_THRESHOLD;
      show(e);
    };
    const stop = () => {
      doc.removeEventListener("pointermove", onMove);
      doc.removeEventListener("pointerup", finish);
      doc.removeEventListener("pointercancel", finish);
      block?.removeClass("wi-drag-active");
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      stop();
      const next = e.type === "pointerup" ? show(e) : null;
      anchor = null;
      // gravado: a marcação fica na tela, com o foco, até o redesenho trocar pela barra
      if (next && ghost) {
        markable(ghost, item, ctx);
        markBar(ghost);
      }
      if (!next || !guard(() => ctx.plugin.store.update(item.id, next))) clear();
    };
    doc.addEventListener("pointermove", onMove);
    doc.addEventListener("pointerup", finish);
    doc.addEventListener("pointercancel", finish);
  });
}

/** Puxou para cima ou para baixo antes de ir para o lado. No toque não vale: é o gesto de rolar. */
function wentVertical(down: PointerEvent, e: PointerEvent): boolean {
  const dy = Math.abs(e.clientY - down.clientY);
  return down.pointerType !== "touch" && dy >= DRAG_THRESHOLD && dy > Math.abs(e.clientX - down.clientX);
}

/** O nome fora da barra: só muda a linha de lugar. */
export function enableRowDrag(down: PointerEvent, item: Item, ctx: ViewContext): void {
  const doc = (down.target as HTMLElement).ownerDocument;
  if (down.button !== 0 || !ctx.dragRow) return;
  const stop = () => {
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", stop);
    doc.removeEventListener("pointercancel", stop);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId || !wentVertical(down, e)) return;
    stop();
    ctx.dragRow?.(down, item);
  };
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", stop);
  doc.addEventListener("pointercancel", stop);
}

/** Arrastar a barra (move, ou muda a linha de lugar se for para cima ou para baixo), as bordas (início/fim) ou o marco. Clique sem arrastar abre o painel lateral. */
function enableDateDrag(
  mark: HTMLElement,
  link: HTMLElement,
  svg: SVGSVGElement,
  item: Item,
  ctx: ViewContext,
  geo: Geometry,
): void {
  mark.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    const handle = (down.target as HTMLElement).closest<HTMLElement>(".wi-gantt-handle");
    const mode: DragMode = handle ? (handle.dataset.mode as DragMode) : "move";
    const block = mark.closest(".wi-block");
    const track = mark.parentElement as HTMLElement;
    const isBar = mark.matches(".wi-gantt-bar") && item.type !== "meeting";
    const left0 = parseFloat(mark.style.left);
    const width0 = parseFloat(mark.style.width) || 0;
    const linkLeft0 = parseFloat(link.style.left);
    const related = [...svg.querySelectorAll<SVGGElement>(".wi-dep-link")].filter(
      (g) => g.dataset.from === item.id || g.dataset.to === item.id,
    );
    let moved = false;
    let delta = 0;
    let tip: HTMLElement | null = null;
    mark.setPointerCapture(down.pointerId);
    // trava o redesenho já no clique (ver table.ts: startRowDrag); sem arrastar, o pointerup libera
    block?.addClass("wi-drag-active");
    const focused = mark.ownerDocument.activeElement;
    if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();

    const place = (left: number, width: number) => {
      mark.style.left = `${left}px`;
      if (width) mark.style.width = `${width}px`;
      link.style.left = `${linkLeft0 + (left + width) - (left0 + width0)}px`;
    };
    const restore = () => {
      place(left0, width0);
      link.style.left = `${linkLeft0}px`;
    };
    const finish = () => {
      mark.ownerDocument.removeEventListener("pointermove", onMove);
      mark.ownerDocument.removeEventListener("pointerup", onUp);
      mark.ownerDocument.removeEventListener("pointercancel", onCancel);
      block?.removeClass("wi-drag-active");
      mark.removeClass("wi-dragging");
      tip?.remove();
      for (const g of related) g.removeClass("wi-dep-hidden");
    };

    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - down.clientX;
      if (!moved && ctx.dragRow && wentVertical(down, e)) {
        finish();
        ctx.dragRow(down, item);
        return;
      }
      if (!moved && Math.abs(dx) < DRAG_THRESHOLD) return;
      if (!moved) {
        moved = true;
        mark.addClass("wi-dragging");
        for (const g of related) g.addClass("wi-dep-hidden");
        tip = track.createDiv({ cls: "wi-gantt-drag-tip" });
      }
      delta = Math.round(dx / geo.px);
      const shift = delta * geo.px;
      if (mode === "move" || !isBar) place(left0 + shift, width0);
      else if (mode === "start") {
        const s = Math.min(shift, width0 - geo.px);
        place(left0 + s, width0 - s);
      } else place(left0, Math.max(geo.px, width0 + shift));
      const next = dragDates(item, mode, delta);
      if (tip) {
        tip.setText(fmtRange({ ...item, ...next }));
        tip.style.left = mark.style.left;
      }
    };
    const onCancel = () => {
      finish();
      restore();
    };
    const onUp = () => {
      finish();
      markBar(mark);
      if (!moved) {
        void editItem(ctx.plugin, item);
        return;
      }
      if (delta === 0) return restore();
      if (!guard(() => ctx.plugin.store.update(item.id, dragDates(item, mode, delta)))) restore();
    };
    mark.ownerDocument.addEventListener("pointermove", onMove);
    mark.ownerDocument.addEventListener("pointerup", onUp);
    mark.ownerDocument.addEventListener("pointercancel", onCancel);
  });
}

/** Arrastar da bolinha até outra linha: a linha de destino passa a depender deste item. */
function enableLinkDrag(link: HTMLElement, svg: SVGSVGElement, body: HTMLElement, item: Item, ctx: ViewContext): void {
  link.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    const block = link.closest(".wi-block");
    block?.addClass("wi-drag-active");
    const focused = link.ownerDocument.activeElement;
    if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();
    link.addClass("wi-link-source");
    link.setPointerCapture(down.pointerId);
    const origin = svg.getBoundingClientRect();
    const r0 = link.getBoundingClientRect();
    const x0 = r0.left + r0.width / 2 - origin.left;
    const y0 = r0.top + r0.height / 2 - origin.top;
    const ghost = svg.createSvg("line", { cls: "wi-gantt-ghost" });
    ghost.setAttribute("x1", String(x0));
    ghost.setAttribute("y1", String(y0));
    ghost.setAttribute("x2", String(x0));
    ghost.setAttribute("y2", String(y0));
    let target: HTMLElement | null = null;

    const rowAt = (e: PointerEvent): HTMLElement | null => {
      const hit = link.ownerDocument.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const r = hit?.closest<HTMLElement>(".wi-gantt-row[data-id]") ?? null;
      return r && body.contains(r) && r.dataset.id !== item.id ? r : null;
    };
    const onMove = (e: PointerEvent) => {
      ghost.setAttribute("x2", String(e.clientX - origin.left));
      ghost.setAttribute("y2", String(e.clientY - origin.top));
      const r = rowAt(e);
      if (r !== target) {
        target?.removeClass("wi-link-target", "wi-link-invalid");
        target = r;
        if (r) r.addClass(ctx.plugin.store.index.canDepend(r.dataset.id as string, item.id).ok ? "wi-link-target" : "wi-link-invalid");
      }
    };
    const onUp = (e: PointerEvent) => {
      link.ownerDocument.removeEventListener("pointermove", onMove);
      link.ownerDocument.removeEventListener("pointerup", onUp);
      link.ownerDocument.removeEventListener("pointercancel", onUp);
      ghost.remove();
      link.removeClass("wi-link-source");
      target?.removeClass("wi-link-target", "wi-link-invalid");
      block?.removeClass("wi-drag-active");
      const r = e.type === "pointerup" ? rowAt(e) : null;
      if (r) guard(() => ctx.plugin.store.addDependency(r.dataset.id as string, item.id));
    };
    link.ownerDocument.addEventListener("pointermove", onMove);
    link.ownerDocument.addEventListener("pointerup", onUp);
    link.ownerDocument.addEventListener("pointercancel", onUp);
  });
}

/** Devolve o id da ponta de seta. É único: com dois Gantts abertos, a seta usaria a ponta do outro, que some se ele estiver escondido. */
export function defineArrowheads(svg: SVGSVGElement): string {
  const arrow = `wi-arrow-${Math.random().toString(36).slice(2)}`;
  const defs = svg.createSvg("defs");
  for (const id of [arrow, `${arrow}-conflict`]) {
    const m = defs.createSvg("marker", {
      attr: { id, viewBox: "0 0 8 8", refX: "7", refY: "4", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" },
    });
    m.createSvg("path", { attr: { d: "M0,0 L8,4 L0,8 z" }, cls: id === arrow ? ["wi-arrowhead"] : ["wi-arrowhead", "wi-conflict"] });
  }
  return arrow;
}

/** Setas fim → início entre itens visíveis; vermelhas quando há conflito. Clique remove. */
export function drawDependencies(svg: SVGSVGElement, rows: PlacedRow[], ctx: ViewContext, geo: Geometry, arrow: string): void {
  const pos = new Map(rows.map((r) => [r.item.id, r]));
  const index = ctx.plugin.store.index;
  for (const r of rows) {
    for (const pre of index.dependencies(r.item.id)) {
      const from = pos.get(pre.id);
      if (!from?.span.to || !r.span.from) continue;
      const preSpan = from.span;
      const x1 = geo.x(from.span.to) + (preSpan.shape === "bar" ? geo.px : geo.px / 2);
      const x2 = geo.x(r.span.from) + (r.span.shape === "bar" ? 0 : geo.px / 2 - 5);
      const y1 = from.y;
      const y2 = r.y;
      const d =
        x2 - x1 >= 12
          ? `M${x1},${y1} H${x1 + 6} V${y2} H${x2}`
          : `M${x1},${y1} H${x1 + 6} V${(y1 + y2) / 2} H${x2 - 8} V${y2} H${x2}`;
      const conflict = dependencyConflict(pre, r.item);
      const g = svg.createSvg("g", {
        cls: conflict ? ["wi-dep-link", "wi-conflict"] : ["wi-dep-link"],
        attr: { "data-from": pre.id, "data-to": r.item.id },
      });
      g.createSvg("path", { attr: { d }, cls: "wi-dep-hit" });
      g.createSvg("path", { attr: { d, "marker-end": `url(#${arrow}${conflict ? "-conflict" : ""})` }, cls: "wi-dep-path" });
      const title = g.createSvg("title");
      title.textContent = `${pre.title} → ${r.item.title}${conflict ? " (começa antes do pré-requisito terminar)" : ""}`;
      g.addEventListener("click", (e) => {
        const menu = newMenu();
        menu.addItem((m) =>
          m
            .setTitle(`Remover dependência: ${pre.title} → ${r.item.title}`)
            .setIcon("unlink")
            .onClick(() => guard(() => ctx.plugin.store.removeDependency(r.item.id, pre.id))),
        );
        menu.showAtMouseEvent(e);
      });
    }
  }
}

function ticks(from: string, to: string, zoom: Zoom): { day: string; label: string }[] {
  const out: { day: string; label: string }[] = [];
  const n = diffDays(from, to);
  for (let i = 0; i <= n; i++) {
    const day = addDays(from, i);
    const d = parseDate(day);
    if (zoom === "day") out.push({ day, label: String(d.getDate()) });
    else if (zoom === "week" && d.getDay() === 1) out.push({ day, label: `${d.getDate()}/${d.getMonth() + 1}` });
    else if (zoom === "month" && d.getDate() === 1) out.push({ day, label: `${MONTHS_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` });
  }
  return out;
}
