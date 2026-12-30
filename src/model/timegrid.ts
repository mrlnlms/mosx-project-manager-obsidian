// Horários na grade do calendário (Dia, Dias e Semana). Puro.
import type { DragMode } from "./calendar";
import { addDays, DATETIME_RE, dayOf, diffDays } from "./dates";
import type { Item } from "./types";

export const DAY_MINUTES = 1440;
export const SNAP = 15;

/** Um horário na grade: a reunião inteira (slot null) ou um dos horários da tarefa (posição em item.slots). */
export interface TimeBlock {
  item: Item;
  slot: number | null;
  start: string;
  end: string;
}

/** O trecho de um bloco num dia. */
export interface PlacedBlock extends TimeBlock {
  /** Minutos desde a meia-noite, 0 a 1440. */
  from: number;
  to: number;
  /** Coluna em que fica (0…), quantas colunas o grupo tem, e quantas ele ocupa. */
  column: number;
  columns: number;
  span: number;
  /** Continua do dia anterior / no seguinte. */
  before: boolean;
  after: boolean;
}

/** Minutos desde a meia-noite: "…T14:30" → 870. */
export function minutesOf(datetime: string): number {
  return Number(datetime.slice(11, 13)) * 60 + Number(datetime.slice(14, 16));
}

/** O horário a `minutes` da meia-noite de `day`; negativo ou de 1440 em diante cai em outro dia. */
export function at(day: string, minutes: number): string {
  const days = Math.floor(minutes / DAY_MINUTES);
  const rest = minutes - days * DAY_MINUTES;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${addDays(day, days)}T${pad(Math.floor(rest / 60))}:${pad(rest % 60)}`;
}

export function addMinutes(datetime: string, minutes: number): string {
  return at(dayOf(datetime), minutesOf(datetime) + minutes);
}

/** Minutos de a até b na hora do relógio: um dia tem sempre 1440, mesmo na virada do horário de verão. */
export function minutesBetween(a: string, b: string): number {
  return diffDays(a, b) * DAY_MINUTES + minutesOf(b) - minutesOf(a);
}

/** O múltiplo de `step` mais próximo. */
export function snap(minutes: number, step = SNAP): number {
  return Math.round(minutes / step) * step;
}

/** Com hora e existente: 30 de fevereiro ou 25:00 mudariam de lugar na conta. */
const isTime = (s: string | null): s is string => !!s && DATETIME_RE.test(s) && addMinutes(s, 0) === s;

const isPeriod = (p: { start: string | null; end: string | null }): p is { start: string; end: string } =>
  isTime(p.start) && isTime(p.end) && p.start <= p.end;

/** Reunião de 24 h ou mais fica na faixa "dia todo". */
export function isAllDayMeeting(item: Item): boolean {
  if (item.type !== "meeting") return false;
  const { start, end } = item;
  return isPeriod({ start, end }) && minutesBetween(start as string, end as string) >= DAY_MINUTES;
}

/** Todos os horários: reuniões com hora com menos de 24 h, e slots de tarefas. O que é incoerente fica de fora. */
export function timeBlocks(items: Item[]): TimeBlock[] {
  const out: TimeBlock[] = [];
  for (const item of items) {
    if (item.type === "meeting") {
      const period = { start: item.start, end: item.end };
      if (isPeriod(period) && minutesBetween(period.start, period.end) < DAY_MINUTES) out.push({ item, slot: null, ...period });
    } else if (item.type === "task") {
      item.slots.forEach((s, slot) => {
        if (isPeriod(s)) out.push({ item, slot, start: s.start, end: s.end });
      });
    }
  }
  return out;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** O trecho de um bloco com a altura desenhada, que é a que conta na sobreposição. */
interface Drawn {
  block: PlacedBlock;
  bottom: number;
}

/**
 * Os blocos de um dia, lado a lado quando se sobrepõem: cada um vai para a primeira coluna livre
 * e se estende às da direita que estiverem livres durante todo ele.
 */
export function placeDay(day: string, blocks: TimeBlock[], minHeight = 0): PlacedBlock[] {
  const midnight = `${day}T00:00`;
  const next = `${addDays(day, 1)}T00:00`;
  const placed = blocks
    // o que acaba à meia-noite é só do dia anterior; o de duração zero é do dia em que está
    .filter((b) => b.start < next && (b.end > midnight || b.start === midnight))
    .sort(
      (a, b) =>
        compare(a.start, b.start) ||
        compare(b.end, a.end) ||
        a.item.title.localeCompare(b.item.title, "pt") ||
        compare(a.item.id, b.item.id) ||
        (a.slot ?? 0) - (b.slot ?? 0),
    )
    .map((b): PlacedBlock => {
      const before = b.start < midnight;
      return {
        ...b,
        from: before ? 0 : minutesOf(b.start),
        to: b.end >= next ? DAY_MINUTES : minutesOf(b.end),
        column: 0,
        columns: 1,
        span: 1,
        before,
        after: b.end > next,
      };
    });

  let columns: Drawn[][] = [];
  let groupEnd = 0;
  const closeGroup = () => {
    columns.forEach((column, c) => {
      for (const { block, bottom } of column) {
        block.columns = columns.length;
        while (c + block.span < columns.length && isFree(columns[c + block.span], block.from, bottom)) block.span++;
      }
    });
    columns = [];
  };
  for (const block of placed) {
    if (block.from >= groupEnd) closeGroup();
    // ao menos um minuto: dois pontos no mesmo instante não podem ficar um sobre o outro
    const bottom = Math.max(block.to, block.from + Math.max(minHeight, 1));
    const free = columns.findIndex((column) => column[column.length - 1].bottom <= block.from);
    block.column = free < 0 ? columns.length : free;
    (columns[block.column] ??= []).push({ block, bottom });
    groupEnd = Math.max(groupEnd, bottom);
  }
  closeGroup();
  return placed;
}

/** Nada na coluna entre `from` e `bottom`. Os blocos dela estão em ordem e não se sobrepõem: basta o último que começa antes de `bottom`. */
function isFree(column: Drawn[], from: number, bottom: number): boolean {
  let low = 0;
  let high = column.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (column[mid].block.from < bottom) low = mid + 1;
    else high = mid;
  }
  return low === 0 || column[low - 1].bottom <= from;
}

/** Novas pontas ao arrastar: move desloca as duas; start/end mudam uma, com no mínimo SNAP de duração, sem cruzar. */
export function dragBlock(block: { start: string; end: string }, mode: DragMode, days: number, minutes: number): { start: string; end: string } {
  const { start, end } = block;
  const delta = days * DAY_MINUTES + minutes;
  // sem deslocamento nada muda, nem o bloco que já era mais curto que o mínimo
  if (!delta) return { start, end };
  if (mode === "move") return { start: addMinutes(start, delta), end: addMinutes(end, delta) };
  if (mode === "start") {
    const moved = addMinutes(start, delta);
    const latest = addMinutes(end, -SNAP);
    return { start: moved < latest ? moved : latest, end };
  }
  const moved = addMinutes(end, delta);
  const earliest = addMinutes(start, SNAP);
  return { start, end: moved > earliest ? moved : earliest };
}

/**
 * Período marcado no vazio, em qualquer direção, encaixado em SNAP e nunca vazio; fica dentro do dia.
 * Abre para fora até o encaixe: o ponto em que se clicou está sempre dentro do período.
 */
export function drawnBlock(day: string, a: number, b: number): { start: string; end: string } {
  const from = Math.min(Math.max(Math.floor(Math.min(a, b) / SNAP) * SNAP, 0), DAY_MINUTES - SNAP);
  const to = Math.min(Math.max(Math.ceil(Math.max(a, b) / SNAP) * SNAP, from + SNAP), DAY_MINUTES);
  return { start: at(day, from), end: at(day, to) };
}
