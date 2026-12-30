// Desfazer e refazer: o que cada ação mudou, por item. Puro.
import type { Item } from "../model/types";

/** Uma ação do usuário. Item null = não existia, ou foi excluído. */
export interface Step {
  before: Map<string, Item | null>;
  after: Map<string, Item | null>;
  /** Os que foram arrastados: mudar um de lugar renumera os irmãos. */
  moved?: readonly string[];
}

/** `note` fica de fora: vincular, criar e apagar notas mexe no vault, e não se desfaz por aqui. */
const NAMES = {
  start: "datas",
  end: "datas",
  status: "status",
  title: "nome",
  parent_id: "lugar",
  depends_on: "dependência",
  type: "tipo",
  description: "descrição",
  category: "categoria",
  color: "cor",
  slots: "horários",
  order: "ordem",
  board_order: "ordem",
  done_at: "status",
} as const;
const FIELDS = Object.keys(NAMES) as (keyof typeof NAMES)[];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const changes = (a: Item, b: Item) => FIELDS.filter((f) => !same(a[f], b[f]));

/** Arrastar um renumera outros: a mudança de verdade é a de outro campo, se houver. */
const isPlace = (f: keyof typeof NAMES) => f === "order" || f === "board_order";

/** Tira do passo os itens que ficaram como estavam; null = não sobrou nada. */
export function trimStep({ before, after, moved }: Step): Step | null {
  for (const [id, a] of before) {
    const b = after.get(id) ?? null;
    if (a && b ? changes(a, b).length : a !== b) continue;
    before.delete(id);
    after.delete(id);
  }
  return before.size ? { before, after, moved } : null;
}

/** `cur` com os campos que foram de `from` a `to` levados a `to`. O que mudou depois disso fica como está. */
export function takeBack(cur: Item, from: Item, to: Item): Item | null {
  const fields = changes(from, to).filter((f) => same(cur[f], from[f]));
  return fields.length ? { ...cur, ...Object.fromEntries(fields.map((f) => [f, to[f]])) } : null;
}

/** "datas de “Fulano”", para o aviso. */
export function describeStep({ before, after, moved }: Step): string {
  const all = [...before].map(([id, a]) => ({ id, a, b: after.get(id) ?? null }));
  const main = all.filter(({ a, b }) => !a || !b || changes(a, b).some((f) => !isPlace(f)));
  const dragged = all.filter(({ id }) => moved?.includes(id));
  const list = main.length ? main : dragged.length ? dragged : all;
  const names = new Set(list.map(({ a, b }) => (!a ? "criação" : !b ? "exclusão" : NAMES[changes(a, b).find((f) => !isPlace(f)) ?? "order"])));
  const what = names.size === 1 ? [...names][0] : "mudança";
  // excluir leva o que está dentro: o de cima dá o nome
  const title = (list[0].a ?? list[0].b)?.title ?? "";
  return list.length === 1 ? `${what} de “${title}”` : `${what} de ${list.length} itens`;
}
