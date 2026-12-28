// query(config) — SPEC §5/§6.1. Puro.
import { siblingOrder, type ItemIndex } from "./tree";
import type { Item, ItemType, Status } from "./types";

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
  tags: string[];
  /** Categorias do projeto: traz o projeto e tudo o que está dentro dele. Vazio = todas. */
  category?: string[];
  /** Só itens fora de qualquer projeto. */
  unassigned?: boolean;
  /** true = só o arquivado; "all" = os dois; padrão: só o ativo. */
  archived?: boolean | "all";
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
  const tagSet = spec.tags.length ? new Set(spec.tags) : null;

  const catSet = spec.category?.length ? new Set(spec.category.map((c) => c.toLowerCase())) : null;

  const rows = index.subtreeWithDepth(spec.root, spec.includeSelf).filter(({ item, depth }) => {
    if (spec.depth > 0 && depth > spec.depth) return false;
    if (typeSet && !typeSet.has(item.type)) return false;
    if (!statusSet.has(item.status)) return false;
    if (tagSet && !item.tags.some((t) => tagSet.has(t))) return false;
    if (spec.archived !== "all" && index.isArchived(item.id) !== (spec.archived ?? false)) return false;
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

/** Atrasado: end antes de hoje e status em aberto (SPEC §6.2). */
export function isOverdue(item: Item, today: string): boolean {
  return (
    item.end !== null &&
    item.end.slice(0, 10) < today &&
    (item.status === "todo" || item.status === "doing" || item.status === "blocked")
  );
}
