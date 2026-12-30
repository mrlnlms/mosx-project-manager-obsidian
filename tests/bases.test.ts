import { describe, expect, it } from "vitest";
import { arrangeTree, foldRows } from "../src/bases/arrange";
import { FIELD_TYPES, allFields, editableFields, fieldValues, toChange, type Labels } from "../src/bases/fields";
import { NO_PROJECT } from "../src/blocks/hub-config";
import { hiddenTypes, inScope, savedTypes } from "../src/bases/scope";
import type { ItemType } from "../src/model/types";
import { savedBase, simpleFilter } from "../src/bases/offline";
import { FIXED, hubBase, inHubOrder, newBase, projectBase } from "../src/bases/templates";
import { parse } from "yaml";
import { makeStore } from "./helpers";

const labels: Labels = {
  type: { project: "Projeto", activity: "Atividade", meeting: "Reunião", task: "Tarefa" },
  status: { todo: "A fazer", doing: "Fazendo", blocked: "Bloqueado", paused: "Pausado", done: "Feito", cancelled: "Cancelado" },
};

async function tree() {
  const { store } = await makeStore("");
  const p = store.create({ type: "project", title: "P" });
  const a = store.create({ type: "activity", title: "A", parent_id: p.id });
  const b = store.create({ type: "activity", title: "B", parent_id: p.id });
  const a1 = store.create({ type: "task", title: "A1", parent_id: a.id });
  const a2 = store.create({ type: "task", title: "A2", parent_id: a.id });
  const show = (ids: string[], sorted: boolean, context: boolean) =>
    arrangeTree(store.index, ids, { sorted, context }).map((r) => `${"-".repeat(r.depth)}${r.item.title}${r.context ? "?" : ""}`);
  return { store, p, a, b, a1, a2, show };
}

describe("árvore na base", () => {
  it("sem ordem escolhida, vale a ordem manual", async () => {
    const { p, a, b, a1, a2, show } = await tree();
    expect(show([a2.id, b.id, p.id, a1.id, a.id], false, true)).toEqual(["P", "-A", "--A1", "--A2", "-B"]);
  });
  it("a ordem escolhida vale entre irmãos", async () => {
    const { p, a, b, a1, a2, show } = await tree();
    expect(show([a2.id, b.id, p.id, a1.id, a.id], true, true)).toEqual(["P", "-B", "-A", "--A2", "--A1"]);
  });
  it("pai fora do filtro entra como contexto; raiz única só de contexto sai", async () => {
    const { store, b, a1, show } = await tree();
    const other = store.create({ type: "task", title: "Solta" });
    expect(show([a1.id, b.id], false, true)).toEqual(["A?", "-A1", "B"]);
    expect(show([a1.id, other.id], false, true)).toEqual(["P?", "-A?", "--A1", "Solta"]);
  });
  it("em grupo não há contexto, e quem perdeu o pai sobe", async () => {
    const { p, b, a1, show } = await tree();
    expect(show([b.id, p.id, a1.id], true, false)).toEqual(["P", "-B", "-A1"]);
    expect(show([b.id, p.id, a1.id], false, false)).toEqual(["P", "-A1", "-B"]);
  });
  it("tipo escondido não entra nem como contexto, e a ordem vale entre quem sobrou", async () => {
    const { store, b, a1, a2 } = await tree();
    const b1 = store.create({ type: "task", title: "B1", parent_id: b.id });
    const show = (ids: string[], sorted: boolean, hidden: ItemType[]) =>
      arrangeTree(store.index, ids, { sorted, context: true, hidden: new Set(hidden) }).map((r) => `${"-".repeat(r.depth)}${r.item.title}${r.context ? "?" : ""}`);
    expect(show([a2.id, b1.id, a1.id], true, ["project", "activity"])).toEqual(["A2", "B1", "A1"]);
    expect(show([a1.id, a2.id, b1.id], false, ["project", "activity"])).toEqual(["A1", "A2", "B1"]);
    expect(show([a2.id, b1.id, a1.id], true, ["project"])).toEqual(["A?", "-A2", "-A1", "B?", "-B1"]);
  });
  it("recolher esconde só o que está dentro", async () => {
    const { store, p, a, b, a1, a2 } = await tree();
    const rows = arrangeTree(store.index, [p.id, a.id, b.id, a1.id, a2.id], { sorted: false, context: true });
    expect(foldRows(rows, new Set([a.id])).map((r) => r.item.title)).toEqual(["P", "A", "B"]);
    expect(rows.map((r) => r.hasKids)).toEqual([true, true, false, false, false]);
  });
  it("ciclo nos dados não trava nem some", async () => {
    const line = (id: string, parent_id: string) => JSON.stringify({ id, type: "task", parent_id, title: id, status: "todo" });
    const { store } = await makeStore([line("x", "y"), line("y", "x")].join("\n"));
    expect(arrangeTree(store.index, ["x", "y"], { sorted: true, context: true })).toHaveLength(2);
  });
});

