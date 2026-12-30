// O que soltar um cartão numa coluna ou faixa muda no item. Puro.
import type { ItemIndex, MoveCheck } from "./tree";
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
