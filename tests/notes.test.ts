import { describe, expect, it } from "vitest";
import { baseNotePath, sanitizeFileName, uniqueNotePath } from "../src/notes/paths";
import { makeStore } from "./helpers";

const F = { projectFolder: "Projetos", meetingFolder: "Reuniões", taskFolder: "Tarefas" };

describe("caminho da nota", () => {
  it("bate com os caminhos da amostra", async () => {
    const { store } = await makeStore();
    for (const it of store.index.all().filter((i) => i.note)) expect(baseNotePath(it, F)).toBe(it.note);
  });
  it("tarefa e atividade vão para Tarefas", async () => {
    const { store } = await makeStore();
    expect(baseNotePath(store.get("act-planejamento")!, F)).toBe("Tarefas/Planejamento.md");
    expect(baseNotePath(store.get("tsk-cortar-clipes-de-dificuldade")!, F)).toBe("Tarefas/Cortar clipes de dificuldade.md");
  });
  it("sanitiza só os caracteres inválidos, preserva — e acentos", () => {
    expect(sanitizeFileName('a\\b/c:d*e?f"g<h>i|j#k^l[m]n')).toBe("a b c d e f g h i j k l m n");
    expect(sanitizeFileName("Revisão — síntese")).toBe("Revisão — síntese");
  });
  it("desempate com (2), (3)", () => {
    const taken = new Set(["Tarefas/X.md", "Tarefas/X (2).md"]);
    expect(uniqueNotePath("Tarefas/X.md", (p) => taken.has(p))).toBe("Tarefas/X (3).md");
    expect(uniqueNotePath("Tarefas/Y.md", (p) => taken.has(p))).toBe("Tarefas/Y.md");
  });
});
