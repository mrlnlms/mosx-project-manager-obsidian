// Calendário mensal (SPEC §6.2).
import { setIcon } from "obsidian";
import { monthGrid, placeOnCalendar } from "../model/calendar";
import { timeOf } from "../model/dates";
import type { Item } from "../model/types";
import { DayListModal, QuickEditModal } from "../ui/quick-edit";
import { type ViewContext } from "./shared";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MAX_CHIPS = 3;

export function renderCalendar(el: HTMLElement, ctx: ViewContext): void {
  const { plugin, state } = ctx;
  const weekStart = plugin.settings.weekStart;
  const month = state.month ?? ctx.today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const { byDay, undated } = placeOnCalendar(
    ctx.rows.map((r) => r.item),
    ctx.config.date_field,
  );

  const redraw = (next: string | null) => {
    state.month = next;
    el.empty();
    renderCalendar(el, ctx);
  };
  const shift = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    redraw(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const head = el.createDiv({ cls: "wi-cal-head" });
  const nav = (icon: string, label: string, fn: () => void) => {
    const b = head.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label } });
    setIcon(b, icon);
    b.addEventListener("click", fn);
  };
  nav("chevron-left", "Mês anterior", () => shift(-1));
  head.createSpan({ cls: "wi-cal-title", text: `${MONTHS[m - 1]} de ${y}` });
  nav("chevron-right", "Próximo mês", () => shift(1));
  const todayBtn = head.createEl("button", { cls: "wi-cal-today", text: "Hoje" });
  todayBtn.addEventListener("click", () => redraw(null));
  if (undated) head.createSpan({ cls: "wi-cal-undated wi-muted", text: `${undated} sem data (fora do calendário)` });

  const grid = el.createDiv({ cls: "wi-cal-grid" });
  for (let i = 0; i < 7; i++) grid.createDiv({ cls: "wi-cal-weekday", text: WEEKDAYS[(weekStart + i) % 7] });

  for (const week of monthGrid(y, m, weekStart)) {
    for (const day of week) {
      const cell = grid.createDiv({ cls: "wi-cal-day", attr: { "data-day": day } });
      if (day.slice(0, 7) !== month) cell.addClass("wi-cal-out");
      if (day === ctx.today) cell.addClass("wi-cal-is-today");
      cell.createDiv({ cls: "wi-cal-num", text: String(Number(day.slice(8))) });
      const items = byDay.get(day) ?? [];
      for (const it of items.slice(0, MAX_CHIPS)) chip(cell, it, ctx);
      if (items.length > MAX_CHIPS) {
        const more = cell.createEl("button", { cls: "wi-cal-more", text: `+${items.length - MAX_CHIPS}` });
        more.addEventListener("click", () => {
          const [yy, mm, dd] = day.split("-");
          new DayListModal(plugin.app, plugin, `${dd}/${mm}/${yy}`, items).open();
        });
      }
    }
  }
}

function chip(cell: HTMLElement, it: Item, ctx: ViewContext): void {
  const c = cell.createDiv({ cls: `wi-chip wi-status-${it.status} wi-type-${it.type}`, attr: { "data-id": it.id } });
  const t = it.type === "meeting" && it.start ? timeOf(it.start) : null;
  if (t) c.createSpan({ cls: "wi-chip-time", text: t });
  c.createSpan({ cls: "wi-chip-title", text: it.title });
  c.title = ctx.plugin.store.index.pathOf(it.id).text;
  c.addEventListener("click", () => new QuickEditModal(ctx.plugin, it).open());
}
