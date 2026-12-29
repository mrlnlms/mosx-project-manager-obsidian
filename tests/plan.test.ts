import { describe, expect, it } from "vitest";
import { planOf, planParts, slackDays } from "../src/model/plan";
import type { Item } from "../src/model/types";
import { makeStore } from "./helpers";

async function project(start: string | null, end: string | null) {
  const { store } = await makeStore("");
  const p = store.create({ type: "project", title: "P", start, end });
  const a = store.create({ type: "activity", title: "A", parent_id: p.id, start: "2026-01-01", end: "2027-12-31" });
  const add = (over: Partial<Item>, parent = a.id) => store.create({ type: "task", title: "t", parent_id: parent, ...over });
  const plan = () => planOf(store.index, store.index.get(p.id) as Item);
  const parts = () => planParts(store.index.get(p.id) as Item, plan()).map((x) => [x.kind, x.from, x.to]);
  return { store, p, a, add, plan, parts };
}

describe("planejado dentro", () => {
  it("vem das tarefas e reuniões de todos os níveis, sem as canceladas nem as datas da atividade", async () => {
    const { store, a, add, plan } = await project("2026-12-01", "2026-12-31");
    const t = add({ start: "2026-12-05", end: "2026-12-10" });
    add({ end: "2026-12-12" }, t.id);
    add({ type: "meeting", start: "2026-12-04T09:00", end: "2026-12-04T10:00" });
    add({ end: "2027-05-01", status: "cancelled" });
    expect(plan()).toEqual({ start: "2026-12-04", end: "2026-12-12", total: 3, done: 0, undated: 0 });
    expect(planOf(store.index, store.index.get(a.id) as Item)).toEqual(plan());
    expect(planOf(store.index, t)).toMatchObject({ start: "2026-12-12", total: 1 });
  });
  it("sem data conta só o que falta fazer; nada dentro ou reunião não têm planejado", async () => {
    const { store, p, add, plan } = await project("2026-12-01", "2026-12-31");
    expect(plan()).toBeNull();
    add({});
    add({ status: "done" });
    expect(plan()).toEqual({ start: null, end: null, total: 2, done: 1, undated: 1 });
    const m = add({ type: "meeting", start: "2026-12-04T09:00", end: "2026-12-04T10:00" });
    add({ end: "2026-12-20" }, m.id);
    expect(planOf(store.index, m)).toBeNull();
    expect(plan()).toMatchObject({ end: "2026-12-20" });
    expect(slackDays(store.index.get(p.id) as Item, plan()!)).toBe(11);
  });
  it("folga dos dois lados", async () => {
    const { add, parts } = await project("2026-12-01", "2026-12-31");
    expect(parts()).toEqual([]);
    add({ start: "2026-12-05", end: "2026-12-10" });
    expect(parts()).toEqual([["slack", "2026-12-01", "2026-12-04"], ["slack", "2026-12-11", "2026-12-31"]]);
  });
  it("estouro dos dois lados, e prazo igual ao planejado não mostra nada", async () => {
    const { store, p, add, plan, parts } = await project("2026-12-05", "2026-12-10");
    const t = add({ start: "2026-12-05", end: "2026-12-10" });
    expect(parts()).toEqual([]);
    store.update(t.id, { start: "2026-12-01", end: "2026-12-12" });
    expect(parts()).toEqual([["over", "2026-12-01", "2026-12-04"], ["over", "2026-12-11", "2026-12-12"]]);
    expect(slackDays(store.index.get(p.id) as Item, plan()!)).toBe(-2);
  });
  it("tudo planejado depois do prazo: a barra é folga, e o vão fica vazio", async () => {
    const { add, parts } = await project("2026-12-01", "2026-12-05");
    add({ start: "2026-12-10", end: "2026-12-12" });
    expect(parts()).toEqual([["slack", "2026-12-01", "2026-12-05"], ["over", "2026-12-10", "2026-12-12"]]);
  });
  it("sem as duas datas, só o planejado; o que passa da que existe é estouro", async () => {
    const none = await project(null, null);
    none.add({ start: "2026-12-05", end: "2026-12-10" });
    expect(none.parts()).toEqual([["only", "2026-12-05", "2026-12-10"]]);
    const end = await project(null, "2026-12-08");
    end.add({ start: "2026-12-05", end: "2026-12-10" });
    expect(end.parts()).toEqual([["only", "2026-12-05", "2026-12-08"], ["over", "2026-12-09", "2026-12-10"]]);
  });
});
