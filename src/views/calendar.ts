// Calendário mensal (SPEC §6.2), com barras de vários dias e arrastar como nos apps de calendário
// (desvio: ver CLAUDE.md).
import { setIcon } from "obsidian";
import { calendarDays, calendarDrag, monthGrid, placeOnCalendar, weekSegments, type DragMode } from "../model/calendar";
import { diffDays, timeOf } from "../model/dates";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import { DayListModal } from "../ui/day-list";
import { fmtRange, guard, type ViewContext } from "./shared";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** Faixas de barras visíveis por semana; o resto vai para "+N". */
const MAX_LANES = 3;
const DRAG_THRESHOLD = 3;

export function renderCalendar(el: HTMLElement, ctx: ViewContext): void {
  const { plugin, state } = ctx;
  const field = ctx.config.date_field;
  const weekStart = plugin.settings.weekStart;
  const month = state.month ?? ctx.today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const items = ctx.rows.map((r) => r.item);
  const { byDay, undated } = placeOnCalendar(items, field);

  const redraw = (next: string | null) => {
    state.month = next;
    el.empty();
    renderCalendar(el, ctx);
  };
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    redraw(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const head = el.createDiv({ cls: "wi-cal-head" });
  const nav = (icon: string, label: string, fn: () => void) => {
    const b = head.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label } });
    setIcon(b, icon);
    b.addEventListener("click", fn);
  };
  nav("chevron-left", "Mês anterior", () => shiftMonth(-1));
  head.createSpan({ cls: "wi-cal-title", text: `${MONTHS[m - 1]} de ${y}` });
  nav("chevron-right", "Próximo mês", () => shiftMonth(1));
  const todayBtn = head.createEl("button", { cls: "wi-cal-today", text: "Hoje" });
  todayBtn.addEventListener("click", () => redraw(null));
  if (undated) head.createSpan({ cls: "wi-cal-undated wi-muted", text: `${undated} sem data (fora do calendário)` });

  const cal = el.createDiv({ cls: "wi-cal" });
  const names = cal.createDiv({ cls: "wi-cal-weekdays" });
  for (let i = 0; i < 7; i++) names.createDiv({ cls: "wi-cal-weekday", text: WEEKDAYS[(weekStart + i) % 7] });

  const weeks: { el: HTMLElement; days: string[] }[] = [];
  for (const days of monthGrid(y, m, weekStart)) {
    const row = cal.createDiv({ cls: "wi-cal-week" });
    weeks.push({ el: row, days });
    days.forEach((day, i) => {
      const cell = row.createDiv({ cls: "wi-cal-day", attr: { "data-day": day } });
      cell.style.gridColumn = String(i + 1);
      if (day.slice(0, 7) !== month) cell.addClass("wi-cal-out");
      if (day === ctx.today) cell.addClass("wi-cal-is-today");
      cell.createDiv({ cls: "wi-cal-num", text: String(Number(day.slice(8))) });
    });

    const hidden = new Array<number>(7).fill(0);
    for (const sg of weekSegments(days, items, field)) {
      if (sg.lane >= MAX_LANES) {
        for (let c = sg.from; c <= sg.to; c++) hidden[c]++;
        continue;
      }
      const bar = row.createDiv({
        cls: `wi-cal-bar wi-status-${sg.item.status} wi-type-${sg.item.type}`,
        attr: { "data-id": sg.item.id },
      });
      bar.style.gridColumn = `${sg.from + 1} / ${sg.to + 2}`;
      bar.style.gridRow = String(sg.lane + 2);
      if (sg.before) bar.addClass("wi-cont-before");
      if (sg.after) bar.addClass("wi-cont-after");
      const t = sg.item.type === "meeting" && sg.item.start && !sg.before ? timeOf(sg.item.start) : null;
      if (t) bar.createSpan({ cls: "wi-chip-time", text: t });
      bar.createSpan({ cls: "wi-chip-title", text: sg.item.title });
      bar.title = `${ctx.plugin.store.index.pathOf(sg.item.id).text}\n${fmtRange(sg.item)}`;
      // esticar pelas bordas só faz sentido quando o calendário mostra o intervalo inteiro
      if (field === "span") {
        if (!sg.before) bar.createDiv({ cls: "wi-cal-handle wi-handle-start", attr: { "data-mode": "start" } });
        if (!sg.after) bar.createDiv({ cls: "wi-cal-handle wi-handle-end", attr: { "data-mode": "end" } });
      }
      bar.addEventListener("pointerdown", (e) => startDrag(e, bar, sg.item, cal, weeks, ctx));
    }
    hidden.forEach((n, c) => {
      if (!n) return;
      const day = days[c];
      const more = row.createEl("button", { cls: "wi-cal-more", text: `+${n}` });
      more.style.gridColumn = String(c + 1);
      more.style.gridRow = String(MAX_LANES + 2);
      more.addEventListener("click", () => {
        const [yy, mm, dd] = day.split("-");
        new DayListModal(plugin.app, plugin, `${dd}/${mm}/${yy}`, byDay.get(day) ?? []).open();
      });
    });
  }
}

