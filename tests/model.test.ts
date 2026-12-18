import { describe, expect, it } from "vitest";
import { query, isOverdue, type QuerySpec } from "../src/model/query";
import { makeStore, TODAY } from "./helpers";

const base: QuerySpec = { root: null, includeSelf: false, types: null, status: null, tags: [], depth: 0, sort: "tree" };

describe("carregamento da amostra", () => {
  it("120 itens com as contagens da SPEC §9", async () => {
    const { store } = await makeStore();
    const all = store.index.all();
    expect(all.length).toBe(120);
    const count = (k: "type" | "status") =>
      all.reduce<Record<string, number>>((acc, it) => ((acc[it[k]] = (acc[it[k]] ?? 0) + 1), acc), {});
    expect(count("type")).toEqual({ project: 4, activity: 8, meeting: 27, task: 81 });
    expect(count("status")).toEqual({ done: 72, doing: 20, todo: 25, blocked: 2, cancelled: 1 });
  });
});

describe("subtree e caminho", () => {
  it("contagens de subárvore", async () => {
    const { store } = await makeStore();
    expect(store.index.subtree("prj-pesquisa-de-usabilidade-app").length).toBe(61);
    expect(store.index.subtree("act-campo-sessoes").length).toBe(26);
    expect(store.index.subtree("prj-portfolio-e-cases").length).toBe(17);
    expect(store.index.subtree("prj-viagem-de-fim-de-ano").length).toBe(11);
    expect(store.index.subtree("prj-viagem-de-fim-de-ano", { includeSelf: true }).length).toBe(12);
  });

  it("caminho mais fundo, exatamente como na SPEC §3", async () => {
    const { store } = await makeStore();
    const p = store.index.pathOf("tsk-cortar-clipes-de-dificuldade");
    expect(p.text).toBe(
      "Pesquisa de usabilidade — App de pagamentos / Campo — sessões / Conduzir sessões de usabilidade / Sessão P03 / Revisar gravação P03 / Cortar clipes de dificuldade",
    );
    expect(p.ancestors.length).toBe(5);
    expect(p.orphan).toBe(false);
  });

  it("subtree em ordem de árvore: cada item vem depois do pai", async () => {
    const { store } = await makeStore();
    const seen = new Set(["prj-pesquisa-de-usabilidade-app"]);
    for (const it of store.index.subtree("prj-pesquisa-de-usabilidade-app")) {
      expect(seen.has(it.parent_id as string)).toBe(true);
      seen.add(it.id);
    }
  });
});

describe("canMove", () => {
  it("recusa projeto dentro de descendente, atividade fora de projeto; aceita tarefa solta", async () => {
    const { store } = await makeStore();
    const ix = store.index;
    expect(ix.canMove("prj-pesquisa-de-usabilidade-app", "act-campo-sessoes").ok).toBe(false);
    expect(ix.canMove("act-campo-sessoes", null).ok).toBe(false);
    expect(ix.canMove("act-campo-sessoes", "mtg-sessao-p03").ok).toBe(false);
    expect(ix.canMove("act-campo-sessoes", "prj-portfolio-e-cases").ok).toBe(true);
    expect(ix.canMove("tsk-cortar-clipes-de-dificuldade", null).ok).toBe(true);
    // ciclo: reunião para dentro da própria tarefa neta
    expect(ix.canMove("mtg-sessao-p03", "tsk-cortar-clipes-de-dificuldade").ok).toBe(false);
    expect(ix.canMove("mtg-sessao-p03", "mtg-sessao-p03").ok).toBe(false);
  });
});

describe("query", () => {
  it("em aberto no projeto de pesquisa = 21 (aceite M2)", async () => {
    const { store } = await makeStore();
    const rows = query(store.index, { ...base, root: "prj-pesquisa-de-usabilidade-app", status: ["todo", "doing", "blocked"] });
    expect(rows.length).toBe(21);
  });

  it("Kanban de tarefas do projeto de pesquisa: 6/7/2/21, cancelled oculto (aceite M3)", async () => {
    const { store } = await makeStore();
    const rows = query(store.index, { ...base, root: "prj-pesquisa-de-usabilidade-app", types: ["task"] });
    const by = (s: string) => rows.filter((r) => r.item.status === s).length;
    expect([by("todo"), by("doing"), by("blocked"), by("done"), by("cancelled")]).toEqual([6, 7, 2, 21, 0]);
    const withCancelled = query(
      store.index,
      { ...base, root: "prj-pesquisa-de-usabilidade-app", types: ["task"] },
      { showCancelled: true },
    );
    expect(withCancelled.filter((r) => r.item.status === "cancelled").length).toBe(1);
  });

  it("depth, include_self, tags e sort", async () => {
    const { store } = await makeStore();
    const root = "prj-pesquisa-de-usabilidade-app";
    const d1 = query(store.index, { ...base, root, depth: 1, status: ["todo", "doing", "blocked", "done", "cancelled"] });
    expect(d1.every((r) => r.depth === 1)).toBe(true);
    expect(d1.filter((r) => r.item.type === "activity").length).toBe(5);
    const self = query(store.index, { ...base, root, includeSelf: true, depth: 1 });
    expect(self[0].item.id).toBe(root);
    expect(self[0].depth).toBe(0);
    const all = query(store.index, { ...base, sort: "start" });
    const starts = all.map((r) => r.item.start).filter((s): s is string => s !== null);
    expect([...starts].sort()).toEqual(starts);
    const tagged = query(store.index, { ...base, tags: ["pesquisa"] });
    expect(tagged.every((r) => r.item.tags.includes("pesquisa"))).toBe(true);
    expect(tagged.length).toBeGreaterThan(0);
  });

  it("atrasado: só tsk-enviar-termo-de-consentiment", async () => {
    const { store } = await makeStore();
    const late = store.index.all().filter((it) => isOverdue(it, TODAY));
    expect(late.map((i) => i.id)).toEqual(["tsk-enviar-termo-de-consentiment"]);
  });
});
