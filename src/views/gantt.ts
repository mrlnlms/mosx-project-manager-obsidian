// Gantt somente leitura (SPEC §6.2).
import type { Zoom } from "../blocks/config";
import { ganttSpan } from "../model/calendar";
import { addDays, diffDays, parseDate } from "../model/dates";
import type { Item } from "../model/types";
import { QuickEditModal } from "../ui/quick-edit";
import { STATUS_LABEL, emptyState, fmtRange, typeIcon, type ViewContext } from "./shared";

const PX_PER_DAY: Record<Zoom, number> = { day: 28, week: 10, month: 3.5 };
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const PAD_DAYS = 3;

interface GanttRow {
  item: Item;
  depth: number;
  span: ReturnType<typeof ganttSpan>;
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
  const x = (day: string) => diffDays(from, day) * px;

  if (undated.length && !ctx.config.show_undated)
    el.createDiv({ cls: "wi-muted wi-gantt-note", text: `${undated.length} sem data (ocultos).` });

  const scroller = el.createDiv({ cls: "wi-gantt", attr: { "data-wi-scroll": "gantt" } });
  scroller.style.setProperty("--wi-gantt-width", `${width}px`);

  // eixo
  const axis = scroller.createDiv({ cls: "wi-gantt-row wi-gantt-axis" });
  axis.createDiv({ cls: "wi-gantt-label" });
  const track = axis.createDiv({ cls: "wi-gantt-track" });
  for (const tick of ticks(from, to, zoom)) {
    const t = track.createDiv({ cls: "wi-gantt-tick", text: tick.label });
    t.style.left = `${x(tick.day)}px`;
  }

  const body = scroller.createDiv({ cls: "wi-gantt-body" });
  for (const r of dated) row(body, r, ctx, x, px);

  // hoje
  if (ctx.today >= from && ctx.today <= to) {
    const line = body.createDiv({ cls: "wi-gantt-today", attr: { "data-day": ctx.today, "aria-label": "Hoje" } });
    line.style.left = `calc(var(--wi-gantt-label) + ${x(ctx.today) + px / 2}px)`;
  }

  if (ctx.config.show_undated && undated.length) undatedSection(el, undated, ctx);
}

function row(parent: HTMLElement, r: GanttRow, ctx: ViewContext, x: (d: string) => number, px: number): void {
  const { item, span } = r;
  const line = parent.createDiv({ cls: `wi-gantt-row wi-status-${item.status}`, attr: { "data-id": item.id } });
  const label = line.createDiv({ cls: "wi-gantt-label" });
  label.style.paddingInlineStart = `${r.depth * 1.1 + 0.25}em`;
  typeIcon(label, item.type);
  label.createSpan({ cls: "wi-gantt-title", text: item.title });
  const track = line.createDiv({ cls: "wi-gantt-track" });
  const from = span.from as string;
  const to = span.to as string;
  const tip = `${item.title} — ${STATUS_LABEL[item.status]} — ${fmtRange(item)}`;
  if (span.shape === "bar") {
    const bar = track.createDiv({ cls: `wi-gantt-bar wi-bar-${item.status}`, attr: { "data-shape": "bar" } });
    bar.style.left = `${x(from)}px`;
    bar.style.width = `${Math.max((diffDays(from, to) + 1) * px, 6)}px`;
    bar.title = tip;
  } else {
    const mark = track.createDiv({
      cls: `wi-gantt-${span.shape} wi-bar-${item.status}`,
      attr: { "data-shape": span.shape },
    });
    mark.style.left = `${x(from) + px / 2}px`;
    mark.title = tip;
  }
  line.addEventListener("click", () => new QuickEditModal(ctx.plugin, item).open());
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
