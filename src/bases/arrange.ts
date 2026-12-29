// Põe em árvore as linhas que o Bases filtrou e ordenou. Puro.
import type { ItemIndex } from "../model/tree";
import type { Item, ItemType } from "../model/types";

export interface TreeRow {
  item: Item;
  depth: number;
  hasKids: boolean;
  context: boolean;
}

export interface ArrangeOptions {
  /** A ordem recebida vale entre irmãos; senão, vale a ordem manual dos itens. */
  sorted: boolean;
  /** Traz os pais que não passaram no filtro, para o recuo ser o real. Desligado dentro de grupos. */
  context: boolean;
  /** Tipos que não entram nem como contexto: o que está dentro deles sobe. */
  hidden?: ReadonlySet<ItemType>;
}

export function arrangeTree(index: ItemIndex, ids: string[], opts: ArrangeOptions): TreeRow[] {
  const matched = new Set(ids);
  const rank = new Map<string, number>();
  ids.forEach((id, i) => {
    rank.set(id, Math.min(rank.get(id) ?? Infinity, i));
    // o pai trazido só como contexto fica onde estaria o primeiro item de dentro dele
    if (opts.context) for (const a of index.pathOf(id).ancestors) if (!matched.has(a.id) && !opts.hidden?.has(a.type)) rank.set(a.id, Math.min(rank.get(a.id) ?? Infinity, i));
  });

  const out: TreeRow[] = [];
  const walk = (parent: string | null, depth: number) => {
    const kids = index.children(parent);
    const list = opts.sorted ? [...kids].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)) : kids;
    for (const item of list) {
      const shown = rank.has(item.id);
      if (shown) out.push({ item, depth, hasKids: false, context: !matched.has(item.id) });
      walk(item.id, shown ? depth + 1 : depth);
    }
  };
  // sem algum pai, irmãos na tela podem ter pais diferentes: a ordem vale entre quem aparece lado a lado
  if (opts.sorted && (!opts.context || opts.hidden?.size)) sortedByNeighbor(index, rank, matched, out);
  else walk(null, 0);

  // raiz única que só dá contexto (o projeto, na nota dele) não informa nada
  while (out.length && out[0].context && out.every((r, i) => i === 0 || r.depth > out[0].depth)) out.shift();
  const base = out.reduce((m, r) => Math.min(m, r.depth), Infinity);
  for (const r of out) r.depth -= base;
  out.forEach((r, i) => (r.hasKids = i + 1 < out.length && out[i + 1].depth > r.depth));
  return out;
}

function sortedByNeighbor(index: ItemIndex, rank: ReadonlyMap<string, number>, matched: ReadonlySet<string>, out: TreeRow[]): void {
  const ids = [...rank].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const kids = new Map<string | null, Item[]>();
  for (const id of ids) {
    const item = index.get(id);
    if (!item) continue;
    const parent = index.pathOf(id).ancestors.filter((a) => rank.has(a.id)).pop()?.id ?? null;
    const list = kids.get(parent);
    if (list) list.push(item);
    else kids.set(parent, [item]);
  }
  const walk = (parent: string | null, depth: number) => {
    for (const item of kids.get(parent) ?? []) {
      out.push({ item, depth, hasKids: false, context: !matched.has(item.id) });
      walk(item.id, depth + 1);
    }
  };
  walk(null, 0);
}

/** Tira o que está dentro de itens recolhidos. */
export function foldRows(rows: TreeRow[], collapsed: ReadonlySet<string>): TreeRow[] {
  let below = Infinity;
  return rows.filter((r) => {
    if (r.depth > below) return false;
    below = collapsed.has(r.item.id) ? r.depth : Infinity;
    return true;
  });
}
