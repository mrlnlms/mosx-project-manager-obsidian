// Gantt (SPEC §6.2), com arrastar datas e desenhar dependências (desvio: ver CLAUDE.md).
import { Menu } from "obsidian";
import type { Zoom } from "../blocks/config";
import { dependencyConflict, dragDates, ganttSpan, type DragMode } from "../model/calendar";
import { addDays, diffDays, parseDate } from "../model/dates";
import type { Item } from "../model/types";
import { QuickEditModal } from "../ui/quick-edit";
import { STATUS_LABEL, emptyState, fmtRange, guard, typeIcon, type ViewContext } from "./shared";

const PX_PER_DAY: Record<Zoom, number> = { day: 28, week: 10, month: 3.5 };
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const PAD_DAYS = 3;
/** Altura de cada linha (igual ao CSS .wi-gantt-row). */
const ROW_H = 24;
const DRAG_THRESHOLD = 3;
/** Distância da bolinha de dependência até o fim da barra. */
const LINK_GAP = 12;

interface GanttRow {
  item: Item;
  depth: number;
  span: ReturnType<typeof ganttSpan>;
}

interface Geometry {
  from: string;
  px: number;
  x: (day: string) => number;
}

export function renderGantt(el: HTMLElement, ctx: ViewContext): void {
  const zoom = ctx.config.zoom;
  const px = PX_PER_DAY[zoom];
  const minDepth = ctx.rows.reduce((m, r) => Math.min(m, r.depth), Infinity);
  const all: GanttRow[] = ctx.rows.map((r) => ({ item: r.item, depth: r.depth - minDepth, span: ganttSpan(r.item) }));
  const dated = all.filter((r) => r.span.shape !== "none");
  const undated = all.filter((r) => r.span.shape === "none");

  if (!dated.length) {
    emptyState(el, undated.length ? `Nenhum item com data (${undated.length} sem data).` : "Nenhum item.");
    if (ctx.config.show_undated) undatedSection(el, undated, ctx);
    return;
  }

  let min = dated[0].span.from as string;
  let max = dated[0].span.to as string;
  for (const r of dated) {
    if ((r.span.from as string) < min) min = r.span.from as string;
    if ((r.span.to as string) > max) max = r.span.to as string;
  }
  const from = addDays(min, -PAD_DAYS);
  const to = addDays(max, PAD_DAYS);
  const days = diffDays(from, to) + 1;
  const width = Math.round(days * px);
  const geo: Geometry = { from, px, x: (day: string) => diffDays(from, day) * px };

  if (undated.length && !ctx.config.show_undated)
    el.createDiv({ cls: "wi-muted wi-gantt-note", text: `${undated.length} sem data (ocultos).` });

  const scroller = el.createDiv({ cls: "wi-gantt", attr: { "data-wi-scroll": "gantt" } });
  scroller.style.setProperty("--wi-gantt-width", `${width}px`);

  const axis = scroller.createDiv({ cls: "wi-gantt-row wi-gantt-axis" });
  axis.createDiv({ cls: "wi-gantt-label" });
  const track = axis.createDiv({ cls: "wi-gantt-track" });
  for (const tick of ticks(from, to, zoom)) {
    const t = track.createDiv({ cls: "wi-gantt-tick", text: tick.label });
    t.style.left = `${geo.x(tick.day)}px`;
  }

  const body = scroller.createDiv({ cls: "wi-gantt-body" });
  const svg = body.createSvg("svg", { cls: "wi-gantt-links" });
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(dated.length * ROW_H));
  defineArrowheads(svg);

  dated.forEach((r) => row(body, svg, r, ctx, geo));
  drawDependencies(svg, dated, ctx, geo);

  if (ctx.today >= from && ctx.today <= to) {
    const line = body.createDiv({ cls: "wi-gantt-today", attr: { "data-day": ctx.today, "aria-label": "Hoje" } });
    line.style.left = `calc(var(--wi-gantt-label) + ${geo.x(ctx.today) + px / 2}px)`;
  }

  if (ctx.config.show_undated && undated.length) undatedSection(el, undated, ctx);
}

