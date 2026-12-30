// Configuração do bloco `items`. Puro: recebe o objeto já lido do YAML.
import { SORT_KEYS, type SortKey } from "../model/query";
import { ITEM_TYPES, allStatuses, type ItemType, type Status } from "../model/types";

export const VIEWS = ["table", "kanban", "tree", "calendar", "gantt", "dashboard"] as const;
export type ViewKind = (typeof VIEWS)[number];
export const COLUMNS = ["title", "type", "status", "start", "end", "path", "note", "parent", "depends", "category"] as const;
export type Column = (typeof COLUMNS)[number];
export const ZOOMS = ["day", "week", "month"] as const;
export type Zoom = (typeof ZOOMS)[number];
export const DATE_FIELDS = ["start", "end", "span"] as const;
export type DateField = (typeof DATE_FIELDS)[number];
export const CALENDAR_MODES = ["day", "days", "week", "month", "year", "list"] as const;
export type CalendarMode = (typeof CALENDAR_MODES)[number];
/** Quantos dias o modo "days" mostra. */
export const DAYS = { min: 2, max: 10, default: 3 };
export const COLOR_BY = ["status", "project"] as const;
export type ColorBy = (typeof COLOR_BY)[number];
export const WIDTHS = ["readable", "full"] as const;
export type Width = (typeof WIDTHS)[number];

export interface BlockConfig {
  view: ViewKind;
  /** "this" | "all" | id */
  scope: string;
  include_self: boolean;
  types: ItemType[] | null;
  status: Status[] | null;
  /** Categorias de projeto; vale para o projeto e tudo dentro dele. */
  category: string[];
  /** Só itens fora de qualquer projeto. */
  unassigned: boolean;
  depth: number;
  sort: SortKey;
  columns: Column[];
  new_type: ItemType;
  zoom: Zoom;
  show_undated: boolean;
  date_field: DateField;
  /** O que a cor das barras diz, no calendário e no Gantt. */
  color_by: ColorBy;
  /** Calendário: o que ele mostra enquanto ninguém troca no cabeçalho. */
  mode: CalendarMode;
  days: number;
  /** Mostrar sábado e domingo, na semana e no mês. */
  weekends: boolean;
  week_numbers: boolean;
  /** "full": ocupa a largura do painel mesmo com "Readable line length" ligado. */
  width: Width;
}

export const DEFAULT_COLUMNS: Column[] = ["title", "status", "start", "end", "path"];

const KEYS = [
  "view", "scope", "include_self", "types", "status", "category", "unassigned", "depth", "sort",
  "columns", "new_type", "zoom", "show_undated", "date_field", "color_by", "mode", "days", "weekends", "week_numbers", "width",
] as const;

function oneOf<T extends string>(key: string, v: unknown, allowed: readonly T[]): T {
  if (typeof v !== "string" || !allowed.includes(v as T))
    throw new Error(`${key}: valor "${String(v)}" desconhecido (use ${allowed.join(" | ")}).`);
  return v as T;
}

function listOf<T extends string>(key: string, v: unknown, allowed: readonly T[] | null): T[] {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? [v] : null;
  if (!arr) throw new Error(`${key}: esperado uma lista.`);
  return arr.map((x) => {
    const s = typeof x === "number" ? String(x) : x;
    if (typeof s !== "string") throw new Error(`${key}: valor "${String(x)}" inválido.`);
    if (allowed && !allowed.includes(s as T)) throw new Error(`${key}: valor "${s}" desconhecido (use ${allowed.join(", ")}).`);
    return s as T;
  });
}

function bool(key: string, v: unknown): boolean {
  if (typeof v !== "boolean") throw new Error(`${key}: esperado true ou false.`);
  return v;
}

