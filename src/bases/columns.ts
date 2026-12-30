// Colunas e faixas do quadro, a partir do agrupamento da base. Puro.
import type { Target } from "../model/board";
import type { Row } from "../model/query";
import type { ItemIndex } from "../model/tree";
import { ITEM_TYPES, allStatuses, type Item, type ItemType, type Status } from "../model/types";
import { allFields, statusName, type Labels } from "./fields";

/** Itens com o mesmo valor; null = sem valor. */
export interface ValueGroup {
  key: string | null;
  ids: string[];
}

/** Uma coluna ou faixa. */
export interface BoardGroup {
  /** Propriedade e valor: identifica o grupo entre desenhos e na configuração. */
  id: string;
  key: string | null;
  label: string;
  /** Coluna de um status: dá a cor. */
  status?: Status;
  /** O que soltar aqui muda; null = nada, o valor não se edita arrastando. */
  target: Target | null;
  rows: Row[];
  folded: boolean;
}

/** O que pode virar coluna ou faixa: tem poucos valores, e soltar o cartão muda o item. */
export const AXES = ["project", "type", "status"];

/** As faixas que dá para escolher com estas colunas: a mesma propriedade nos dois eixos não diria nada. */
export function laneChoices(columns: string): string[] {
  return AXES.filter((p) => p !== columns);
}

/** A propriedade das faixas, ou null. */
export function lanesOf(saved: unknown, columns: string): string | null {
  return laneChoices(columns).find((p) => p === saved) ?? null;
}

/** As faixas depois que as colunas passam de `from` para `to`: se eram as mesmas, os dois eixos trocam de lugar. */
export function turnLanes(saved: unknown, from: string, to: string): string | null {
  return lanesOf(saved === to ? from : saved, to);
}

/** Todos os valores possíveis, na ordem de sempre; null quando dependem dos itens. */
export function allValues(property: string, labels: Labels): string[] | null {
  if (property === "status") return allStatuses(labels.own).map((s) => statusName(s, labels));
  if (property === "type") return ITEM_TYPES.map((t) => labels.type[t]);
  return null;
}

/** Agrupa sem o Bases. Status e tipo na ordem de sempre; o resto em ordem alfabética, com "sem valor" no fim. */
export function groupByValue(items: Item[], property: string, index: ItemIndex, labels: Labels, descending = false): ValueGroup[] {
  const groups = new Map<string | null, string[]>();
  for (const item of items) {
    const v = allFields(item, index, labels)[property];
    const keys = (Array.isArray(v) ? v : [v]).map((x) => (x === null || x === undefined || x === "" ? null : String(x)));
    for (const key of keys.length ? new Set(keys) : [null]) {
      const ids = groups.get(key);
      if (ids) ids.push(item.id);
      else groups.set(key, [item.id]);
    }
  }
  const known = allValues(property, labels);
  const list = [...groups].map(([key, ids]) => ({ key, ids }));
  return list.sort((a, b) => {
    if (a.key === null || b.key === null) return Number(a.key === null) - Number(b.key === null);
    const order = known ? known.indexOf(a.key) - known.indexOf(b.key) : a.key.localeCompare(b.key, "pt-BR", { numeric: true });
    return descending ? -order : order;
  });
}

/**
 * As colunas, na ordem. Com `order` (a escolha do menu Group), só as marcadas, inclusive as vazias.
 * Sem ela, as que têm itens; status e tipo mostram também os valores sem itens, para dar onde soltar.
 */
export function pickColumns(groups: ValueGroup[], property: string, order: readonly unknown[] | null, labels: Labels): { shown: ValueGroup[]; hidden: ValueGroup[] } {
  const known = allValues(property, labels) ?? [];
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const get = (key: string | null): ValueGroup => byKey.get(key) ?? { key, ids: [] };
  const missing = known.filter((k) => !byKey.has(k)).map(get);
  if (!order) return { shown: known.length ? [...known.map(get), ...groups.filter((g) => g.key === null || !known.includes(g.key))] : groups, hidden: [] };
  // um status excluído pode continuar na escolha desta ou de outra visualização
  const gone = (key: string | null) => property === "status" && key !== null && !known.includes(key) && !byKey.has(key);
  const keys = [...new Set(order.map((v) => (v === null ? null : String(v))))].filter((k) => !gone(k));
  return { shown: keys.map(get), hidden: [...groups, ...missing].filter((g) => !keys.includes(g.key)) };
}

/** A coluna que volta entra no lugar de sempre (status e tipo), ou no fim. */
export function withColumn(keys: (string | null)[], key: string | null, known: string[] | null): (string | null)[] {
  const place = (k: string | null) => (k === null || !known ? -1 : known.indexOf(k));
  const next = place(key) < 0 ? -1 : keys.findIndex((k) => place(k) > place(key));
  return next < 0 ? [...keys, key] : [...keys.slice(0, next), key, ...keys.slice(next)];
}

/** O que soltar no grupo `key` muda. */
export function targetOf(property: string, key: string | null, index: ItemIndex, labels: Labels): Target | null {
  if (property === "status") {
    const status = allStatuses(labels.own).find((s) => statusName(s, labels) === key);
    return status ? { status } : null;
  }
  if (property === "type") {
    const type = ITEM_TYPES.find((t) => labels.type[t] === key);
    return type ? { type } : null;
  }
  if (property !== "project") return null;
  if (key === null) return { parent: null };
  // dois projetos com o mesmo nome caem no mesmo grupo: não dá para saber em qual deles
  const [project, ...others] = index.all().filter((i) => i.type === "project" && i.title === key);
  return project && !others.length ? { parent: project.id } : null;
}

export function boardGroup(property: string, { key, ids }: ValueGroup, rows: ReadonlyMap<string, Row>, folded: ReadonlySet<string>, index: ItemIndex, labels: Labels): BoardGroup {
  const id = `${property}=${key ?? ""}`;
  const target = targetOf(property, key, index, labels);
  return {
    id,
    key,
    label: key ?? (property === "project" ? "Sem projeto" : "Sem valor"),
    status: target && "status" in target ? target.status : undefined,
    target,
    rows: ids.flatMap((i) => rows.get(i) ?? []),
    folded: folded.has(id),
  };
}

/**
 * Coluna sem itens fica recolhida, a não ser as que foram abertas à mão (`open`).
 * Sem nenhum item no quadro, fica aberta a que recebe o primeiro: A fazer, Tarefa ou, na falta delas, a primeira.
 */
export function foldEmpty(columns: BoardGroup[], open: ReadonlySet<string>): BoardGroup[] {
  const isStart = ({ target }: BoardGroup) => !!target && (("status" in target && target.status === "todo") || ("type" in target && target.type === "task"));
  const start = columns.some((c) => c.rows.length) ? undefined : (columns.find(isStart) ?? columns[0]);
  return columns.map((c) => (c.rows.length || c === start || open.has(c.id) ? c : { ...c, folded: true }));
}

/** O que um item precisa para nascer neste cruzamento; null = não dá para saber. */
export function createIn(targets: (Target | null)[]): { status?: Status; type?: ItemType; parent?: string } | null {
  const made: { status?: Status; type?: ItemType; parent?: string } = {};
  for (const t of targets) {
    if (!t) return null;
    if ("status" in t) made.status = t.status;
    else if ("type" in t) made.type = t.type;
    else if (t.parent) made.parent = t.parent;
  }
  return made;
}