function row(body: HTMLElement, svg: SVGSVGElement, r: GanttRow, ctx: ViewContext, geo: Geometry): void {
  const { item, span } = r;
  const line = body.createDiv({ cls: `wi-gantt-row wi-status-${item.status}`, attr: { "data-id": item.id } });
  const label = line.createDiv({ cls: "wi-gantt-label" });
  label.style.paddingInlineStart = `${r.depth * 1.1 + 0.25}em`;
  typeIcon(label, item.type);
  label.createSpan({ cls: "wi-gantt-title", text: item.title });
  const track = line.createDiv({ cls: "wi-gantt-track" });
  const from = span.from as string;
  const to = span.to as string;
  const tip = `${item.title} — ${STATUS_LABEL[item.status]} — ${fmtRange(item)}`;

  let mark: HTMLElement;
  let endX: number;
  if (span.shape === "bar") {
    const w = Math.max((diffDays(from, to) + 1) * geo.px, 6);
    mark = track.createDiv({ cls: `wi-gantt-bar wi-bar-${item.status}`, attr: { "data-shape": "bar" } });
    mark.style.left = `${geo.x(from)}px`;
    mark.style.width = `${w}px`;
    endX = geo.x(from) + w;
    if (item.type !== "meeting") {
      mark.createDiv({ cls: "wi-gantt-handle wi-handle-start", attr: { "data-mode": "start", "aria-label": "Arrastar início" } });
      mark.createDiv({ cls: "wi-gantt-handle wi-handle-end", attr: { "data-mode": "end", "aria-label": "Arrastar fim" } });
    }
  } else {
    mark = track.createDiv({ cls: `wi-gantt-${span.shape} wi-bar-${item.status}`, attr: { "data-shape": span.shape } });
    mark.style.left = `${geo.x(from) + geo.px / 2}px`;
    endX = geo.x(from) + geo.px / 2 + 5;
  }
  mark.title = tip;
  const link = track.createDiv({ cls: "wi-gantt-link", attr: { "aria-label": "Arraste até outra linha: ela passa a depender desta" } });
  link.style.left = `${endX + LINK_GAP}px`;

  enableDateDrag(mark, link, svg, item, ctx, geo);
  enableLinkDrag(link, svg, body, item, ctx);
  label.addEventListener("click", () => new QuickEditModal(ctx.plugin, item).open());
}

/** Arrastar a barra (move), as bordas (início/fim) ou o marco. Clique sem arrastar abre o modal. */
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
      if (!moved) {
        new QuickEditModal(ctx.plugin, item).open();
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

function defineArrowheads(svg: SVGSVGElement): void {
  const defs = svg.createSvg("defs");
  for (const id of ["wi-arrow", "wi-arrow-conflict"]) {
    const m = defs.createSvg("marker", {
      attr: { id, viewBox: "0 0 8 8", refX: "7", refY: "4", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" },
    });
    m.createSvg("path", { attr: { d: "M0,0 L8,4 L0,8 z" }, cls: id === "wi-arrow" ? ["wi-arrowhead"] : ["wi-arrowhead", "wi-conflict"] });
  }
}

/** Setas fim → início entre itens visíveis; vermelhas quando há conflito. Clique remove. */
function drawDependencies(svg: SVGSVGElement, rows: GanttRow[], ctx: ViewContext, geo: Geometry): void {
  const pos = new Map<string, number>();
  rows.forEach((r, i) => pos.set(r.item.id, i));
  const index = ctx.plugin.store.index;
  for (const r of rows) {
    const j = pos.get(r.item.id) as number;
    for (const pre of index.dependencies(r.item.id)) {
      const i = pos.get(pre.id);
      if (i === undefined) continue;
      const preSpan = rows[i].span;
      const x1 = geo.x(preSpan.to as string) + (preSpan.shape === "bar" ? geo.px : geo.px / 2);
      const x2 = geo.x(r.span.from as string) + (r.span.shape === "bar" ? 0 : geo.px / 2 - 5);
      const y1 = i * ROW_H + ROW_H / 2;
      const y2 = j * ROW_H + ROW_H / 2;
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
      g.createSvg("path", { attr: { d, "marker-end": `url(#${conflict ? "wi-arrow-conflict" : "wi-arrow"})` }, cls: "wi-dep-path" });
      const title = g.createSvg("title");
      title.textContent = `${pre.title} → ${r.item.title}${conflict ? " (começa antes do pré-requisito terminar)" : ""}`;
      g.addEventListener("click", (e) => {
        const menu = new Menu();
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

function undatedSection(el: HTMLElement, rows: GanttRow[], ctx: ViewContext): void {
  const sec = el.createDiv({ cls: "wi-gantt-undated" });
  sec.createDiv({ cls: "wi-gantt-undated-head", text: "Sem datas" });
  for (const r of rows) {
    const line = sec.createDiv({ cls: "wi-gantt-undated-row", attr: { "data-id": r.item.id } });
    typeIcon(line, r.item.type);
    line.createSpan({ text: r.item.title });
    line.addEventListener("click", () => new QuickEditModal(ctx.plugin, r.item).open());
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
