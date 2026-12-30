import { describe, expect, it } from "vitest";
import { calendarDrag, placeName, weekSegments, withMargin } from "../src/model/calendar";
import { parseItem } from "../src/model/validate";
import type { PlanPart } from "../src/model/plan";
import type { Item } from "../src/model/types";

const mk = (id: string, type: string, start: string | null, end: string | null, title = id): Item =>
  parseItem({ id, type, title, status: "todo", start, end, parent_id: null }) as Item;

describe("arrastar no calendário", () => {
  it("mover desloca as duas datas e mantém horário", () => {
    expect(calendarDrag(mk("a", "task", "2026-12-01", "2026-12-03"), "move", 2)).toEqual({ start: "2026-12-03", end: "2026-12-05" });
    expect(calendarDrag(mk("m", "meeting", "2026-12-01T09:00", "2026-12-01T10:00"), "move", -1)).toEqual({
      start: "2026-11-30T09:00",
      end: "2026-11-30T10:00",
    });
    expect(calendarDrag(mk("p", "task", null, "2026-12-10"), "move", 1)).toEqual({ start: null, end: "2026-12-11" });
  });

  it("esticar item de um dia cria intervalo", () => {
    expect(calendarDrag(mk("p", "task", null, "2026-12-10"), "end", 2)).toEqual({ start: "2026-12-10", end: "2026-12-12" });
    expect(calendarDrag(mk("p", "task", null, "2026-12-10"), "start", -3)).toEqual({ start: "2026-12-07", end: "2026-12-10" });
    expect(calendarDrag(mk("m", "meeting", "2026-12-01T09:00", "2026-12-01T10:00"), "end", 2)).toEqual({
      start: "2026-12-01T09:00",
      end: "2026-12-03T10:00",
    });
  });

  it("uma borda não cruza a outra", () => {
    expect(calendarDrag(mk("a", "task", "2026-12-01", "2026-12-03"), "start", 5)).toEqual({ start: "2026-12-03", end: "2026-12-03" });
    expect(calendarDrag(mk("a", "task", "2026-12-01", "2026-12-03"), "end", -9)).toEqual({ start: "2026-12-01", end: "2026-12-01" });
    expect(calendarDrag(mk("m", "meeting", "2026-12-01T09:00", "2026-12-03T10:00"), "end", -2)).toEqual({
      start: "2026-12-01T09:00",
      end: "2026-12-01T10:00",
    });
  });
});

describe("barras da semana", () => {
  const week = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

  it("intervalo vira um segmento; quem cruza a semana marca continuação", () => {
    const segs = weekSegments(
      week,
      [mk("longo", "task", "2026-11-25", "2026-12-02"), mk("curto", "task", "2026-12-04", "2026-12-08"), mk("fora", "task", "2026-12-09", "2026-12-10")],
      "span",
    );
    expect(segs.map((s) => [s.item.id, s.from, s.to, s.before, s.after])).toEqual([
      ["longo", 0, 2, true, false],
      ["curto", 4, 6, false, true],
    ]);
  });

  it("sobrepostos vão para faixas diferentes; quem cabe reaproveita a faixa", () => {
    const segs = weekSegments(
      week,
      [mk("a", "task", "2026-12-01", "2026-12-03"), mk("b", "task", "2026-12-02", "2026-12-02"), mk("c", "task", "2026-12-04", "2026-12-04")],
      "span",
    );
    const lane = Object.fromEntries(segs.map((s) => [s.item.id, s.lane]));
    expect(lane).toEqual({ a: 0, b: 1, c: 0 });
  });

  it("quem começa antes fica em cima, pelo período inteiro; no mesmo dia, o mais longo; no empate, o projeto antes da atividade", () => {
    const ids = (items: Item[]) => weekSegments(week, items, "span").map((s) => s.item.id);
    expect(ids([mk("act", "activity", "2026-12-01", "2026-12-20"), mk("p", "project", "2026-11-01", "2026-12-02"), mk("t", "task", "2026-11-30", "2026-12-06")])).toEqual(["p", "t", "act"]);
    expect(ids([mk("curto", "task", "2026-12-01", "2026-12-02"), mk("longo", "task", "2026-12-01", "2026-12-20"), mk("antes", "task", "2026-11-29", "2026-12-01")])).toEqual(["antes", "longo", "curto"]);
    expect(ids([mk("act", "activity", "2026-12-01", "2026-12-05"), mk("p", "project", "2026-12-01", "2026-12-05")])).toEqual(["p", "act"]);
  });

  it("feitos e cancelados ficam abaixo de todos, mesmo começando antes", () => {
    const over = (id: string, status: Item["status"], start: string) => ({ ...mk(id, "project", start, "2026-12-20"), status });
    const items = [over("cancelado", "cancelled", "2026-11-01"), over("feito", "done", "2026-11-02"), over("parado", "paused", "2026-11-20"), mk("t", "task", "2026-12-03", "2026-12-03")];
    expect(weekSegments(week, items, "span").map((s) => [s.item.id, s.lane])).toEqual([["parado", 0], ["t", 1], ["cancelado", 2], ["feito", 3]]);
  });

  it("no mesmo dia, reunião por horário e depois tarefa, abaixo da atividade longa", () => {
    const segs = weekSegments(
      week,
      [mk("act", "activity", "2026-11-01", "2026-12-31"), mk("t", "task", "2026-12-02", "2026-12-02"), mk("m", "meeting", "2026-12-03T10:00", "2026-12-03T11:00")],
      "span",
    );
    const lane = Object.fromEntries(segs.map((s) => [s.item.id, s.lane]));
    expect(lane).toEqual({ act: 0, m: 1, t: 1 });
  });

  it("date_field end: tarefa só no prazo", () => {
    const segs = weekSegments(week, [mk("a", "task", "2026-12-01", "2026-12-03")], "end");
    expect(segs.map((s) => [s.from, s.to])).toEqual([[3, 3]]);
  });
});

