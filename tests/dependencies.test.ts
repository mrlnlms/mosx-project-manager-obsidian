import { describe, expect, it } from "vitest";
import { dependencyConflict, dragDates } from "../src/model/calendar";
import { fileLines, makeStore, SAMPLE } from "./helpers";

const lines = SAMPLE.trimEnd().split("\n");

describe("dependências", () => {
  it("adicionar grava depends_on só na linha do item; remover tira a chave", async () => {
    const { store, storage } = await makeStore();
    store.addDependency("tsk-transcrever-gravacoes", "tsk-liberar-acesso-ao-ambiente-d");
    await store.flush();
    const after = fileLines(storage);
    const changed = after.map((l, i) => (l && l !== lines[i] ? i : -1)).filter((i) => i >= 0);
    expect(changed.length).toBe(1);
    const obj = JSON.parse(after[changed[0]]);
    expect(obj.depends_on).toEqual(["tsk-liberar-acesso-ao-ambiente-d"]);
    expect(Object.keys(obj).at(-1)).toBe("depends_on");
    store.removeDependency("tsk-transcrever-gravacoes", "tsk-liberar-acesso-ao-ambiente-d");
    await store.flush();
    expect(JSON.parse(fileLines(storage)[changed[0]])).not.toHaveProperty("depends_on");
  });

  it("linhas sem depends_on continuam iguais ao reescrever", async () => {
    const { store, storage } = await makeStore();
    store.update("act-planejamento", { title: "Planejamento" });
    await store.flush();
    expect(fileLines(storage).filter(Boolean).every((l) => !l.includes("depends_on"))).toBe(true);
  });

  it("recusa auto-dependência, ancestral/descendente, repetida e ciclo", async () => {
    const { store } = await makeStore();
    const ix = () => store.index;
    expect(ix().canDepend("tsk-transcrever-gravacoes", "tsk-transcrever-gravacoes").ok).toBe(false);
    expect(ix().canDepend("tsk-cortar-clipes-de-dificuldade", "mtg-sessao-p03").ok).toBe(false);
    expect(ix().canDepend("mtg-sessao-p03", "tsk-cortar-clipes-de-dificuldade").ok).toBe(false);
    store.addDependency("act-recrutamento", "act-planejamento");
    store.addDependency("act-campo-sessoes", "act-recrutamento");
    expect(ix().canDepend("act-recrutamento", "act-planejamento").ok).toBe(false);
    expect(ix().canDepend("act-planejamento", "act-campo-sessoes").ok).toBe(false); // ciclo de 3
    expect(() => store.addDependency("act-planejamento", "act-campo-sessoes")).toThrow(/ciclo/);
    expect(ix().dependencies("act-campo-sessoes").map((i) => i.id)).toEqual(["act-recrutamento"]);
  });

  it("pré-requisito excluído some da lista exibida", async () => {
    const { store } = await makeStore();
    store.addDependency("act-recrutamento", "act-planejamento");
    store.remove("act-planejamento");
    expect(store.index.dependencies("act-recrutamento")).toEqual([]);
  });

  it("conflito: dependente começa antes do fim do pré-requisito", async () => {
    const { store } = await makeStore();
    const a = store.get("act-campo-sessoes")!; // 2026-11-09 → 2026-12-23
    const b = store.get("act-analise-e-sintese")!; // começa 2026-12-14
    expect(dependencyConflict(a, b)).toBe(true);
    expect(dependencyConflict(store.get("act-planejamento")!, store.get("act-recrutamento")!)).toBe(false);
  });
});

describe("arrastar datas no Gantt", () => {
  it("mover, redimensionar e limites", async () => {
    const { store } = await makeStore();
    const t = store.get("tsk-enviar-termo-de-consentiment")!; // 2026-12-07 → 2026-12-11
    expect(dragDates(t, "move", 3)).toEqual({ start: "2026-12-10", end: "2026-12-14" });
    expect(dragDates(t, "start", -2)).toEqual({ start: "2026-12-05", end: "2026-12-11" });
    expect(dragDates(t, "end", 30)).toEqual({ start: "2026-12-07", end: "2027-01-10" });
    expect(dragDates(t, "start", 10)).toEqual({ start: "2026-12-11", end: "2026-12-11" });
    expect(dragDates(t, "end", -10)).toEqual({ start: "2026-12-07", end: "2026-12-07" });
  });
  it("reunião move inteira mantendo horário; só-prazo move o prazo", async () => {
    const { store } = await makeStore();
    expect(dragDates(store.get("mtg-sessao-p07")!, "end", 1)).toEqual({ start: "2026-12-02T10:00", end: "2026-12-02T11:00" });
    expect(dragDates(store.get("tsk-confirmar-presenca-rodada-1")!, "start", 2)).toEqual({ start: null, end: "2026-11-08" });
  });
});
