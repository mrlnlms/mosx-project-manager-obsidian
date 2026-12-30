import { describe, expect, it } from "vitest";
import { parseBlock, parseConfig } from "../src/blocks/config";

describe("parseConfig", () => {
  it("padrões e erros", () => {
    expect(parseConfig(null).view).toBe("table");
    expect(parseConfig({ view: "calendar" }).date_field).toBe("span");
    expect(parseConfig({ view: "calendar" }).color_by).toBe("status");
    expect(() => parseConfig({ color_by: "tipo" })).toThrow("color_by");
    expect(() => parseConfig({ view: "pizza" })).toThrow(/pizza/);
    expect(() => parseConfig({ colunas: [] })).toThrow(/colunas/);
  });
});

describe("parseBlock (abas)", () => {
  it("sem views: uma aba, sem barra", () => {
    const b = parseBlock({ view: "kanban" });
    expect(b.tabbed).toBe(false);
    expect(b.tabs.map((t) => t.config.view)).toEqual(["kanban"]);
  });

  it("forma curta herda as chaves comuns", () => {
    const b = parseBlock({ scope: "all", status: ["todo"], views: ["table", "kanban", "gantt"] });
    expect(b.tabbed).toBe(true);
    expect(b.tabs.map((t) => t.name)).toEqual(["Tabela", "Kanban", "Gantt"]);
    expect(b.tabs.every((t) => t.config.scope === "all" && t.config.status?.join() === "todo")).toBe(true);
  });

  it("forma longa: nome e chaves próprias sobrescrevem as comuns", () => {
    const b = parseBlock({
      status: ["todo"],
      views: [{ name: "Em aberto", view: "table", columns: ["title"] }, { view: "kanban", status: ["todo", "done"] }],
    });
    expect(b.tabs[0].name).toBe("Em aberto");
    expect(b.tabs[0].config.columns).toEqual(["title"]);
    expect(b.tabs[1].name).toBe("Kanban");
    expect(b.tabs[1].config.status).toEqual(["todo", "done"]);
  });

  it("width vale para o bloco ou só para a aba", () => {
    expect(parseConfig(null).width).toBe("readable");
    expect(parseBlock({ width: "full", views: ["table", { view: "gantt", width: "readable" }] }).tabs.map((t) => t.config.width)).toEqual(["full", "readable"]);
    expect(() => parseConfig({ width: "enorme" })).toThrow(/enorme/);
  });

  it("erros apontam a aba", () => {
    expect(() => parseBlock({ views: ["table", "pizza"] })).toThrow(/aba 2/);
    expect(() => parseBlock({ view: "table", views: ["kanban"] })).toThrow(/não os dois/);
    expect(() => parseBlock({ views: [] })).toThrow(/lista/);
  });
});