/** Valida o objeto do YAML. Lança Error com mensagem em português. `own`: os status criados pelo usuário. */
export function parseConfig(raw: unknown, own: readonly string[] = []): BlockConfig {
  const cfg: BlockConfig = {
    view: "table",
    scope: "this",
    include_self: false,
    types: null,
    status: null,
    category: [],
    unassigned: false,
    depth: 0,
    sort: "tree",
    columns: DEFAULT_COLUMNS,
    new_type: "task",
    zoom: "week",
    show_undated: true,
    date_field: "span",
    color_by: "status",
    mode: "month",
    days: DAYS.default,
    weekends: true,
    week_numbers: false,
    width: "readable",
  };
  if (raw === null || raw === undefined) return cfg;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("A configuração precisa ser um mapa YAML (chave: valor).");
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (!(KEYS as readonly string[]).includes(k)) throw new Error(`Chave desconhecida: "${k}".`);
  }
  if (o.view !== undefined) cfg.view = oneOf("view", o.view, VIEWS);
  if (o.scope !== undefined) {
    if (typeof o.scope !== "string" || !o.scope.trim()) throw new Error("scope: use this, all ou o id de um item.");
    cfg.scope = o.scope.trim();
  }
  if (o.include_self !== undefined) cfg.include_self = bool("include_self", o.include_self);
  if (o.types !== undefined && o.types !== null) cfg.types = listOf("types", o.types, ITEM_TYPES);
  if (o.status !== undefined && o.status !== null) cfg.status = listOf("status", o.status, allStatuses(own));
  if (o.category !== undefined && o.category !== null) cfg.category = listOf("category", o.category, null);
  if (o.unassigned !== undefined) cfg.unassigned = bool("unassigned", o.unassigned);
  if (o.depth !== undefined) {
    if (typeof o.depth !== "number" || !Number.isInteger(o.depth) || o.depth < 0)
      throw new Error("depth: esperado um inteiro maior ou igual a 0.");
    cfg.depth = o.depth;
  }
  if (o.sort !== undefined) cfg.sort = oneOf("sort", o.sort, SORT_KEYS);
  if (o.columns !== undefined) {
    cfg.columns = listOf("columns", o.columns, COLUMNS);
    if (!cfg.columns.length) throw new Error("columns: informe ao menos uma coluna.");
  }
  if (o.new_type !== undefined) cfg.new_type = oneOf("new_type", o.new_type, ITEM_TYPES);
  if (o.zoom !== undefined) cfg.zoom = oneOf("zoom", o.zoom, ZOOMS);
  if (o.show_undated !== undefined) cfg.show_undated = bool("show_undated", o.show_undated);
  if (o.date_field !== undefined) cfg.date_field = oneOf("date_field", o.date_field, DATE_FIELDS);
  if (o.color_by !== undefined) cfg.color_by = oneOf("color_by", o.color_by, COLOR_BY);
  if (o.mode !== undefined) cfg.mode = oneOf("mode", o.mode, CALENDAR_MODES);
  if (o.days !== undefined) {
    if (typeof o.days !== "number" || !Number.isInteger(o.days) || o.days < DAYS.min || o.days > DAYS.max)
      throw new Error(`days: esperado um inteiro de ${DAYS.min} a ${DAYS.max}.`);
    cfg.days = o.days;
  }
  if (o.weekends !== undefined) cfg.weekends = bool("weekends", o.weekends);
  if (o.week_numbers !== undefined) cfg.week_numbers = bool("week_numbers", o.week_numbers);
  if (o.width !== undefined) cfg.width = oneOf("width", o.width, WIDTHS);
  return cfg;
}

export const VIEW_LABEL: Record<ViewKind, string> = {
  table: "Tabela",
  kanban: "Kanban",
  tree: "Árvore",
  calendar: "Calendário",
  gantt: "Gantt",
  dashboard: "Início",
};

export interface Tab {
  name: string;
  config: BlockConfig;
}

/**
 * Bloco com abas: `views:` é uma lista de views (forma curta `[table, kanban]`) ou de
 * mapas com `name`, `view` e chaves próprias. As chaves de fora de `views` valem para
 * todas as abas; as da aba sobrescrevem. Sem `views`, o bloco tem uma aba só (sem barra).
 */
export function parseBlock(raw: unknown, own: readonly string[] = []): { tabs: Tab[]; tabbed: boolean } {
  if (raw === null || raw === undefined || typeof raw !== "object" || Array.isArray(raw) || !("views" in raw)) {
    const config = parseConfig(raw, own);
    return { tabs: [{ name: VIEW_LABEL[config.view], config }], tabbed: false };
  }
  const { views, ...shared } = raw as Record<string, unknown>;
  if ("view" in shared) throw new Error("Use view (uma view) ou views (abas), não os dois.");
  if (!Array.isArray(views) || !views.length) throw new Error("views: esperado uma lista, ex.: views: [table, kanban].");
  const tabs = views.map((entry, i): Tab => {
    const pos = `views, aba ${i + 1}`;
    let entryKeys: Record<string, unknown>;
    if (typeof entry === "string") entryKeys = { view: entry };
    else if (entry && typeof entry === "object" && !Array.isArray(entry)) entryKeys = { ...(entry as Record<string, unknown>) };
    else throw new Error(`${pos}: use o nome de uma view ou um mapa com view.`);
    const name = entryKeys.name;
    delete entryKeys.name;
    if (name !== undefined && (typeof name !== "string" || !name.trim())) throw new Error(`${pos}: name precisa ser um texto.`);
    let config: BlockConfig;
    try {
      config = parseConfig({ ...shared, ...entryKeys }, own);
    } catch (e) {
      throw new Error(`${pos}: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { name: typeof name === "string" ? name.trim() : VIEW_LABEL[config.view], config };
  });
  return { tabs, tabbed: true };
}
