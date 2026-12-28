import { describe, expect, it } from "vitest";
import { fileLines, makeStore, SAMPLE } from "./helpers";

const lines = SAMPLE.trimEnd().split("\n");
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("ordem manual", () => {
  it("reorder renumera os irmãos e muda só as linhas deles", async () => {
    const { store, storage } = await makeStore();
    expect(ids(store.children("act-planejamento"))).toEqual([
      "mtg-kickoff-com-stakeholders",
      "tsk-escrever-plano-de-pesquisa",
      "tsk-construir-roteiro-de-sessao",
    ]);
    store.reorder("tsk-construir-roteiro-de-sessao", "act-planejamento", 0);
    expect(ids(store.children("act-planejamento"))).toEqual([
      "tsk-construir-roteiro-de-sessao",
      "mtg-kickoff-com-stakeholders",
      "tsk-escrever-plano-de-pesquisa",
    ]);
    await store.flush();
    const after = fileLines(storage);
    const changed = after.map((l, i) => (l && l !== lines[i] ? i : -1)).filter((i) => i >= 0);
    expect(changed.length).toBe(3);
    expect(Object.keys(JSON.parse(after[changed[0]])).at(-1)).toBe("order");
  });

  it("segundo reorder só reescreve quem mudou de posição", async () => {
    const { store, storage } = await makeStore();
    store.reorder("tsk-construir-roteiro-de-sessao", "act-planejamento", 0);
    await store.flush();
    const before = fileLines(storage);
    store.reorder("tsk-escrever-plano-de-pesquisa", "act-planejamento", 1);
    await store.flush();
    const after = fileLines(storage);
    expect(after.filter((l, i) => l !== before[i]).length).toBe(2);
  });

  it("item novo sem order vai para o fim do grupo ordenado", async () => {
    const { store } = await makeStore();
    store.reorder("tsk-construir-roteiro-de-sessao", "act-planejamento", 0);
    const n = store.create({ type: "task", title: "Nova", parent_id: "act-planejamento", start: "2026-01-01" });
    expect(ids(store.children("act-planejamento")).at(-1)).toBe(n.id);
  });

  it("vários de uma vez: ficam juntos, na ordem dada; se um não puder, nenhum muda", async () => {
    const { store } = await makeStore("");
    const p = store.create({ type: "project", title: "P" });
    const q = store.create({ type: "project", title: "Q" });
    const make = (title: string, parent_id: string, type: "task" | "activity" = "task") => store.create({ type, title, parent_id, place: "last" });
    const a = make("a", p.id);
    const a1 = make("a1", a.id);
    const b = make("b", p.id);
    const act = make("act", p.id, "activity");
    const x = make("x", q.id);
    make("y", q.id);
    expect(store.index.topmost([a.id, a1.id, b.id]).map((i) => i.title)).toEqual(["a", "b"]);
    expect(store.reorderMany([b.id, a.id], q.id, 1)).toBe(0);
    expect(store.children(q.id).map((i) => i.title)).toEqual(["x", "b", "a", "y"]);
    expect(store.children(a.id).map((i) => i.title)).toEqual(["a1"]);
    expect(() => store.reorderMany([b.id, p.id], x.id, 0)).toThrow();
    expect(store.get(b.id)?.parent_id).toBe(q.id);
    expect(store.reorderMany([act.id, b.id], x.id, 0)).toBe(1); // atividade fora de projeto vira tarefa
    expect(store.children(x.id).map((i) => [i.title, i.type])).toEqual([["act", "task"], ["b", "task"]]);
  });

  it("reorder com outro pai move e valida a hierarquia", async () => {
    const { store } = await makeStore();
    store.reorder("tsk-escrever-plano-de-pesquisa", "act-recrutamento", 0);
    expect(store.get("tsk-escrever-plano-de-pesquisa")?.parent_id).toBe("act-recrutamento");
    expect(ids(store.children("act-recrutamento"))[0]).toBe("tsk-escrever-plano-de-pesquisa");
    expect(() => store.reorder("act-planejamento", "tsk-construir-roteiro-de-sessao", 0)).toThrow();
  });

  it("atividade arrastada para dentro de outra atividade vira tarefa", async () => {
    const { store } = await makeStore();
    const r = store.reorder("act-planejamento", "act-recrutamento", 0);
    expect(r.converted).toBe(true);
    expect(store.get("act-planejamento")?.type).toBe("task");
    expect(store.get("act-planejamento")?.parent_id).toBe("act-recrutamento");
    expect(store.reorder("act-recrutamento", "prj-pesquisa-de-usabilidade-app", 0).converted).toBe(false);
  });
});

