import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { createIn, groupByValue, laneChoices, lanesOf, pickColumns, targetOf, turnLanes } from "../src/bases/columns";
import type { Labels } from "../src/bases/fields";
import { savedBase, savedGroups } from "../src/bases/offline";
import { COLUMNS_TYPE, COLUMN_ORDER, FIXED, hubBase, withNewFixed } from "../src/bases/templates";
import { canReach, isThere } from "../src/model/board";
import { STATUSES, allStatuses, isOpenStatus } from "../src/model/types";
import { parseConfig } from "../src/blocks/config";
import { projectFromFrontmatter } from "../src/model/project";
import { shortRange } from "../src/model/dates";
import { isOverdue, query } from "../src/model/query";
import { serializeItem } from "../src/model/validate";
import { makeStore } from "./helpers";

const labels: Labels = {
  type: { project: "Projeto", activity: "Atividade", meeting: "Reunião", task: "Tarefa" },
  status: { todo: "A fazer", doing: "Fazendo", blocked: "Bloqueado", paused: "Pausado", done: "Feito", cancelled: "Cancelado" },
};

async function base() {
  const { store } = await makeStore("");
  const p = store.create({ type: "project", title: "P" });
  const q = store.create({ type: "project", title: "Q" });
  const a = store.create({ type: "activity", title: "A", parent_id: p.id });
  const t = store.create({ type: "task", title: "T", parent_id: a.id, status: "doing" });
  const loose = store.create({ type: "task", title: "Solta" });
  return { store, p, q, a, t, loose };
}

describe("colunas do quadro novo", () => {
  it("por status, mostra também os que não têm itens, na ordem de sempre", async () => {
    const { store } = await base();
    const { shown, hidden } = pickColumns(groupByValue(store.index.all(), "status", store.index, labels), "status", null, labels);
    expect(shown.map((g) => [g.key, g.ids.length])).toEqual([["A fazer", 4], ["Fazendo", 1], ["Bloqueado", 0], ["Pausado", 0], ["Feito", 0], ["Cancelado", 0]]);
    expect(hidden).toEqual([]);
  });
  it("a escolha do menu Group decide quais aparecem e em que ordem", async () => {
    const { store } = await base();
    const { shown, hidden } = pickColumns(groupByValue(store.index.all(), "status", store.index, labels), "status", ["Fazendo", "Feito"], labels);
    expect(shown.map((g) => g.key)).toEqual(["Fazendo", "Feito"]);
    expect(hidden.map((g) => [g.key, g.ids.length])).toEqual([["A fazer", 4], ["Bloqueado", 0], ["Pausado", 0], ["Cancelado", 0]]);
  });
  it("por projeto, os itens soltos vão para a última; nenhum item se repete nem some", async () => {
    const { store } = await base();
    const groups = groupByValue(store.index.all(), "project", store.index, labels);
    expect(groups.map((g) => [g.key, g.ids.length])).toEqual([["P", 3], ["Q", 1], [null, 1]]);
  });
  it("a ordem de fábrica é a dos status", () => {
    expect(COLUMN_ORDER).toEqual(STATUSES.map((s) => labels.status[s]));
    const view = savedBase(parse(hubBase())).views.find((v) => v.type === COLUMNS_TYPE);
    expect(view && savedGroups(view)).toEqual({ property: "status", order: COLUMN_ORDER, descending: false });
  });
});

describe("status criado pelo usuário", () => {
  const own: Labels = { ...labels, own: ["Em revisão"] };
  it("entra depois de Bloqueado, conta como em aberto e vira coluna mesmo vazio", async () => {
    const { store, t } = await base();
    expect(allStatuses(own.own)).toEqual(["todo", "doing", "blocked", "Em revisão", "paused", "done", "cancelled"]);
    expect(isOpenStatus("Em revisão")).toBe(true);
    const names = () => pickColumns(groupByValue(store.index.all(), "status", store.index, own), "status", null, own).shown.map((g) => [g.key, g.ids.length]);
    expect(names()[3]).toEqual(["Em revisão", 0]);
    const target = targetOf("status", "Em revisão", store.index, own);
    expect(target).toEqual({ status: "Em revisão" });
    store.update(t.id, { status: "Em revisão" });
    expect(names()[3]).toEqual(["Em revisão", 1]);
    expect(store.index.ownStatuses).toEqual(["Em revisão"]);
  });
  it("excluído, some das colunas escolhidas; com itens, continua", async () => {
    const { store, t } = await base();
    const shown = () => pickColumns(groupByValue(store.index.all(), "status", store.index, labels), "status", ["Em revisão", "Feito"], labels).shown.map((g) => g.key);
    expect(shown()).toEqual(["Feito"]);
    store.update(t.id, { status: "Em revisão" });
    expect(shown()).toEqual(["Em revisão", "Feito"]);
  });
  it("item com status que não está na lista não some ao ler o arquivo, e a linha volta igual", async () => {
    const raw = JSON.stringify({ id: "tsk-x", type: "task", parent_id: null, title: "X", status: "Em revisão", start: null, end: "2026-01-01", note: null, event_id: null, created: "", updated: "", deleted: false });
    const { store } = await makeStore(`${raw}\n`);
    const item = store.get("tsk-x");
    expect(item?.status).toBe("Em revisão");
    expect(item && serializeItem(item)).toBe(raw);
    expect(item && isOverdue(item, "2026-12-18")).toBe(true);
    expect(query(store.index, { root: null, includeSelf: false, types: null, status: null, depth: 0, sort: "tree" })).toHaveLength(1);
  });
  it("a nota de projeto só aceita os que existem; os blocos também", () => {
    const ref = { path: "Projetos/x.md", created: "", updated: "" };
    const fm = { item_id: "prj-x", status: "Em revisão" };
    expect(projectFromFrontmatter(fm, ref, own.own)?.status).toBe("Em revisão");
    expect(projectFromFrontmatter(fm, ref)).toMatchObject({ status: "todo", problems: [expect.stringContaining("desconhecido")] });
    expect(parseConfig({ status: ["Em revisão"] }, own.own).status).toEqual(["Em revisão"]);
    expect(() => parseConfig({ status: ["Em revisão"] })).toThrow("desconhecido");
  });
});

