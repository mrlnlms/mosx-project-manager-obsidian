// Horários reservados das tarefas. Puro.
import { addDays, DATETIME_RE, dayOf, formatDate } from "./dates";
import type { Item, Slot } from "./types";

/** Antes disto é ano digitado pela metade (0026). */
export const MIN_DATE = "1900";

const pad = (n: number) => String(n).padStart(2, "0");

/** O que há de errado num horário; null = nada. */
export function slotError({ start, end }: Slot): string | null {
  for (const v of [start, end]) {
    if (!DATETIME_RE.test(v)) return `Horário inválido: "${v}" (esperado AAAA-MM-DDTHH:mm).`;
    if (v < MIN_DATE) return `Confira o ano do horário: "${v.slice(0, 4)}".`;
  }
  return start < end ? null : "O início do horário precisa ser antes do fim.";
}

/** Em ordem de início e sem repetidos. Só leva `start` e `end`. */
export function sortSlots(slots: readonly Slot[]): Slot[] {
  const byKey = new Map(slots.map(({ start, end }) => [`${start}/${end}`, { start, end }]));
  return [...byKey].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, s]) => s);
}

/** Os horários que dá para entender num valor lido do arquivo. */
export function readSlots(raw: unknown): Slot[] {
  if (!Array.isArray(raw)) return [];
  const isSlot = (v: unknown): v is Slot => {
    if (typeof v !== "object" || v === null) return false;
    const { start, end } = v as Partial<Record<keyof Slot, unknown>>;
    return typeof start === "string" && typeof end === "string" && !slotError({ start, end });
  };
  return sortSlots(raw.filter(isSlot));
}

/**
 * Os dias reservados de uma tarefa sem início nem fim, em ordem e com os seguidos juntos: é onde ela aparece no
 * Cronograma e no planejado de quem a contém. Vazio quando ela tem alguma data, que é a que vale.
 */
export function slotDays({ type, start, end, slots }: Item): { from: string; to: string }[] {
  if (type !== "task" || start || end) return [];
  const out: { from: string; to: string }[] = [];
  for (const s of sortSlots(slots)) {
    const from = dayOf(s.start);
    // até a meia-noite ainda é o dia anterior
    const to = s.end.endsWith("T00:00") ? addDays(dayOf(s.end), -1) : dayOf(s.end);
    const last = out[out.length - 1];
    if (last && from <= addDays(last.to, 1)) last.to = to > last.to ? to : last.to;
    else out.push({ from, to });
  }
  return out;
}

/** No frontmatter, cada horário é um texto "início/fim": o Obsidian mostra e edita como lista. */
export function slotsToText(slots: readonly Slot[]): string[] {
  return slots.map(({ start, end }) => `${start}/${end}`);
}

export function slotsFromText(texts: readonly string[]): Slot[] {
  return readSlots(texts.map((t) => {
    const [start, end] = t.split("/");
    return { start, end };
  }));
}

/** O horário levado para outro início, com a mesma duração. */
export function moveSlot(slot: Slot, start: string): Slot {
  // em UTC: uma mudança de horário de verão no meio não muda a duração
  const ms = (s: string) => Date.parse(`${s}:00Z`);
  const end = ms(start) + ms(slot.end) - ms(slot.start);
  return { start, end: Number.isNaN(end) ? start : new Date(end).toISOString().slice(0, 16) };
}

/**
 * Horário sugerido ao adicionar: 1 h a partir da próxima hora cheia, hoje ou no início da tarefa, se for
 * depois. Termina no máximo à meia-noite e não cai em cima dos que já existem.
 */
export function suggestSlot(now: Date, taskStart: string | null, taken: readonly Slot[]): Slot {
  const today = formatDate(now);
  let day = taskStart && dayOf(taskStart) > today ? dayOf(taskStart) : today;
  let hour = Math.min(now.getHours() + 1, 23);
  for (;;) {
    const slot: Slot = { start: `${day}T${pad(hour)}:00`, end: hour === 23 ? `${addDays(day, 1)}T00:00` : `${day}T${pad(hour + 1)}:00` };
    if (!taken.some((t) => t.start < slot.end && t.end > slot.start)) return slot;
    if (++hour > 23) {
      day = addDays(day, 1);
      hour = 9;
    }
  }
}
