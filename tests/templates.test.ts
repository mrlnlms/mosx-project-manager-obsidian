import { describe, expect, it } from "vitest";
import { noteTemplate } from "../src/notes/templates";

describe("noteTemplate", () => {
  it("projeto: frontmatter, bloco item e os 4 blocos items", () => {
    const t = noteTemplate("project", "prj-x");
    expect(t.startsWith("---\nitem_id: prj-x\n---\n\n```item\n```\n")).toBe(true);
    expect(t.match(/```items/g)?.length).toBe(4);
    for (const v of ["table", "kanban", "gantt", "calendar"]) expect(t).toContain(`view: ${v}`);
  });
  it("reunião e tarefa", () => {
    expect(noteTemplate("meeting", "mtg-x")).toContain("## Tarefas desta reunião");
    const task = noteTemplate("task", "tsk-x");
    expect(task).toContain("## Subitens");
    expect(task).toContain("scope: this");
  });
});
