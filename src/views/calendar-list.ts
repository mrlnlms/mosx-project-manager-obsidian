// Calendário, modo Lista: os dias que têm algo, em sequência.
import { agenda, hoursLabel, type AgendaDay, type AgendaEntry } from "../model/calendar-overview";
import { diffDays, parseDate } from "../model/dates";
import { emptyState, opensInPanel, orphanMark, shortPath, statusBadge, typeIcon, type ViewContext, statusKey } from "./shared";

/** Dias com algo por vez; "Mostrar mais" abre outros tantos. */
const PAGE = 30;
const DATE = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const WEEKDAY = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });

/** Os dias a partir de `from`, em sequência. */
export function renderList(el: HTMLElement, ctx: ViewContext, opts: { from: string; openDay: (day: string) => void }): void {
  const { state, today, plugin } = ctx;
  const { index } = plugin.store;
  const days = agenda(ctx.rows.map((r) => r.item), opts.from);
  if (!days.length) {
    emptyState(el, "Nada com data daqui para a frente.");
    return;
  }

  const root = el.createDiv({ cls: "wi-list" });
  const body = root.createDiv({ cls: "wi-list-body" });

  const drawDay = ({ day, entries }: AgendaDay) => {
    const box = body.createDiv({ cls: "wi-list-day", attr: { "data-day": day } });
    const head = box.createEl("button", { cls: "wi-list-head", attr: { "data-wi-key": `list:${day}` } });
    const date = parseDate(day);
    const year = day.slice(0, 4);
    head.createSpan({ cls: "wi-list-date", text: DATE.format(date) + (year === today.slice(0, 4) ? "" : ` de ${year}`) });
    head.createSpan({ cls: "wi-list-weekday", text: WEEKDAY.format(date) });
    const distance = diffDays(today, day);
    if (distance === 0 || distance === 1) head.createSpan({ cls: "wi-list-near", text: distance ? "amanhã" : "hoje" });
    head.toggleClass("mod-today", distance === 0);
    head.addEventListener("click", () => opts.openDay(day));
    for (const entry of entries) drawEntry(box, entry);
  };

  const drawEntry = (box: HTMLElement, entry: AgendaEntry) => {
    const { item } = entry;
    const row = box.createDiv({ cls: `wi-list-row wi-status-${statusKey(ctx.plugin, item.status)}` });
    const when = entry.kind === "time" ? hoursLabel(entry.start, entry.end) : entry.kind === "due" ? "Prazo" : "Começa";
    row.createSpan({ cls: `wi-list-when mod-${entry.kind}`, text: when });
    typeIcon(row, item.type);
    row.createSpan({ cls: "wi-list-title", text: item.title });
    orphanMark(row, index, item);
    const path = shortPath(index, item);
    if (path) row.createSpan({ cls: "wi-list-path", text: path });
    statusBadge(row, ctx.plugin, item.status);
    opensInPanel(row, item, ctx);
  };

  let shown = 0;
  const showUntil = (count: number) => {
    for (const day of days.slice(shown, count)) drawDay(day);
    shown = Math.min(count, days.length);
  };
  showUntil(state.listDays ?? PAGE);
  if (shown === days.length) return;

  const more = root.createEl("button", { cls: "wi-list-more", text: "Mostrar mais", attr: { "data-wi-key": "list:more" } });
  more.addEventListener("click", () => {
    const next = days[shown].day;
    showUntil(shown + PAGE);
    state.listDays = shown;
    if (shown < days.length) return;
    // o botão some: quem usa o teclado continua do primeiro dia que entrou
    more.remove();
    body.querySelector<HTMLElement>(`[data-day="${next}"] > .wi-list-head`)?.focus({ preventScroll: true });
  });
}
