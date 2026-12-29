// Prazo combinado × o que está planejado dentro. Só leitura: nada daqui é gravado. Puro.
import { addDays, dayOf, diffDays } from "./dates";
import type { Inside, ItemIndex } from "./tree";
import type { Item } from "./types";

/** O planejado dentro do item; null quando não há o que comparar. O que nasce de uma reunião vem depois dela: não é estouro. */
export function planOf(index: ItemIndex, item: Item): Inside | null {
  if (item.type === "meeting") return null;
  const inside = index.inside(item.id);
  return inside.total ? inside : null;
}

/** Dias entre o fim do que está dentro e o fim do item; negativo = passa do prazo. */
export function slackDays(item: Item, plan: Inside): number | null {
  return item.end && plan.end ? diffDays(plan.end, item.end) : null;
}

export interface PlanPart {
  /** `slack` = prazo sem nada planejado; `over` = planejado fora do prazo; `only` = planejado, e o item não tem as duas datas. */
  kind: "slack" | "over" | "only";
  from: string;
  to: string;
}

/** Os trechos em que o prazo e o planejado não coincidem, na ordem do tempo. */
export function planParts(item: Item, plan: Inside | null): PlanPart[] {
  if (!plan?.start || !plan.end) return [];
  const lo = item.start && dayOf(item.start);
  const hi = item.end && dayOf(item.end);
  const { start, end } = plan;
  const min = (a: string, b: string) => (a < b ? a : b);
  const max = (a: string, b: string) => (a > b ? a : b);
  const parts: PlanPart[] = [];
  const add = (kind: PlanPart["kind"], from: string, to: string) => {
    if (from <= to) parts.push({ kind, from, to });
  };
  if (lo) add("over", start, min(end, addDays(lo, -1)));
  if (lo && hi) {
    add("slack", lo, min(hi, addDays(start, -1)));
    add("slack", max(lo, addDays(end, 1)), hi);
  } else add("only", lo ? max(start, lo) : start, hi ? min(end, hi) : end);
  if (hi) add("over", max(start, addDays(hi, 1)), end);
  return parts;
}
