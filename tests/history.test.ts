import { describe, expect, it } from "vitest";
import { describeStep } from "../src/store/history";
import { makeStore } from "./helpers";

const tick = () => new Promise((r) => setTimeout(r, 0));

async function tree() {
  const { store, storage } = await makeStore("");
  const p = store.create({ type: "project", title: "P" });
  const a = store.create({ type: "activity", title: "A", parent_id: p.id });
  const t = store.create({ type: "task", title: "T", parent_id: a.id, start: "2026-12-10", end: "2026-12-12" });
  const u = store.create({ type: "task", title: "U", parent_id: a.id });
  await tick();
  return { store, storage, p, a, t, u };
}

describe("desfazer e refazer", () => {
  it("volta uma ação de cada vez, na ordem inversa, e refaz", async () => {
    const { store, t } = await tree();
    store.update(t.id, { start: null, end: null });
    await tick();
    store.update(t.id, { status: "doing" });
    await tick();
    expect(describeStep(store.undo()!)).toBe("status de “T”");
    expect(store.get(t.id)).toMatchObject({ status: "todo", start: null });
    expect(describeStep(store.undo()!)).toBe("datas de “T”");
    expect(store.get(t.id)).toMatchObject({ start: "2026-12-10", end: "2026-12-12" });
    store.redo();
    store.redo();
    expect(store.get(t.id)).toMatchObject({ status: "doing", start: null, end: null });
    expect(store.redo()).toBeNull();
  });

  it("criar, excluir com o que está dentro, mover, tipo e dependência", async () => {
    const { store, a, t, u, p } = await tree();
    const titles = () => store.index.all().map((i) => i.title).sort().join("");
    store.remove(a.id);
    expect(titles()).toBe("P");
    expect(describeStep(store.undo()!)).toBe("exclusão de 3 itens");
    expect([titles(), store.children(a.id).length]).toEqual(["APTU", 2]);

    const n = store.create({ type: "task", title: "N", parent_id: p.id });
    expect(describeStep(store.undo()!)).toBe("criação de “N”");
    expect(store.get(n.id)?.deleted ?? true).toBe(true);
    store.redo();
    expect(titles()).toBe("ANPTU");
    await tick();

    store.reorder(u.id, p.id, 0);
    expect(describeStep(store.undo()!)).toBe("lugar de “U”");
    expect(store.children(a.id).map((i) => i.title)).toEqual(["T", "U"]);
    store.addDependency(u.id, t.id);
    store.undo();
    expect(store.get(u.id)?.depends_on).toEqual([]);
    store.changeType(t.id, "meeting");
    store.undo();
    expect(store.get(t.id)).toMatchObject({ type: "task", start: "2026-12-10" });
  });

  it("o que muda no mesmo instante, ou dentro de together, é um passo só; ação sem efeito não conta", async () => {
    const { store, t, u } = await tree();
    for (const i of [t, u]) store.update(i.id, { status: "done" });
    await tick();
    store.update(t.id, { status: "done" });
    await tick();
    store.undo();
    expect([t, u].map((i) => store.get(i.id)?.status)).toEqual(["todo", "todo"]);
    await store.together(async () => {
      store.update(t.id, { status: "doing" });
      await tick();
      store.update(u.id, { status: "doing" });
    });
    store.undo();
    expect([t, u].map((i) => store.get(i.id)?.status)).toEqual(["todo", "todo"]);
  });

  it("uma ação nova esquece o que dava para refazer", async () => {
    const { store, t } = await tree();
    store.update(t.id, { title: "T1" });
    store.undo();
    store.update(t.id, { title: "T2" });
    expect(store.redo()).toBeNull();
    expect(store.get(t.id)?.title).toBe("T2");
  });

  it("não passa por cima do que mudou depois, nem apaga itens novos de dentro", async () => {
    const { store, t, a } = await tree();
    store.update(t.id, { title: "T1", status: "doing" });
    const step = store.lastStep!;
    store.update(t.id, { title: "T2" });
    await tick();
    store.undo(step);
    expect(store.get(t.id)).toMatchObject({ title: "T2", status: "todo" });
    expect(store.undo(step)).toBeNull();

    const n = store.create({ type: "task", title: "N", parent_id: a.id });
    const made = store.lastStep!;
    store.create({ type: "task", title: "dentro", parent_id: n.id });
    await tick();
    expect(() => store.undo(made)).toThrow("itens novos dentro");
    expect(store.children(n.id).length).toBe(1);
  });
});
