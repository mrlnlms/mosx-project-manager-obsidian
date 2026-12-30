// O que o usuário muda pelo cabeçalho da tabela: ordem, filtros e larguras. Puro.
import type { Row } from "../model/query";
import type { ItemIndex } from "../model/tree";
import { ITEM_TYPES, statusRank, type Item } from "../model/types";
import { CALENDAR_MODES, COLUMNS, type CalendarMode, type Column } from "./config";

export interface TableSort {
  column: Column;
  desc: boolean;
}

export type ColumnFilter =
  | { kind: "text"; text: string }
  | { kind: "set"; values: string[] }
  /** Período (inclusive nas pontas); `empty` traz também quem não tem data. */
  | { kind: "date"; from: string | null; to: string | null; empty: boolean };

export interface TableLayout {
  sort: TableSort | null;
  filters: Partial<Record<Column, ColumnFilter>>;
  /** Em em. Vazio = larguras automáticas. */
  widths: Partial<Record<Column, number>>;
  /** Modo escolhido no cabeçalho do calendário; ausente = o do bloco. */
  mode?: CalendarMode;
}

export const FILTER_KIND: Record<Column, ColumnFilter["kind"]> = {
  title: "text",
  type: "set",
  status: "set",
  start: "date",
  end: "date",
  path: "text",
  note: "set",
  parent: "text",
  depends: "text",
  category: "set",
};

/** Menor largura de uma coluna, em em. */
export const MIN_WIDTH = 3;

export function emptyLayout(): TableLayout {
  return { sort: null, filters: {}, widths: {} };
}

