// Item ⇄ propriedades mostradas no Bases. Puro.
import { planOf, slackDays } from "../model/plan";
import type { ItemIndex } from "../model/tree";
import { ITEM_TYPES, allStatuses, isBuiltIn, type BuiltInStatus, type Item, type ItemType, type Status } from "../model/types";
import type { ItemPatch } from "../store/store";

export type Fields = Record<string, unknown>;

/** Nomes em português: é o que aparece nos filtros, nos grupos e na busca do Bases. */
export interface Labels {
  type: Record<ItemType, string>;
  status: Record<BuiltInStatus, string>;
  /** Status criados pelo usuário; só importam onde a lista inteira conta. */
  own?: readonly string[];
}

export const statusName = (s: Status, { status }: Labels): string => (isBuiltIn(s) ? status[s] : s);

const EDITABLE = ["title", "type", "status", "start", "end", "description", "category"] as const;

/** O que se pode editar; é também o que o desfazer do Bases compara, então nada derivado entra aqui. */
export function editableFields(item: Item, labels: Labels): Fields {
  return {
    title: item.title,
    type: labels.type[item.type],
    status: statusName(item.status, labels),
    start: item.start,
    end: item.end,
    description: item.description,
    category: item.category,
  };
}

/** Tudo o que vira coluna, filtro ou grupo. */
export function allFields(item: Item, index: ItemIndex, labels: Labels): Fields {
  const { ancestors } = index.pathOf(item.id);
  const project = index.projectOf(item.id);
  const plan = planOf(index, item);
  return {
    ...editableFields(item, labels),
    category: project?.category ?? null,
    parent: ancestors[ancestors.length - 1]?.title ?? null,
    project: project?.title ?? null,
    path: ancestors.map((a) => a.title).join(" / ") || null,
    depends: index.dependencies(item.id).map((d) => d.title),
    progress: plan && Math.round((plan.done / plan.total) * 100),
    planned_start: plan?.start ?? null,
    planned_end: plan?.end ?? null,
    slack: plan && slackDays(item, plan),
    undated: plan?.undated ?? null,
    item_id: item.id,
    project_id: project?.id ?? null,
    created: item.created || null,
    updated: item.updated || null,
  };
}

/** Todas as propriedades de um item e o tipo que o Bases dá a cada uma: decide o ícone, as comparações e o campo do filtro. */
export const FIELD_TYPES: Record<string, "text" | "multitext" | "date" | "datetime" | "number"> = {
  title: "text",
  type: "text",
  status: "text",
  start: "date",
  end: "date",
  project: "text",
  parent: "text",
  path: "text",
  depends: "multitext",
  progress: "number",
  planned_start: "date",
  planned_end: "date",
  slack: "number",
  undated: "number",
  category: "text",
  description: "text",
  item_id: "text",
  project_id: "text",
  created: "datetime",
  updated: "datetime",
};

/** Contas sobre o que está dentro do item, refeitas a cada mudança: nunca gravadas nem editáveis. */
export const CALCULATED = new Set(["progress", "planned_start", "planned_end", "slack", "undated"]);

/** O que sugerir ao preencher um filtro: os valores que existem. Tipo e status vêm inteiros, na ordem de sempre. */
export function fieldValues(key: string, index: ItemIndex, labels: Labels): string[] {
  if (key === "type") return ITEM_TYPES.map((t) => labels.type[t]);
  if (key === "status") return allStatuses(labels.own).map((s) => statusName(s, labels));
  // texto longo não serve de sugestão
  if (key === "description") return [];
  const found = new Set(index.all().flatMap((i) => allFields(i, index, labels)[key] ?? []).map(String));
  return [...found].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function byLabel<T extends string>(all: readonly T[], label: (k: T) => string, v: unknown, what: string): T {
  const s = String(v ?? "").trim().toLowerCase();
  const found = all.find((k) => k === s || label(k).toLowerCase() === s);
  if (!found) throw new Error(`${what} "${String(v ?? "")}" não existe (use ${all.map(label).join(", ")}).`);
  return found;
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim() || null;

/** O que mudou entre `before` e `after`, já no formato do store. Lança Error com o motivo se não vale. */
export function toChange(item: Item, before: Fields, after: Fields, labels: Labels): { patch: ItemPatch; type: ItemType | null } {
  const patch: ItemPatch = {};
  let type: ItemType | null = null;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const v = after[key];
    if (JSON.stringify(before[key] ?? null) === JSON.stringify(v ?? null)) continue;
    const field = EDITABLE.find((k) => k === key);
    switch (field) {
      case undefined:
        throw new Error(`"${key}" não pode ser editado aqui.`);
      case "title":
        patch.title = (text(v) ?? "").replace(/\s+/g, " ");
        break;
      case "type":
        type = byLabel(ITEM_TYPES, (t) => labels.type[t], v, "Tipo");
        break;
      case "status":
        patch.status = byLabel(allStatuses(labels.own), (s) => statusName(s, labels), v, "Status");
        break;
      case "start":
      case "end":
        // o editor do Bases devolve segundos, que o modelo não guarda
        patch[field] = text(v)?.slice(0, item.type === "meeting" ? 16 : 10) ?? null;
        break;
      case "category":
        if (item.type !== "project") throw new Error("Categoria é só do projeto.");
        patch.category = text(v);
        break;
      case "description":
        patch.description = text(v);
        break;
    }
  }
  return { patch, type };
}
