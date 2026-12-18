// Posicionamento de itens no calendário e no Gantt (SPEC §6.2). Puro.
import { addDays, dayOf, diffDays, formatDate } from "./dates";
import type { Item } from "./types";

export type DateField = "start" | "end" | "span";

/** Dias ("YYYY-MM-DD") que o item ocupa no calendário. Vazio = sem data. */
export function calendarDays(item: Item, field: DateField): string[] {
  const { start, end } = item;
  if (!start && !end) return [];
  if (field === "span") {
    if (start && end) {
      const out: string[] = [];
      const a = dayOf(start);
      const n = diffDays(a, dayOf(end));
      for (let i = 0; i <= n; i++) out.push(addDays(a, i));
      return out;
    }
    return [dayOf((start ?? end) as string)];
  }
  if (field === "start") return [dayOf((start ?? end) as string)];
  // end (padrão): reunião no dia de start; demais no prazo; só start → start
  if (item.type === "meeting") return [dayOf((start ?? end) as string)];
  return [dayOf((end ?? start) as string)];
}

export interface Placement {
  byDay: Map<string, Item[]>;
  undated: number;
}

export function placeOnCalendar(items: Item[], field: DateField): Placement {
  const byDay = new Map<string, Item[]>();
  let undated = 0;
  for (const it of items) {
    const days = calendarDays(it, field);
    if (!days.length) undated++;
    for (const d of days) {
      let list = byDay.get(d);
      if (!list) byDay.set(d, (list = []));
      list.push(it);
    }
  }
  // no dia: reuniões primeiro, por horário; depois o resto, por título
  const key = (i: Item) => (i.type === "meeting" ? `0${i.start ?? ""}` : "1");
  for (const list of byDay.values())
    list.sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return ka !== kb ? (ka < kb ? -1 : 1) : a.title.localeCompare(b.title, "pt");
    });
  return { byDay, undated };
}

/**
 * Semanas do mês (cada uma com 7 dias "YYYY-MM-DD"), começando em weekStart
 * (0 = domingo, 1 = segunda).
 */
export function monthGrid(year: number, month1: number, weekStart: 0 | 1): string[][] {
  const first = new Date(year, month1 - 1, 1);
  const offset = (first.getDay() - weekStart + 7) % 7;
  const start = new Date(year, month1 - 1, 1 - offset);
  const lastDay = new Date(year, month1, 0).getDate();
  const weeks = Math.ceil((offset + lastDay) / 7);
  const out: string[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row: string[] = [];
    for (let d = 0; d < 7; d++) row.push(formatDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d)));
    out.push(row);
  }
  return out;
}

export type GanttShape = "bar" | "milestone" | "point" | "none";

/** Forma e intervalo (dias inteiros, inclusive) de um item no Gantt. */
export function ganttSpan(item: Item): { shape: GanttShape; from: string | null; to: string | null } {
  const { start, end } = item;
  if (item.type === "meeting" && start) return { shape: "bar", from: dayOf(start), to: dayOf(start) };
  if (start && end) return { shape: "bar", from: dayOf(start), to: dayOf(end) };
  if (end) return { shape: "milestone", from: dayOf(end), to: dayOf(end) };
  if (start) return { shape: "point", from: dayOf(start), to: dayOf(start) };
  return { shape: "none", from: null, to: null };
}

export type DragMode = "move" | "start" | "end";

function shift(s: string, days: number): string {
  return addDays(dayOf(s), days) + s.slice(10);
}

/**
 * Novas datas ao arrastar no Gantt `days` dias. `move` desloca as duas datas;
 * `start`/`end` mudam só uma, sem passar da outra. Reunião sempre se move inteira
 * (mantém os horários). Item só com end/start move a data que tem.
 */
export function dragDates(item: Item, mode: DragMode, days: number): { start: string | null; end: string | null } {
  const { start, end } = item;
  if (mode === "move" || item.type === "meeting" || !start || !end)
    return { start: start && shift(start, days), end: end && shift(end, days) };
  if (mode === "start") {
    const s = shift(start, days);
    return { start: s > end ? end : s, end };
  }
  const e = shift(end, days);
  return { start, end: e < start ? start : e };
}

/** Seta de dependência em conflito: o dependente começa antes de o pré-requisito terminar. */
export function dependencyConflict(pre: Item, dep: Item): boolean {
  const preEnd = pre.end ?? pre.start;
  const depStart = dep.start ?? dep.end;
  return !!preEnd && !!depStart && dayOf(depStart) < dayOf(preEnd);
}