describe("campos na base", () => {
  it("leitura traz nomes em português e o projeto", async () => {
    const { store, p, a1 } = await tree();
    expect(allFields(a1, store.index, labels)).toMatchObject({ title: "A1", type: "Tarefa", status: "A fazer", parent: "A", project: "P", path: "P / A", project_id: p.id });
  });
  it("o filtro oferece todas as propriedades do item, com nome na tela, e os valores que existem", async () => {
    const { store, a1 } = await tree();
    const other = store.create({ type: "project", title: "Ágil" });
    store.create({ type: "task", title: "T", parent_id: other.id });
    const keys = Object.keys(FIELD_TYPES).sort();
    expect(Object.keys(allFields(a1, store.index, labels)).sort()).toEqual(keys);
    const { properties } = parse(hubBase()) as { properties: Record<string, unknown> };
    expect(Object.keys(properties).map((k) => k.replace("note.", "")).sort()).toEqual(keys);
    expect(fieldValues("project", store.index, labels)).toEqual(["Ágil", "P"]);
    expect(fieldValues("parent", store.index, labels)).toEqual(["A", "Ágil", "P"]);
    expect(fieldValues("status", store.index, labels)).toEqual(Object.values(labels.status));
    expect(fieldValues("description", store.index, labels)).toEqual([]);
  });
  it("só o que mudou vira gravação", async () => {
    const { a1 } = await tree();
    const before = editableFields(a1, labels);
    expect(toChange(a1, before, { ...before }, labels)).toEqual({ patch: {}, type: null });
    const after = { ...before, status: "fazendo", start: "2026-12-18T00:00:00" };
    expect(toChange(a1, before, after, labels).patch).toEqual({ status: "doing", start: "2026-12-18" });
  });
  it("reunião guarda hora sem segundos", async () => {
    const { store } = await tree();
    const m = store.create({ type: "meeting", title: "R", start: "2026-12-18T09:00", end: "2026-12-18T10:00" });
    const before = editableFields(m, labels);
    expect(toChange(m, before, { ...before, end: "2026-12-18T11:30:00" }, labels).patch).toEqual({ end: "2026-12-18T11:30" });
  });
  it("recusa status inexistente, coluna derivada e categoria fora de projeto", async () => {
    const { a1 } = await tree();
    const before = editableFields(a1, labels);
    for (const extra of [{ status: "x" }, { status: null }, { path: "z" }, { category: "c" }])
      expect(() => toChange(a1, before, { ...before, ...extra }, labels)).toThrow();
  });
});