describe("faixas", () => {
  it("nunca repetem a propriedade das colunas", () => {
    expect(laneChoices("status")).toEqual(["project", "type"]);
    expect([lanesOf("project", "status"), lanesOf("status", "status"), lanesOf("none", "status"), lanesOf(null, "status")]).toEqual(["project", null, null, null]);
  });
  it("escolher nas colunas o que está nas faixas troca os dois de lugar", () => {
    expect(turnLanes("project", "status", "project")).toBe("status");
    expect(turnLanes("project", "status", "type")).toBe("project");
    // "Dentro de" não serve de faixa
    expect(turnLanes("project", "parent", "project")).toBeNull();
    expect(turnLanes(null, "status", "project")).toBeNull();
  });
});

describe("soltar numa coluna", () => {
  it("tarefa muda de projeto; projeto não entra em outro, e atividade não fica sem projeto", async () => {
    const { store, p, q, a, t, loose } = await base();
    const { index } = store;
    const [toP, toQ, toNone] = ["P", "Q", null].map((k) => targetOf("project", k, index, labels));
    expect([toP, toQ, toNone]).toEqual([{ parent: p.id }, { parent: q.id }, { parent: null }]);
    if (!toP || !toQ || !toNone) throw new Error("sem alvo");
    expect(isThere(index, t, toP)).toBe(true);
    expect([canReach(index, t, toQ).ok, canReach(index, loose, toQ).ok, canReach(index, t, toNone).ok]).toEqual([true, true, true]);
    expect([canReach(index, q, toP).ok, canReach(index, q, toNone).ok, canReach(index, a, toNone).ok]).toEqual([false, false, false]);
  });
  it("dois projetos com o mesmo nome: não dá para saber em qual soltar", async () => {
    const { store } = await base();
    store.create({ type: "project", title: "P" });
    expect(targetOf("project", "P", store.index, labels)).toBeNull();
  });
  it("tipo respeita o lugar do item; o que não se edita arrastando não aceita nada", async () => {
    const { store, loose, t } = await base();
    const { index } = store;
    expect(canReach(index, loose, { type: "activity" }).ok).toBe(false);
    expect(canReach(index, t, { type: "meeting" }).ok).toBe(true);
    expect(targetOf("end", "2026-12-18", index, labels)).toBeNull();
  });
  it("o item novo nasce com o que a coluna e a faixa dizem", () => {
    expect(createIn([{ status: "doing" }, { parent: "prj-x" }])).toEqual({ status: "doing", parent: "prj-x" });
    expect(createIn([{ status: "doing" }, null])).toBeNull();
  });
});

it("hub salvo antes do quadro novo o recebe uma vez, sem mexer no resto", () => {
  const all = parse(hubBase()).views as Record<string, unknown>[];
  const old = [...all.filter((v) => v.type !== COLUMNS_TYPE), { type: "work-items-table", name: "Quadro novo" }];
  const views = withNewFixed(old, all);
  expect(views.slice(0, old.length)).toEqual(old);
  expect(views.slice(old.length).map((v) => [v.type, v.name, v[FIXED]])).toEqual([[COLUMNS_TYPE, "Quadro novo 2", true]]);
  expect(withNewFixed(views, all)).toHaveLength(views.length);
});

it("datas curtas do cartão: mês uma vez só, ano só quando está longe", () => {
  const at = (start: string | null, end: string | null) => shortRange(start, end, "2026-12-18");
  expect([at("2027-01-04", "2027-01-13"), at("2026-11-27", "2027-01-13"), at("2026-12-10", "2026-12-18")]).toEqual(["4 → 13 jan", "27 nov → 13 jan", "10 dez → hoje"]);
  expect([at(null, "2026-12-25"), at("2027-01-04", null), at("2025-12-01", "2025-12-05"), at(null, null)]).toEqual(["até 25 dez", "início 4 jan", "1 → 5 dez 2025", ""]);
  expect([at("2026-12-19T09:00", "2026-12-19T10:00"), at("2026-12-17", "2026-12-17"), at("2027-01-04T09:00", "2027-01-05T10:00")]).toEqual(["amanhã 09:00–10:00", "ontem", "4 jan 09:00 → 5 jan 10:00"]);
});
