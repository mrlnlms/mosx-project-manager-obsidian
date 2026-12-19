import { describe, expect, it } from "vitest";
import { parseBlock } from "../src/blocks/config";
import { noteTemplate } from "../src/notes/templates";
import { parse as parseYamlLite } from "yaml";

describe("noteTemplate", () => {
  it("projeto: frontmatter sem bloco item e um bloco items com 4 abas", () => {
    const t = noteTemplate("project", "prj-x");
    expect(t.startsWith("---\nitem_id: prj-x\n---\n\n## Itens\n")).toBe(true);
    expect(t).not.toContain("```item\n");
    expect(noteTemplate("activity", "act-x").startsWith("---\nitem_id: act-x\n---\n\n```item\n```\n")).toBe(true);
    expect(t.match(/```items/g)?.length).toBe(1);
    const yaml = t.slice(t.indexOf("```items\n") + 9, t.indexOf("```", t.indexOf("```items\n") + 9));
    const { tabs } = parseBlock(parseYamlLite(yaml));
    expect(tabs.map((x) => [x.name, x.config.view])).toEqual([
      ["Em aberto", "table"],
      ["Quadro", "kanban"],
      ["Cronograma", "gantt"],
      ["Calendário", "calendar"],
    ]);
    expect(tabs[0].config.status).toEqual(["todo", "doing", "blocked"]);
    expect(tabs.every((x) => x.config.scope === "this")).toBe(true);
  });
  it("reunião e tarefa", () => {
    expect(noteTemplate("meeting", "mtg-x")).toContain("## Tarefas desta reunião");
    const task = noteTemplate("task", "tsk-x");
    expect(task).toContain("## Subitens");
    expect(task).toContain("scope: this");
  });
});
