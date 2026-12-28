// Item ⇄ propriedades mostradas no Bases. Puro.
import type { ItemIndex } from "../model/tree";
import { ITEM_TYPES, STATUSES, type Item, type ItemType, type Status } from "../model/types";
import type { ItemPatch } from "../store/store";

export type Fields = Record<string, unknown>;

/** Nomes em português: é o que aparece nos filtros, nos grupos e na busca do Bases. */
export interface Labels {
  type: Record<ItemType, string>;
  status: Record<Status, string>;
}

const EDITABLE = ["title", "type", "status", "start", "end", "tags", "description", "category"] as const;

/** O que se pode editar; é também o que o desfazer do Bases compara, então nada derivado entra aqui. */
export function editableFields(item: Item, labels: Labels): Fields {
  return {
    title: item.title,
    type: labels.type[item.type],
    status: labels.status[item.status],
    start: item.start,
    end: item.end,
    tags: [...item.tags],
    description: item.description,
    category: item.category,
  };
}

/** Tudo o que vira coluna, filtro ou grupo. */
export function allFields(item: Item, index: ItemIndex, labels: Labels): Fields {
  const { ancestors } = index.pathOf(item.id);
  const project = index.projectOf(item.id);
  return {
    ...editableFields(item, labels),
    category: project?.category ?? null,
    parent: ancestors[ancestors.length - 1]?.title ?? null,
    project: project?.title ?? null,
    path: ancestors.map((a) => a.title).join(" / ") || null,
    depends: index.dependencies(item.id).map((d) => d.title),
    item_id: item.id,
    project_id: project?.id ?? null,
    created: item.created || null,
    updated: item.updated || null,
  };
}

function byLabel<T extends string>(all: readonly T[], labels: Record<T, string>, v: unknown, what: string): T {
  const s = String(v ?? "").trim().toLowerCase();
  const found = all.find((k) => k === s || labels[k].toLowerCase() === s);
  if (!found) throw new Error(`${what} "${String(v ?? "")}" não existe (use ${all.map((k) => labels[k]).join(", ")}).`);
  return found;
}

function strings(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return [...new Set(list.map((t) => String(t).trim().replace(/^#/, "")).filter(Boolean))];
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
        type = byLabel(ITEM_TYPES, labels.type, v, "Tipo");
        break;
      case "status":
        patch.status = byLabel(STATUSES, labels.status, v, "Status");
        break;
      case "start":
      case "end":
        // o editor do Bases devolve segundos, que o modelo não guarda
        patch[field] = text(v)?.slice(0, item.type === "meeting" ? 16 : 10) ?? null;
        break;
      case "tags":
        patch.tags = strings(v);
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
