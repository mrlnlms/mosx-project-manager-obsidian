// O que soltar um cartão numa coluna ou faixa muda no item. Puro.
import { siblingOrder, type ItemIndex, type MoveCheck } from "./tree";
import type { Item, ItemType, Status } from "./types";

/** `parent`: id do projeto, ou null para fora de qualquer projeto. */
export type Target = { status: Status } | { type: ItemType } | { parent: string | null };

/** `item` pode ir para lá? Quem já está lá também pode: não muda nada. */
export function canReach(index: ItemIndex, item: Item, target: Target): MoveCheck {
  if ("status" in target) return { ok: true };
  if ("type" in target) return index.typeChoices(item.id).includes(target.type) ? { ok: true } : { ok: false, reason: "O item não pode ter esse tipo no lugar em que está." };
  if (isThere(index, item, target)) return { ok: true };
  if (item.type === "project") return { ok: false, reason: "Projeto não entra em outro projeto." };
  return index.canMove(item.id, target.parent);
}

/** O item já está lá, em qualquer nível do projeto. */
export function isThere(index: ItemIndex, item: Item, target: Target): boolean {
  if ("status" in target) return item.status === target.status;
  if ("type" in target) return item.type === target.type;
  return (index.projectOf(item.id)?.id ?? null) === target.parent;
}

type Order = (a: Item, b: Item) => number;

/** Os que têm posição, depois os outros por `rest`. */
const placedFirst =
  (rest: Order): Order =>
  (a, b) => {
    if (a.board_order === b.board_order) return rest(a, b);
    if (a.board_order === null) return 1;
    if (b.board_order === null) return -1;
    return a.board_order - b.board_order;
  };

/** Ordem na coluna, por data. A posição entre irmãos não conta: ela não compara itens de projetos diferentes. */
export const boardOrder = placedFirst((a, b) => siblingOrder({ ...a, order: null }, { ...b, order: null }));

/** Na coluna Feito, o concluído por último vem no alto. Sem esse registro, vale o fim. */
export const doneOrder = placedFirst((a, b) => {
  const [x, y] = [a, b].map((i) => i.done_at ?? i.end ?? i.updated);
  return x === y ? boardOrder(a, b) : x < y ? 1 : -1;
});

/**
 * O que gravar para `item` ficar na posição `at` entre `others` (a coluna sem ele, em ordem). Muda o mínimo:
 * só ele, a não ser que acima haja itens sem posição, que precisam de uma para continuar acima.
 */
export function placeOnBoard(others: readonly Item[], item: Item, at: number, order: Order = boardOrder): Map<string, number | null> {
  // é onde ele cairia sozinho
  const free = { ...item, board_order: null };
  if (others.filter((o) => order(o, free) < 0).length === at) return new Map([[item.id, null]]);
  const places = new Map<string, number | null>();
  let last: number | null = null;
  for (const o of others.slice(0, at)) {
    if (o.board_order === null) places.set(o.id, (last = (last ?? 0) + 1));
    else last = o.board_order;
  }
  const next = others[at]?.board_order ?? null;
  const mine: number = next === null ? (last ?? 0) + 1 : last === null ? next - 1 : (last + next) / 2;
  if (next !== null && (mine >= next || (last !== null && mine <= last))) {
    // não cabe um número entre os dois: renumera os que têm posição
    const placed = [...others.slice(0, at), item, ...others.slice(at).filter((o) => o.board_order !== null)];
    return new Map(placed.map((o, i) => [o.id, i + 1]));
  }
  return places.set(item.id, mine);
}
