// Posicionamento de itens no calendário e no Gantt. Puro.
import { addDays, dayOf, diffDays, formatDate, parseDate } from "./dates";
import type { CalendarMode } from "../blocks/config";
import type { PlanPart } from "./plan";
import type { Item, Status } from "./types";

export type DateField = "start" | "end" | "span";

/** Primeiro e último dia que o item ocupa no calendário. Null = sem data. */
export function calendarRange(item: Item, field: DateField): { from: string; to: string } | null {
  const { start, end } = item;
  const first = start ?? end;
  const last = end ?? start;
  if (!first || !last) return null;
  if (field === "span") {
    const range = { from: dayOf(first), to: dayOf(last) };
    return range.from <= range.to ? range : null;
  }
  // end: reunião fica no dia em que começa; o resto, no prazo
  const day = dayOf(field === "start" || item.type === "meeting" ? first : last);
  return { from: day, to: day };
}

/** Dias ("YYYY-MM-DD") que o item ocupa no calendário. Vazio = sem data. */
export function calendarDays(item: Item, field: DateField): string[] {
  const range = calendarRange(item, field);
  return range ? Array.from({ length: diffDays(range.from, range.to) + 1 }, (_, i) => addDays(range.from, i)) : [];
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

/** Primeiro dia da semana de `day`; weekStart: 0 = domingo, 1 = segunda. */
export function startOfWeek(day: string, weekStart: 0 | 1): string {
  return addDays(day, -((parseDate(day).getDay() - weekStart + 7) % 7));
}

/** O mês "YYYY-MM" que vem `delta` meses depois. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  return formatDate(new Date(y, m - 1 + delta, 1)).slice(0, 7);
}

/** Os dias que o modo mostra em volta de `day`. Sem fim de semana, a semana fica com cinco e "N dias" conta só os úteis. */
export function periodDays(mode: "day" | "days" | "week", day: string, weekStart: 0 | 1, count: number, weekends: boolean): string[] {
  if (mode === "day") return [day];
  const visible = (d: string) => weekends || !isWeekend(d);
  if (mode === "week") return Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(day, weekStart), i)).filter(visible);
  const days: string[] = [];
  for (let d = day; days.length < count; d = addDays(d, 1)) if (visible(d)) days.push(d);
  return days;
}

/** O dia em que o modo fica ao avançar `delta` períodos. */
export function shiftPeriod(mode: Exclude<CalendarMode, "month">, day: string, delta: number, count: number, weekends: boolean): string {
  // 29 de fevereiro iria para 1º de março
  if (mode === "year") return `${Number(day.slice(0, 4)) + delta}-${day.slice(5) === "02-29" ? "02-28" : day.slice(5)}`;
  if (mode === "days" && !weekends) {
    let to = day;
    while (isWeekend(to)) to = addDays(to, 1);
    for (let left = Math.abs(delta) * count; left > 0; ) {
      to = addDays(to, Math.sign(delta));
      if (!isWeekend(to)) left--;
    }
    return to;
  }
  return addDays(day, delta * (mode === "day" ? 1 : mode === "days" ? count : 7));
}

export function isWeekend(day: string): boolean {
  return parseDate(day).getDay() % 6 === 0;
}