describe("mudar tipo", () => {
  it("tarefa filha de projeto vira atividade e volta", async () => {
    const { store } = await makeStore();
    const t = store.create({ type: "task", title: "Solta", parent_id: "prj-pesquisa-de-usabilidade-app" });
    expect(store.index.typeChoices(t.id)).toEqual(["activity", "meeting", "task"]);
    expect(store.changeType(t.id, "activity").type).toBe("activity");
    expect(store.changeType(t.id, "task").type).toBe("task");
  });

  it("tarefa dentro de atividade não vira atividade; atividade com filhos vira tarefa", async () => {
    const { store } = await makeStore();
    expect(store.index.typeChoices("tsk-escrever-plano-de-pesquisa")).toEqual(["meeting", "task"]);
    expect(() => store.changeType("tsk-escrever-plano-de-pesquisa", "activity")).toThrow(/projeto/);
    expect(store.index.typeChoices("act-planejamento")).toEqual(["activity", "meeting", "task"]);
    expect(store.index.typeChoices("mtg-kickoff-com-stakeholders")).toEqual(["meeting", "task"]);
  });

  it("projeto com atividades não deixa de ser projeto; tarefa raiz pode virar projeto", async () => {
    const { store } = await makeStore();
    expect(store.index.typeChoices("prj-pesquisa-de-usabilidade-app")).toEqual(["project"]);
    const t = store.create({ type: "task", title: "Raiz" });
    expect(store.index.typeChoices(t.id)).toEqual(["project", "meeting", "task"]);
  });

  it("tarefa vira reunião no dia dela, 09:00–10:00; reunião volta a tarefa só com o dia", async () => {
    const { store } = await makeStore();
    const t = store.create({ type: "task", title: "Sync", parent_id: "act-planejamento", start: "2026-12-20", end: "2026-12-22" });
    const m = store.changeType(t.id, "meeting");
    expect([m.start, m.end]).toEqual(["2026-12-20T09:00", "2026-12-20T10:00"]);
    const back = store.changeType(t.id, "task");
    expect([back.start, back.end]).toEqual(["2026-12-20", "2026-12-20"]);
    const u = store.create({ type: "task", title: "Sem data", parent_id: "act-planejamento" });
    expect(store.changeType(u.id, "meeting").start).toBe("2026-12-18T09:00");
  });
});

describe("descrição", () => {
  it("grava só quando tem texto, no fim, e só na linha do item", async () => {
    const { store, storage } = await makeStore();
    store.update("tsk-escrever-plano-de-pesquisa", { description: "  Linha 1\nLinha 2  " });
    await store.flush();
    let after = fileLines(storage);
    const changed = after.map((l, i) => (l && l !== lines[i] ? i : -1)).filter((i) => i >= 0);
    expect(changed.length).toBe(1);
    const obj = JSON.parse(after[changed[0]]);
    expect(Object.keys(obj).at(-1)).toBe("description");
    expect(obj.description).toBe("Linha 1\nLinha 2");
    expect(after[changed[0]]).not.toContain("\n");

    store.update("tsk-escrever-plano-de-pesquisa", { description: "   " });
    await store.flush();
    after = fileLines(storage);
    expect(store.get("tsk-escrever-plano-de-pesquisa")?.description).toBeNull();
    expect(after[changed[0]]).not.toContain("description");
  });
});
