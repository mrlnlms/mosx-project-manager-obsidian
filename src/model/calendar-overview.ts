// O que cada dia tem, para os modos Ano e Lista do calendário. Puro.
import { calendarRange } from "./calendar";
import { addDays, dayOf, timeOf } from "./dates";
import type { Item } from "./types";

export interface DayCount {
  due: number;
  meetings: number;
  items: Item[];
}

/**
 * Compromissos de cada dia do ano: reuniões no dia em que começam, o resto no prazo (ou no início,
 * se não há prazo). Nunca o período inteiro: uma tarefa de três meses pintaria noventa dias.
 * Horários reservados e itens cancelados não contam.
 */
export function yearCounts(items: Item[], year: number): Map<string, DayCount> {
  const byDay = new Map<string, DayCount>();
  for (const item of items) {
    const day = item.status === "cancelled" ? undefined : calendarRange(item, "end")?.from;
    if (!day?.startsWith(`${year}-`)) continue;
    let count = byDay.get(day);
    if (!count) byDay.set(day, (count = { due: 0, meetings: 0, items: [] }));
    if (item.type === "meeting") count.meetings++;
    else count.due++;
    count.items.push(item);
  }
  return byDay;
}

/** Tom do dia no ano. As faixas são fixas: a mesma cor vale a mesma quantidade em qualquer ano. */
export function dayLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count >= 5) return 4;
  if (count >= 3) return 3;
  return count === 2 ? 2 : count === 1 ? 1 : 0;
}

export type AgendaEntry =
  | { kind: "time"; item: Item; start: string; end: string | null }
  | { kind: "due" | "start"; item: Item };

export interface AgendaDay {
  day: string;
  entries: AgendaEntry[];
}

const KIND_RANK: Record<AgendaEntry["kind"], number> = { time: 0, due: 1, start: 2 };

/**
 * Os dias a partir de `from` que têm algo, em ordem. Em cada um: o que tem hora, os prazos e os inícios.
 * O que só atravessa o dia não aparece nele. Tarefa com horário no dia não repete ali o prazo nem o início.
 */
export function agenda(items: Item[], from: string): AgendaDay[] {
  const byDay = new Map<string, AgendaEntry[]>();
  const add = (day: string, entry: AgendaEntry) => {
    if (day < from) return;
    const list = byDay.get(day);
    if (list) list.push(entry);
    else byDay.set(day, [entry]);
  };
  for (const item of items) {
    const { start, end } = item;
    if (item.type === "meeting") {
      const at = start ?? end;
      if (at) add(dayOf(at), { kind: "time", item, start: at, end: start && end });
      continue;
    }
    const timed = new Set<string>();
    // outros tipos guardam os horários de quando eram tarefa, mas não os mostram
    if (item.type === "task")
      for (const slot of item.slots) {
        timed.add(dayOf(slot.start));
        add(dayOf(slot.start), { kind: "time", item, ...slot });
      }
    const due = end && dayOf(end);
    const begins = start && dayOf(start);
    if (due && !timed.has(due)) add(due, { kind: "due", item });
    if (begins && begins !== due && !timed.has(begins)) add(begins, { kind: "start", item });
  }
  return [...byDay]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, entries]) => ({ day, entries: entries.sort(compare) }));
}

function compare(a: AgendaEntry, b: AgendaEntry): number {
  if (a.kind === "time" && b.kind === "time" && a.start !== b.start) return a.start < b.start ? -1 : 1;
  return KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.item.title.localeCompare(b.item.title, "pt");
}

/** "14:00–15:30"; passa da meia-noite, "22:00–00:30"; com 24 h ou mais, o dia em que termina: "09:00 → 03/12". */
export function hoursLabel(start: string, end: string | null): string {
  const from = timeOf(start) ?? "";
  const to = end && timeOf(end);
  if (!end || !to || end <= start) return from;
  const last = dayOf(end);
  const day = dayOf(start);
  if (last === day || (last === addDays(day, 1) && to < from)) return `${from}–${to}`;
  return `${from} → ${last.slice(8)}/${last.slice(5, 7)}`;
}