/** Número ISO da semana: a primeira do ano é a que tem a primeira quinta-feira. */
export function weekNumber(day: string): number {
  const thursday = addDays(startOfWeek(day, 1), 3);
  return Math.floor(diffDays(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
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

/** O eixo do Gantt vai até aqui em volta de hoje: um ano errado no arquivo faria o desenho travar. */
const AXIS_DAYS = 3660;

/** As datas que o eixo do Gantt abrange, em ordem; a barra de quem passa disso sai pela borda. */
export function axisDates(dates: string[], today: string): string[] {
  return dates.filter((d) => Math.abs(diffDays(today, d)) <= AXIS_DAYS).sort();
}

/**
 * Período do eixo do Gantt: semanas ou meses completos, com mais um livre de cada lado para
 * puxar as barras. Na escala de dias, três de cada lado.
 */
export function withMargin(first: string, last: string, zoom: "day" | "week" | "month"): { from: string; to: string } {
  const a = parseDate(first);
  const b = parseDate(last);
  if (zoom === "month") return { from: formatDate(new Date(a.getFullYear(), a.getMonth() - 1, 1)), to: formatDate(new Date(b.getFullYear(), b.getMonth() + 2, 0)) };
  if (zoom === "day") return { from: addDays(first, -3), to: addDays(last, 3) };
  const sinceMonday = (d: Date) => (d.getDay() + 6) % 7;
  return { from: addDays(first, -sinceMonday(a) - 7), to: addDays(last, 13 - sinceMonday(b)) };
}

/**
 * Período marcado na linha do Gantt, de um dia a outro em qualquer direção. Item que já tem
 * uma das datas parte dela: marcar outro dia completa o período.
 */
export function drawnDates(item: Item, from: string, to: string): { start: string; end: string } {
  const known = item.start ?? item.end;
  const a = known ? dayOf(known) : from;
  return a <= to ? { start: a, end: to } : { start: to, end: a };
}

/** Onde escrever o nome de um item no eixo do Cronograma. */
export interface NamePlace {
  /** `past` e `next` = a barra ficou para trás ou ainda não apareceu. */
  at: "bar" | "past" | "next";
  x: number;
  /** Até onde o nome pode ir. */
  max: number;
}

const NAME_PAD = 8;

/**
 * O nome começa sempre no começo da barra e, se não couber, passa da ponta. No trecho rolado
 * (`left` a `left + room`) ele acompanha a barra; com ela fora da tela, fica na borda.
 */
export function placeName(bar: { start: number; end: number }, left: number, room: number): NamePlace {
  const right = left + room;
  const next = bar.start + NAME_PAD >= right; // só uma ponta à vista não comporta o nome
  const x = Math.max(next ? left : bar.start, left) + NAME_PAD;
  return { at: next ? "next" : bar.end <= left ? "past" : "bar", x, max: Math.max(0, right - x) };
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

/**
 * Datas ao arrastar no calendário, como nos apps de calendário: `move` desloca o item inteiro;
 * `start`/`end` esticam ou encolhem pelas bordas. Item de um dia só (só início ou só fim)
 * ganha as duas datas ao ser esticado. Horários são mantidos; uma borda não cruza a outra.
 */
export function calendarDrag(item: Item, mode: DragMode, days: number): { start: string | null; end: string | null } {
  const { start, end } = item;
  if (mode === "move") return { start: start && shift(start, days), end: end && shift(end, days) };
  const s0 = (start ?? end) as string;
  const e0 = (end ?? start) as string;
  if (mode === "start") {
    let s = shift(s0, days);
    if (dayOf(s) > dayOf(e0)) s = dayOf(e0) + s0.slice(10);
    if (s > e0) s = e0;
    return { start: s, end: e0 };
  }
  let e = shift(e0, days);
  if (dayOf(e) < dayOf(s0)) e = dayOf(s0) + e0.slice(10);
  if (e < s0) e = s0;
  return { start: s0, end: e };
}

/** `slot` = horário reservado num dia fora do período do item; `slot` diz qual. */
export interface SlotPart {
  kind: "slot";
  from: string;
  to: string;
  slot: number;
}

/** Um dia por horário reservado que a barra do item ainda não cobre: sem isto ele sumiria do mês. */
export function slotParts(item: Item, own: { from: string; to: string } | null): SlotPart[] {
  if (item.type !== "task") return [];
  const seen = new Set<string>();
  return item.slots.flatMap(({ start }, slot) => {
    const day = dayOf(start);
    if (seen.has(day) || (own && own.from <= day && day <= own.to)) return [];
    seen.add(day);
    return [{ kind: "slot" as const, from: day, to: day, slot }];
  });
}

/** Um trecho da faixa de um item: as datas dele, a diferença para o planejado dentro ou um horário reservado. */
export interface WeekPiece {
  kind: "own" | PlanPart["kind"] | "slot";
  slot?: number;
  from: number;
  to: number;
  /** Continua antes/depois desta semana. */
  before: boolean;
  after: boolean;
}

export interface WeekSegment {
  item: Item;
  pieces: WeekPiece[];
  /** Colunas da semana (0–6), inclusive. */
  from: number;
  to: number;
  lane: number;
  /** O item continua antes/depois desta semana. */
  before: boolean;
  after: boolean;
}

/**
 * Barras de uma semana do calendário: cada item vira um segmento contínuo entre o primeiro
 * e o último dia em que aparece na semana, em faixas sem sobreposição. Quem começa antes fica em
 * cima, pelo período inteiro (com o que passa do prazo) e não só o da semana: assim a ordem é a mesma
 * em todas. No mesmo dia: o mais longo, tipo, reunião por horário, título. Feitos e cancelados vêm
 * depois de todos: na semana cheia, são os primeiros a sair da vista. `week` pode pular dias (o fim de
 * semana): o que só está neles não vira segmento.
 */
export function weekSegments(week: string[], items: Item[], field: DateField, partsOf: (item: Item) => (PlanPart | SlotPart)[] = () => [], isDone: (s: Status) => boolean = (s) => s === "done"): WeekSegment[] {
  const segs: (Omit<WeekSegment, "lane"> & { start: string; length: number })[] = [];
  for (const item of items) {
    const own = calendarRange(item, field);
    const all = [...(own ? [{ kind: "own" as const, ...own }] : []), ...partsOf(item)];
    const pieces = all.flatMap(({ kind, from: a, to: z, ...rest }): WeekPiece[] => {
      const inside = week.flatMap((d, i) => (d >= a && d <= z ? [i] : []));
      if (!inside.length) return [];
      const [from, to] = [inside[0], inside[inside.length - 1]];
      return [{ ...rest, kind, from, to, before: a < week[from], after: z > week[to] }];
    });
    if (!pieces.length) continue;
    const start = all.reduce((d, p) => (p.from < d ? p.from : d), all[0].from);
    const end = all.reduce((d, p) => (p.to > d ? p.to : d), all[0].to);
    segs.push({
      item,
      start,
      length: diffDays(start, end),
      pieces,
      from: Math.min(...pieces.map((p) => p.from)),
      to: Math.max(...pieces.map((p) => p.to)),
      before: pieces.some((p) => p.before),
      after: pieces.some((p) => p.after),
    });
  }
  const isOver = ({ status }: Item) => status === "cancelled" || isDone(status);
  segs.sort((x, y) => {
    const over = Number(isOver(x.item)) - Number(isOver(y.item));
    if (over) return over;
    if (x.start !== y.start) return x.start < y.start ? -1 : 1;
    if (x.length !== y.length) return y.length - x.length;
    const rx = TYPE_RANK[x.item.type];
    const ry = TYPE_RANK[y.item.type];
    if (rx !== ry) return rx - ry;
    const tx = x.item.type === "meeting" ? (x.item.start ?? "") : "";
    const ty = y.item.type === "meeting" ? (y.item.start ?? "") : "";
    return tx !== ty ? (tx < ty ? -1 : 1) : x.item.title.localeCompare(y.item.title, "pt");
  });
  const used: boolean[][] = [];
  return segs.map((sg) => {
    let lane = 0;
    for (; ; lane++) {
      const row = (used[lane] ??= []);
      let free = true;
      for (let c = sg.from; c <= sg.to; c++) if (row[c]) free = false;
      if (free) {
        for (let c = sg.from; c <= sg.to; c++) row[c] = true;
        break;
      }
    }
    return { ...sg, lane };
  });
}

/** Quem fica acima no calendário quando o período é o mesmo. */
const TYPE_RANK: Record<Item["type"], number> = { project: 0, activity: 1, meeting: 2, task: 3 };

/** Seta de dependência em conflito: o dependente começa antes de o pré-requisito terminar. */
export function dependencyConflict(pre: Item, dep: Item): boolean {
  const preEnd = pre.end ?? pre.start;
  const depStart = dep.start ?? dep.end;
  return !!preEnd && !!depStart && dayOf(depStart) < dayOf(preEnd);
}
