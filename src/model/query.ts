// Consulta de itens: filtros e ordenação. Puro.
import { siblingOrder, type ItemIndex } from "./tree";
import { STOPPED, type Item, type ItemType, type Status } from "./types";

export const SORT_KEYS = ["tree", "start", "end", "title", "created", "updated"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export interface QuerySpec {
  /** Id da raiz do escopo; null = base inteira. */
  root: string | null;
  includeSelf: boolean;
  /** null = todos os tipos. */
  types: ItemType[] | null;
  /** null = padrão (todos menos cancelled, a não ser que showCancelled). */
  status: Status[] | null;
  /** Categorias do projeto: traz o projeto e tudo o que está dentro dele. Vazio = todas. */
  category?: string[];
  /** Só itens fora de qualquer projeto. */
  unassigned?: boolean;
  /** Esconde o que está dentro de projeto parado (quadro e calendário), a não ser que o filtro peça só parados. */
  hideStopped?: boolean;
  /** Profundidade relativa máxima; 0 = ilimitada. */
  depth: number;
  sort: SortKey;
}

export interface Row {
  item: Item;
  /** Profundidade relativa à raiz do escopo (filhos diretos = 1; raiz incluída = 0). */
  depth: number;
}

export const DEFAULT_STATUS: Status[] = ["todo", "doing", "blocked", "paused", "done"];

export function query(index: ItemIndex, spec: QuerySpec, opts: { showCancelled?: boolean } = {}): Row[] {
  const status = spec.status ?? (opts.showCancelled ? [...DEFAULT_STATUS, "cancelled"] : DEFAULT_STATUS);
  const statusSet = new Set<Status>(status);
  const typeSet = spec.types ? new Set<ItemType>(spec.types) : null;

  const catSet = spec.category?.length ? new Set(spec.category.map((c) => c.toLowerCase())) : null;

  const onlyStopped = !!spec.status?.length && spec.status.every((s) => STOPPED.includes(s));
  const rootProject = spec.root !== null ? index.projectOf(spec.root)?.id : undefined;
  /** O item acompanha o projeto parado; dentro do escopo do próprio projeto, vale o status do item. */
  const passesStatus = (item: Item): boolean => {
    const project = index.projectOf(item.id);
    if (!project || project.id === item.id || project.id === rootProject || !STOPPED.includes(project.status)) return statusSet.has(item.status);
    if (!statusSet.has(project.status)) return false;
    return onlyStopped || (!spec.hideStopped && statusSet.has(item.status));
  };

  const rows = index.subtreeWithDepth(spec.root, spec.includeSelf).filter(({ item, depth }) => {
    if (spec.depth > 0 && depth > spec.depth) return false;
    if (typeSet && !typeSet.has(item.type)) return false;
    if (!passesStatus(item)) return false;
    if (spec.unassigned && index.projectOf(item.id)) return false;
    if (catSet && !catSet.has((index.projectOf(item.id)?.category ?? "").toLowerCase())) return false;
    return true;
  });

  if (spec.sort === "tree") return rows;
  const key = spec.sort;
  return rows.sort((a, b) => {
    const va = a.item[key];
    const vb = b.item[key];
    if (va !== vb) {
      if (va === null) return 1;
      if (vb === null) return -1;
      const c = key === "title" ? va.localeCompare(vb, "pt") : va < vb ? -1 : 1;
      if (c !== 0) return c;
    }
    return siblingOrder(a.item, b.item);
  });
}

/** Irmãos na ordem em que estão na tela: posição manual primeiro, depois a já vista, depois os novos. */
export function siblingsAsSeen<T>(siblings: T[], seen: ReadonlyMap<string, number>, itemOf: (s: T) => Item): T[] {
  const rank = (s: T) => {
    const { id, order } = itemOf(s);
    return order !== null ? -1 : (seen.get(id) ?? Infinity);
  };
  return [...siblings].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

/**
 * Mantém os irmãos na posição em que já estavam na tela: marcar uma data não faz a linha pular.
 * Quem tem posição manual (`order`) segue a ordem normal; quem é novo entra no fim dos irmãos.
 */
export function keepOrder<T extends Row>(rows: T[], seen: ReadonlyMap<string, number>): T[] {
  /** Uma linha e tudo o que está dentro dela. */
  const groups: T[][] = [];
  for (let i = 0; i < rows.length; ) {
    let end = i + 1;
    while (end < rows.length && rows[end].depth > rows[i].depth) end++;
    groups.push([rows[i], ...keepOrder(rows.slice(i + 1, end), seen)]);
    i = end;
  }
  const out: T[][] = [];
  for (let i = 0; i < groups.length; ) {
    let end = i + 1;
    while (end < groups.length && groups[end][0].item.parent_id === groups[i][0].item.parent_id) end++;
    out.push(...siblingsAsSeen(groups.slice(i, end), seen, ([first]) => first.item));
    i = end;
  }
  return out.flat();
}

/**
 * Guarda a posição de quem ainda não tem uma. As antigas não mudam: ao desfazer um arraste, o item volta a
 * não ter posição manual, e é esta que diz onde ele estava.
 */
export function rememberOrder(rows: Row[], seen: Map<string, number>): void {
  for (const { item } of rows) if (!seen.has(item.id)) seen.set(item.id, seen.size);
}

/** Atrasado: end antes de hoje e status em aberto. */
export function isOverdue(item: Item, today: string): boolean {
  return (
    item.end !== null &&
    item.end.slice(0, 10) < today &&
    (item.status === "todo" || item.status === "doing" || item.status === "blocked")
  );
}
