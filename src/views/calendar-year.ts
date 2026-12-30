// Calendário, modo Ano: doze meses pequenos, com a cor de cada dia pela quantidade de prazos e reuniões.
import { monthGrid } from "../model/calendar";
import { dayLevel, yearCounts, type DayCount } from "../model/calendar-overview";
import { addDays, parseDate } from "../model/dates";
import type { ViewContext } from "./shared";

/** Nomes na dica de um dia; o resto vira "+N". */
const TIP_NAMES = 5;
const MONTH = new Intl.DateTimeFormat("pt-BR", { month: "long" });
const INITIAL = new Intl.DateTimeFormat("pt-BR", { weekday: "narrow" });
/** Dias que cada seta do teclado anda. */
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function renderYear(el: HTMLElement, ctx: ViewContext, opts: { year: number; weekStart: 0 | 1; openDay: (day: string) => void; openMonth: (month: string) => void }): void {
  const { year, weekStart, openDay, openMonth } = opts;
  const counts = yearCounts(ctx.rows.map((r) => r.item), year);
  /** O Tab para num dia só, e as setas andam entre os outros. */
  const tabDay = ctx.today.startsWith(`${year}-`) ? ctx.today : `${year}-01-01`;

  const root = el.createDiv({ cls: "wi-year" });
  const grid = root.createDiv({ cls: "wi-year-grid" });
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, "0")}`;
    const name = MONTH.format(new Date(year, m - 1, 1));
    const weeks = monthGrid(year, m, weekStart);
    const box = grid.createDiv({ cls: "wi-year-month" });
    box.createEl("button", { cls: "wi-year-name", text: name, attr: { "data-month": month, "data-wi-key": `year:${month}` } });
    const days = box.createDiv({ cls: "wi-year-days" });
    for (const day of weeks[0]) days.createSpan({ cls: "wi-year-weekday", text: INITIAL.format(parseDate(day)), attr: { "aria-hidden": "true" } });
    // os dias de outro mês ficam vazios: nenhum aparece duas vezes no ano
    for (const day of weeks.flat()) {
      if (!day.startsWith(month)) continue;
      const count = counts.get(day);
      const number = Number(day.slice(8));
      const label = `${number} de ${name}: ${describe(count)}`;
      const cell = days.createEl("button", {
        cls: `wi-year-day wi-year-level-${dayLevel(count?.items.length ?? 0)}`,
        text: String(number),
        attr: { "data-day": day, "data-wi-key": `year:${day}`, "aria-label": label, tabindex: day === tabDay ? "0" : "-1" },
      });
      if (number === 1) cell.style.gridColumnStart = String(weeks[0].indexOf(day) + 1);
      if (count) cell.title = [label, ...names(count)].join("\n");
      if (day === ctx.today) {
        cell.addClass("wi-year-today");
        cell.setAttr("aria-current", "date");
      }
    }
  }

  const legend = root.createDiv({ cls: "wi-year-legend" });
  legend.createSpan({ text: "Prazos e reuniões:" });
  legend.createSpan({ text: "menos" });
  for (const n of [0, 1, 2, 3, 5]) legend.createSpan({ cls: `wi-year-swatch wi-year-level-${dayLevel(n)}`, attr: { "aria-hidden": "true" } });
  legend.createSpan({ text: "mais" });

  grid.addEventListener("click", (e) => {
    const { day, month } = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset ?? {};
    if (day) openDay(day);
    else if (month) openMonth(month);
  });
  grid.addEventListener("focusin", (e) => {
    const cell = e.target as HTMLElement;
    if (!cell.dataset.day) return;
    grid.querySelector('.wi-year-day[tabindex="0"]')?.setAttribute("tabindex", "-1");
    cell.setAttribute("tabindex", "0");
  });
  grid.addEventListener("keydown", (e) => {
    const { day } = (e.target as HTMLElement).dataset;
    const step = STEPS[e.key];
    if (!day || !step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const next = grid.querySelector<HTMLElement>(`[data-day="${addDays(day, step)}"]`);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  });
}

/** "3 prazos, 1 reunião". */
function describe(count: DayCount | undefined): string {
  if (!count) return "nada marcado";
  const { due, meetings } = count;
  return [due && `${due} ${due === 1 ? "prazo" : "prazos"}`, meetings && `${meetings} ${meetings === 1 ? "reunião" : "reuniões"}`].filter(Boolean).join(", ");
}

function names({ items }: DayCount): string[] {
  const shown = items.slice(0, TIP_NAMES).map((i) => i.title);
  return items.length > TIP_NAMES ? [...shown, `+${items.length - TIP_NAMES}`] : shown;
}