it("as bases prontas são YAML válido", () => {
  const types = ["work-items-table", "work-items-kanban", "work-items-gantt", "work-items-calendar", "work-items-table"];
  expect(parse(newBase()).views.map((v: { type: string }) => v.type)).toEqual(["work-items-dashboard", ...types]);
  expect(parse(projectBase().replace(/```(base)?\n/g, "")).views.map((v: { type: string }) => v.type)).toEqual(types);
});

describe("base sem o Bases", () => {
  const passes = (filter: unknown, fields: Record<string, unknown>) => {
    const { test, exact } = simpleFilter(filter);
    return [test(fields), exact];
  };
  it("entende comparações e grupos", () => {
    expect(passes('status != "Feito"', { status: "Feito" })).toEqual([false, true]);
    expect(passes("note.status == 'Feito'", { status: "Feito" })).toEqual([true, true]);
    expect(passes({ or: ['type == "Tarefa"', 'type == "Reunião"'] }, { type: "Projeto" })).toEqual([false, true]);
    expect(passes({ not: ['type == "Projeto"', { and: ['status == "Feito"'] }] }, { type: "Tarefa", status: "Feito" })).toEqual([false, true]);
    expect(passes(undefined, {})).toEqual([true, true]);
  });
  it("o que não entende não esconde nada, e é acusado", () => {
    expect(passes('path.contains("x")', {})).toEqual([true, false]);
    expect(passes({ and: ['status == "Feito"', "project_id == this.item_id"] }, { status: "Fazendo" })).toEqual([false, false]);
    expect(passes({ not: ['status == "Feito"', 'path.contains("x")'] }, { status: "Feito" })).toEqual([true, false]);
  });
  it("lê a base de fábrica por inteiro", () => {
    const { views, titleLabel } = savedBase(parse(newBase()));
    expect(views.map((v) => v.name)).toEqual(["Início", "Em aberto", "Quadro", "Cronograma", "Calendário", "Todos"]);
    expect(views.every((v) => v.exact)).toBe(true);
    expect(views[2].test({ type: "Projeto" })).toBe(false);
    expect(titleLabel).toBe("Nome");
    expect(savedBase(null).views).toEqual([]);
  });
  it("o hub nasce com as visualizações fixas, sem filtro", () => {
    const { views } = savedBase(parse(hubBase()));
    expect(views.map((v) => v.name)).toEqual(["Início", "Tabela", "Cronograma", "Calendário", "Quadro"]);
    expect(views.every((v) => v.options[FIXED] === true && v.options.filters === undefined)).toBe(true);
  });
});

describe("ordem das visualizações do hub", () => {
  it("põe as fixas salvas noutra ordem no lugar, e as do usuário depois, como estavam", () => {
    const view = (kind: string, name: string, fixed?: boolean) => ({ type: `work-items-${kind}`, name, fixed });
    const saved = [view("dashboard", "Início", true), view("table", "Tabela", true), view("kanban", "Meu nome", true), view("gantt", "Cronograma", true), view("calendar", "Calendário", true), view("table", "Z"), view("kanban", "A")];
    expect(inHubOrder(saved).map((v) => v.name)).toEqual(["Início", "Tabela", "Cronograma", "Calendário", "Meu nome", "Z", "A"]);
  });
});

describe("recorte do hub", () => {
  it("projeto traz tudo o que está dentro; tipos somam-se a ele", async () => {
    const { store, p } = await tree();
    const loose = store.create({ type: "task", title: "Solta" });
    const other = store.create({ type: "project", title: "Outro" });
    const show = (project: string | null, types?: string[]) =>
      store.index.all().filter((i) => inScope(store.index, i, { project, hidden: hiddenTypes(types) })).map((i) => i.title).sort();
    expect(show(null)).toHaveLength(7);
    expect(show(p.id)).toEqual(["A", "A1", "A2", "B", "P"]);
    expect(show(p.id, ["project", "activity"])).toEqual(["A", "B", "P"]);
    expect(show(NO_PROJECT)).toEqual([loose.title]);
    expect(show(other.id, ["task"])).toEqual([]);
    // fora de projeto, o próprio item não entra
    const a = store.index.all().find((i) => i.title === "A");
    expect(show(a?.id ?? "")).toEqual(["A1", "A2"]);
    expect(show(loose.id)).toEqual([]);
  });
  it("o calendário começa com reuniões e tarefas; escolher tudo nele fica escrito", () => {
    const calendar = "work-items-calendar";
    expect([...hiddenTypes(undefined, calendar)]).toEqual(["project", "activity"]);
    expect([...hiddenTypes(undefined, "work-items-kanban")]).toEqual(["project", "activity"]);
    expect(hiddenTypes(undefined, "work-items-gantt").size).toBe(0);
    expect(hiddenTypes(savedTypes(null, calendar), calendar).size).toBe(0);
    expect(savedTypes(null, "work-items-gantt")).toBeNull();
    expect(savedTypes(["project"], calendar)).toEqual(["project"]);
  });
});