/** Arrastar a barra (move) ou uma borda (start/end). Clique sem arrastar abre a edição rápida. */
function startDrag(
  down: PointerEvent,
  bar: HTMLElement,
  item: Item,
  cal: HTMLElement,
  weeks: { el: HTMLElement; days: string[] }[],
  ctx: ViewContext,
): void {
  if (down.button !== 0) return;
  down.preventDefault();
  down.stopPropagation();
  const doc = bar.ownerDocument;
  const block = bar.closest(".wi-block");
  const handle = (down.target as HTMLElement).closest<HTMLElement>(".wi-cal-handle");
  const mode: DragMode = handle ? (handle.dataset.mode as DragMode) : "move";
  // trava o redesenho desde o clique e solta o campo focado (ver table.ts: startRowDrag)
  block?.addClass("wi-drag-active");
  const focused = doc.activeElement;
  if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();

  const dayAt = (x: number, yy: number): string => {
    let w = weeks[weeks.length - 1];
    for (const wk of weeks) {
      if (yy < wk.el.getBoundingClientRect().bottom) {
        w = wk;
        break;
      }
    }
    const r = w.el.getBoundingClientRect();
    const col = Math.max(0, Math.min(6, Math.floor(((x - r.left) / r.width) * 7)));
    return w.days[col];
  };
  const from = dayAt(down.clientX, down.clientY);
  let started = false;
  let delta = -Infinity;
  let previews: HTMLElement[] = [];

  /** A barra acompanha o cursor: um pedaço por semana que o novo intervalo cobre, já com as datas novas. */
  const preview = (next: Item | null) => {
    for (const p of previews) p.remove();
    previews = [];
    if (!next) return;
    const days = new Set(calendarDays(next, ctx.config.date_field));
    for (const wk of weeks) {
      const cols = wk.days.map((d, i) => (days.has(d) ? i : -1)).filter((i) => i >= 0);
      if (!cols.length) continue;
      const p = wk.el.createDiv({ cls: `wi-cal-bar wi-cal-preview wi-status-${item.status} wi-type-${item.type}` });
      p.style.gridColumn = `${cols[0] + 1} / ${cols[cols.length - 1] + 2}`;
      p.style.gridRow = bar.style.gridRow || "2";
      if (wk.days[0] > [...days][0]) p.addClass("wi-cont-before");
      if (wk.days[6] < [...days][days.size - 1]) p.addClass("wi-cont-after");
      p.createSpan({ cls: "wi-chip-title", text: item.title });
      p.createSpan({ cls: "wi-cal-preview-dates", text: fmtRange(next) });
      previews.push(p);
    }
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    if (!started) {
      if (Math.abs(e.clientX - down.clientX) < DRAG_THRESHOLD && Math.abs(e.clientY - down.clientY) < DRAG_THRESHOLD) return;
      started = true;
      bar.addClass("wi-dragging");
    }
    const d = diffDays(from, dayAt(e.clientX, e.clientY));
    if (d === delta) return;
    delta = d;
    preview({ ...item, ...calendarDrag(item, mode, delta) });
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    preview(null);
    bar.removeClass("wi-dragging");
    block?.removeClass("wi-drag-active");
    if (e.type !== "pointerup") return;
    if (!started) {
      void editItem(ctx.plugin, item);
      return;
    }
    if (delta !== 0 && delta !== -Infinity) guard(() => ctx.plugin.store.update(item.id, calendarDrag(item, mode, delta)));
  };
  // no documento: o soltar chega mesmo se o bloco for redesenhado no meio
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}