export function isBlank(f: ColumnFilter): boolean {
  if (f.kind === "text") return !f.text.trim();
  if (f.kind === "set") return !f.values.length;
  return !f.from && !f.to && !f.empty;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

function parseFilter(column: Column, raw: unknown): ColumnFilter | null {
  if (!isObject(raw) || raw.kind !== FILTER_KIND[column]) return null;
  let f: ColumnFilter;
  if (raw.kind === "text") f = { kind: "text", text: typeof raw.text === "string" ? raw.text : "" };
  else if (raw.kind === "set") f = { kind: "set", values: Array.isArray(raw.values) ? raw.values.filter((v): v is string => typeof v === "string") : [] };
  else f = { kind: "date", from: day(raw.from), to: day(raw.to), empty: raw.empty === true };
  return isBlank(f) ? null : f;
}

/** Lê o que está em data.json; o que não vale é ignorado. */
export function parseLayout(raw: unknown): TableLayout {
  const out = emptyLayout();
  if (!isObject(raw)) return out;
  const { sort, filters, widths } = raw;
  const mode = CALENDAR_MODES.find((m) => m === raw.mode);
  if (mode) out.mode = mode;
  if (isObject(sort)) {
    const column = COLUMNS.find((c) => c === sort.column);
    if (column) out.sort = { column, desc: sort.desc === true };
  }
  for (const c of COLUMNS) {
    const f = isObject(filters) ? parseFilter(c, filters[c]) : null;
    if (f) out.filters[c] = f;
    const w = isObject(widths) ? widths[c] : undefined;
    if (typeof w === "number" && Number.isFinite(w)) out.widths[c] = Math.max(MIN_WIDTH, w);
  }
  return out;
}

export function isEmptyLayout(l: TableLayout): boolean {
  return !l.mode && !l.sort && !Object.keys(l.filters).length && !Object.keys(l.widths).length;
}

/** Clique no nome da coluna: crescente, decrescente, ordem do bloco. */
export function nextSort(cur: TableSort | null, column: Column): TableSort | null {
  if (cur?.column !== column) return { column, desc: false };
  return cur.desc ? null : { column, desc: true };
}

/** Valores de um item numa coluna filtrada por lista; "" = sem valor. */
export function setValues(index: ItemIndex, item: Item, column: Column): string[] {
  switch (column) {
    case "type":
      return [item.type];
    case "status":
      return [item.status];
    case "note":
      return [item.note ? "yes" : ""];
    case "category":
      return [index.projectOf(item.id)?.category ?? ""];
    default:
      return [];
  }
}

const collator = new Intl.Collator("pt", { numeric: true });

/** Valores que existem nas linhas (e os já marcados), para a lista do filtro. "" fica por último. */
export function filterOptions(index: ItemIndex, rows: Row[], column: Column, chosen: string[]): string[] {
  const found = new Set(chosen);
  for (const { item } of rows) for (const v of setValues(index, item, column)) found.add(v);
  if (column === "type") return ITEM_TYPES.filter((v) => found.has(v));
  if (column === "status") return [...found].sort((a, b) => statusRank(a) - statusRank(b) || collator.compare(a, b));
  return [...found].sort((a, b) => (a && b ? collator.compare(a, b) : a ? -1 : b ? 1 : 0));
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function textOf(index: ItemIndex, item: Item, column: Column): string {
  switch (column) {
    case "path":
      return index.pathOf(item.id).text;
    case "parent":
      return index.parentOf(item)?.title ?? "";
    case "depends":
      return index.dependencies(item.id).map((d) => d.title).join(", ");
    default:
      return item.title;
  }
}

function tester(index: ItemIndex, column: Column, f: ColumnFilter): (item: Item) => boolean {
  if (f.kind === "text") {
    const wanted = plain(f.text.trim());
    return (item) => plain(textOf(index, item, column)).includes(wanted);
  }
  if (f.kind === "set") {
    const wanted = new Set(f.values);
    return (item) => setValues(index, item, column).some((v) => wanted.has(v));
  }
  return (item) => {
    const d = (column === "start" ? item.start : item.end)?.slice(0, 10);
    if (!d) return f.empty;
    return !!(f.from || f.to) && (!f.from || d >= f.from) && (!f.to || d <= f.to);
  };
}

/** Compara dois itens pela coluna. Sem valor fica por último nos dois sentidos. */
function comparer(index: ItemIndex, { column, desc }: TableSort): (a: Item, b: Item) => number {
  const cache = new Map<string, string | number>();
  const read = (item: Item): string | number => {
    switch (column) {
      case "type":
        return ITEM_TYPES.indexOf(item.type);
      case "status":
        return statusRank(item.status);
      case "start":
      case "end":
        return item[column] ?? "";
      case "note":
        return item.note ? 0 : 1;
      case "category":
        return setValues(index, item, column)[0];
      default:
        return textOf(index, item, column);
    }
  };
  const key = (item: Item) => {
    let k = cache.get(item.id);
    if (k === undefined) cache.set(item.id, (k = read(item)));
    return k;
  };
  return (a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === kb) return 0;
    if (ka === "") return 1;
    if (kb === "") return -1;
    const c = typeof ka === "number" && typeof kb === "number" ? ka - kb : collator.compare(String(ka), String(kb));
    return desc ? -c : c;
  };
}

export interface TableRow extends Row {
  /** Recuo na tela. Igual a `depth`, menos com a árvore ordenada por uma coluna, que conta só os pais visíveis. */
  level: number;
  /** Não passa nos filtros: está aqui só para mostrar onde ficam os itens de dentro. */
  context: boolean;
}

/**
 * Aplica filtros e ordem do cabeçalho às linhas do bloco.
 * Em árvore, quem passa no filtro traz os pais junto, e a ordem vale entre irmãos.
 * `keep`: itens recém-criados, que ficam à vista mesmo fora do filtro.
 */
export function arrangeRows(
  index: ItemIndex,
  rows: Row[],
  layout: Pick<TableLayout, "sort" | "filters">,
  opts: { columns: Column[]; tree: boolean; keep?: ReadonlySet<string> },
): TableRow[] {
  const tests: ((item: Item) => boolean)[] = [];
  for (const c of opts.columns) {
    const f = layout.filters[c];
    if (f) tests.push(tester(index, c, f));
  }
  let out: TableRow[] = rows.map((r) => ({ ...r, level: r.depth, context: false }));
  if (tests.length) {
    const parents = new Set<string>();
    for (const r of out) {
      r.context = !opts.keep?.has(r.item.id) && !tests.every((t) => t(r.item));
      if (!r.context && opts.tree) for (const a of index.pathOf(r.item.id).ancestors) parents.add(a.id);
    }
    out = out.filter((r) => !r.context || parents.has(r.item.id));
  }

  const { sort } = layout;
  if (!sort || !opts.columns.includes(sort.column)) return out;
  const compare = comparer(index, sort);
  if (!opts.tree) return out.sort((a, b) => compare(a.item, b.item));

  const shown = new Set(out.map((r) => r.item.id));
  const kids = new Map<string | null, TableRow[]>();
  for (const r of out) {
    const parent = index.pathOf(r.item.id).ancestors.filter((a) => shown.has(a.id)).pop()?.id ?? null;
    const list = kids.get(parent);
    if (list) list.push(r);
    else kids.set(parent, [r]);
  }
  const sorted: TableRow[] = [];
  const walk = (parent: string | null, level: number) => {
    for (const r of (kids.get(parent) ?? []).sort((a, b) => compare(a.item, b.item))) {
      r.level = level;
      sorted.push(r);
      walk(r.item.id, level + 1);
    }
  };
  walk(null, out.reduce((m, r) => Math.min(m, r.depth), Infinity));
  return sorted;
}
