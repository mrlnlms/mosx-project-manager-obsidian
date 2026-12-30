// O que dá para ler da configuração de uma base sem o Bases: as visualizações e os filtros simples. Puro.
import type { Fields } from "./fields";

export interface SavedView {
  type: string;
  name: string;
  options: Record<string, unknown>;
  test: (fields: Fields) => boolean;
  /** Falso quando alguma condição ficou de fora por só o Bases saber avaliá-la. */
  exact: boolean;
}

export interface SavedBase {
  views: SavedView[];
  titleLabel: string;
  /** Nome de cada propriedade, sem o prefixo na chave. */
  labels: Record<string, string>;
}

type Filter = Pick<SavedView, "test" | "exact">;

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const UNKNOWN: Filter = { test: () => true, exact: false };
const COMPARISON = /^\s*(?:note\.)?(\w+)\s*(==|!=)\s*(?:"([^"\\]*)"|'([^'\\]*)')\s*$/;
const KEYS = new Set(["title", "type", "status", "start", "end", "description", "category", "parent", "project", "path", "item_id", "project_id"]);

/** `propriedade == "texto"`, `!=` e grupos and/or/not. O que passar disso não filtra nada e deixa `exact` falso. */
export function simpleFilter(raw: unknown): Filter {
  if (raw === undefined || raw === null) return { test: () => true, exact: true };
  if (typeof raw === "string") {
    const [, key, op, double, single] = COMPARISON.exec(raw) ?? [];
    if (!key || !KEYS.has(key)) return UNKNOWN;
    const value = double ?? single;
    return { test: (f) => (f[key] === value) === (op === "=="), exact: true };
  }
  const [[kind, list] = ["", null], ...others] = Object.entries(record(raw));
  if (others.length || !Array.isArray(list)) return UNKNOWN;
  const parts = list.map(simpleFilter);
  const exact = parts.every((p) => p.exact);
  if (kind === "and") return { test: (f) => parts.every((p) => p.test(f)), exact };
  // fora do "and", uma condição ignorada mudaria o sentido das outras
  if (!exact) return UNKNOWN;
  if (kind === "or") return { test: (f) => !parts.length || parts.some((p) => p.test(f)), exact };
  if (kind === "not") return { test: (f) => !parts.some((p) => p.test(f)), exact };
  return UNKNOWN;
}

/** `raw`: o YAML da base, já lido. */
export function savedBase(raw: unknown): SavedBase {
  const base = record(raw);
  const views = (Array.isArray(base.views) ? base.views : []).map(record).flatMap((options): SavedView[] => {
    const { type, name, filters } = options;
    if (typeof type !== "string" || typeof name !== "string") return [];
    return [{ type, name, options, ...simpleFilter({ and: [base.filters, filters] }) }];
  });
  const labels = Object.fromEntries(
    Object.entries(record(base.properties)).flatMap(([prop, v]) => {
      const { displayName } = record(v);
      return typeof displayName === "string" ? [[prop.replace(/^note\./, ""), displayName]] : [];
    }),
  );
  return { views, titleLabel: labels.title ?? "Nome", labels };
}

/** O agrupamento guardado na visualização, como o menu Group o deixou. */
export function savedGroups({ options }: SavedView): { property: string | null; order: unknown[] | null; descending: boolean } {
  const { property, direction } = record(options.groupBy);
  const { groupOrder } = options;
  return {
    property: typeof property === "string" ? property.replace(/^note\./, "") : null,
    order: typeof property === "string" && Array.isArray(groupOrder) ? groupOrder : null,
    descending: direction === "DESC",
  };
}