describe("folga do eixo do Gantt", () => {
  it("semanas completas, com uma livre de cada lado", () => {
    // quinta 1/10 a sexta 25/12
    expect(withMargin("2026-10-01", "2026-12-25", "week")).toEqual({ from: "2026-09-21", to: "2027-01-03" });
    // segunda e domingo já são as pontas
    expect(withMargin("2026-12-14", "2026-12-20", "week")).toEqual({ from: "2026-12-07", to: "2026-12-27" });
  });
  it("meses completos, com um livre de cada lado", () => {
    expect(withMargin("2027-01-15", "2027-12-31", "month")).toEqual({ from: "2026-12-01", to: "2028-01-31" });
  });
  it("três dias na escala de dias", () => {
    expect(withMargin("2026-12-30", "2026-12-30", "day")).toEqual({ from: "2026-12-27", to: "2027-01-02" });
  });
});

describe("prazo e planejado na semana", () => {
  const week = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
  const show = (item: Item, parts: PlanPart[], others: Item[] = []) =>
    weekSegments(week, [item, ...others], "span", (i) => (i === item ? parts : [])).map((s) => [s.item.id, s.lane, ...s.pieces.map((p) => `${p.kind} ${p.from}-${p.to}${p.before ? " <" : ""}${p.after ? " >" : ""}`)]);
  it("o estouro ocupa a mesma faixa da barra, e nada entra por cima dele", () => {
    const p = mk("p", "task", "2026-12-01", "2026-12-02");
    expect(show(p, [{ kind: "over", from: "2026-12-03", to: "2026-12-10" }], [mk("t", "task", "2026-12-04", "2026-12-04")])).toEqual([
      ["p", 0, "own 1-2", "over 3-6 >"],
      ["t", 1, "own 4-4"],
    ]);
  });
  it("sem data própria ou com a barra em outra semana, o trecho aparece sozinho", () => {
    expect(show(mk("p", "project", null, null), [{ kind: "only", from: "2026-11-20", to: "2026-12-01" }])).toEqual([["p", 0, "only 0-1 <"]]);
    expect(show(mk("p", "project", "2026-11-01", "2026-11-20"), [{ kind: "over", from: "2026-11-21", to: "2026-12-01" }])).toEqual([["p", 0, "over 0-1 <"]]);
  });
});

describe("nome do item no Cronograma sem a tabela", () => {
  const at = (start: number, end: number, left = 0) => placeName({ start, end }, left, 500);
  it("começa sempre no começo da barra, curta ou comprida", () => {
    expect(at(100, 300)).toEqual({ at: "bar", x: 108, max: 392 });
    expect(at(100, 130)).toEqual({ at: "bar", x: 108, max: 392 });
  });
  it("acompanha a rolagem sem pular, até a barra sair", () => {
    expect(at(100, 300, 150)).toMatchObject({ at: "bar", x: 158 });
    expect(at(100, 300, 298)).toMatchObject({ at: "bar", x: 306 });
    expect(at(100, 300, 400)).toMatchObject({ at: "past", x: 408 });
  });
  it("na borda quando a barra ainda não apareceu", () => {
    expect(at(600, 700)).toEqual({ at: "next", x: 8, max: 492 });
    expect(at(495, 700)).toMatchObject({ at: "next", x: 8 });
  });
});
