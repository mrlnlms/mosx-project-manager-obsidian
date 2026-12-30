import { describe, expect, it } from "vitest";
import {
  addMinutes, at, dragBlock, drawnBlock, isAllDayMeeting, minutesBetween, minutesOf, placeDay, snap, timeBlocks,
  type PlacedBlock, type TimeBlock,
} from "../src/model/timegrid";
import type { Item } from "../src/model/types";

const DAY = "2026-12-18";

function item(id: string, fields: Partial<Item> = {}): Item {
  return {
    id, type: "meeting", parent_id: null, title: id, status: "todo", start: null, end: null, note: null, event_id: null,
    created: "2026-12-01T09:00:00", updated: "2026-12-01T09:00:00", deleted: false, depends_on: [], order: null,
    description: null, category: null, color: null, slots: [], ...fields,
  };
}

/** Bloco de reunião; só a hora vale para o dia dos testes. */
function block(id: string, start: string, end: string, title = id): TimeBlock {
  const full = (s: string) => (s.length === 5 ? `${DAY}T${s}` : s);
  const period = { start: full(start), end: full(end) };
  return { item: item(id, { title, ...period }), slot: null, ...period };
}

/** id → "coluna/colunas+span" */
const layout = (blocks: TimeBlock[], minHeight?: number) =>
  Object.fromEntries(placeDay(DAY, blocks, minHeight).map((p) => [p.item.id, `${p.column}/${p.columns}+${p.span}`]));

describe("contas de horário", () => {
  it("minutos do dia e de volta, passando de dia, mês e ano", () => {
    expect(minutesOf("2026-12-18T14:30")).toBe(870);
    expect(at(DAY, 870)).toBe("2026-12-18T14:30");
    expect(at("2026-12-31", 1440)).toBe("2027-01-01T00:00");
    expect(at("2027-01-01", -15)).toBe("2026-12-31T23:45");
    expect(at("2028-02-28", 1440 + 60)).toBe("2028-02-29T01:00");
    expect(at("2027-03-01", -1)).toBe("2027-02-28T23:59");
    expect(at(DAY, 3 * 1440 + 5)).toBe("2026-12-21T00:05");
    expect(addMinutes("2026-12-31T23:50", 20)).toBe("2027-01-01T00:10");
  });

  it("um dia tem sempre 1440 minutos, em qualquer época do ano", () => {
    // cobre as viradas de horário de verão de qualquer fuso em que o teste rode
    for (let i = 0; i < 365; i++) {
      const a = at("2018-01-01", i * 1440 + 750);
      expect(minutesBetween(a, addMinutes(a, 1440))).toBe(1440);
    }
    expect(minutesBetween("2026-12-31T23:00", "2027-01-01T01:30")).toBe(150);
    expect(minutesBetween("2026-12-18T10:00", "2026-12-18T09:00")).toBe(-60);
  });

  it("encaixe no mais próximo", () => {
    expect([7, 8, 22, 23, 1439].map((m) => snap(m))).toEqual([0, 15, 15, 30, 1440]);
    expect(snap(-8)).toBe(-15);
    expect(snap(44, 30)).toBe(30);
  });
});

describe("o que entra na grade", () => {
  it("reunião de 24 h ou mais vai para a faixa, a mais curta fica", () => {
    const day = item("a", { start: "2026-12-18T09:00", end: "2026-12-19T09:00" });
    const short = item("b", { start: "2026-12-18T09:00", end: "2026-12-19T08:59" });
    expect([day, short].map(isAllDayMeeting)).toEqual([true, false]);
    expect(timeBlocks([day, short]).map((b) => b.item.id)).toEqual(["b"]);
    expect(isAllDayMeeting({ ...day, type: "task" })).toBe(false);
  });

  it("cada horário da tarefa é um bloco, com a posição dele em slots", () => {
    const slots = [
      { start: "2026-12-18T09:00", end: "2026-12-18T10:00" },
      { start: "2026-12-18T12:00", end: "2026-12-18T11:00" },
      { start: "2026-12-19T09:00", end: "2026-12-19T10:00" },
    ];
    expect(timeBlocks([item("t", { type: "task", start: DAY, end: DAY, slots })]).map((b) => b.slot)).toEqual([0, 2]);
    expect(timeBlocks([item("a", { type: "activity", slots }), item("m", { slots })])).toEqual([]);
  });

  it("dado incoerente fica de fora, sem erro", () => {
    const bad: [string | null, string | null][] = [
      [null, null], ["2026-12-18T09:00", null], [null, "2026-12-18T09:00"], [DAY, DAY], [DAY, "2026-12-18T10:00"],
      ["2026-12-18T10:00", "2026-12-18T09:00"], ["2026-02-30T10:00", "2026-03-05T10:00"], ["2026-12-18T25:00", "2026-12-18T26:00"], ["x", "y"],
    ];
    const items = bad.map(([start, end], i) => item(`m${i}`, { start, end }));
    expect(timeBlocks(items)).toEqual([]);
    expect(items.some(isAllDayMeeting)).toBe(false);
  });
});

describe("blocos do dia", () => {
  it("quem se toca não colide", () => {
    expect(layout([block("a", "09:00", "10:00"), block("b", "10:00", "11:00")])).toEqual({ a: "0/1+1", b: "0/1+1" });
  });

  it("grupo transitivo divide a largura, e quem tem espaço à direita se estende", () => {
    const blocks = [block("a", "09:00", "12:00"), block("b", "09:30", "10:30"), block("c", "10:00", "11:00"), block("d", "11:00", "13:00"), block("e", "13:00", "14:00")];
    expect(layout(blocks)).toEqual({ a: "0/3+1", b: "1/3+1", c: "2/3+1", d: "1/3+2", e: "0/1+1" });
  });

  it("não se estende sobre um bloco que só pega parte dele", () => {
    const blocks = [block("a", "09:00", "10:00"), block("b", "09:00", "10:00"), block("c", "09:00", "09:30"), block("d", "09:45", "11:00"), block("e", "10:00", "10:30")];
    expect(layout(blocks)).toEqual({ a: "0/3+1", b: "1/3+1", c: "2/3+1", d: "2/3+1", e: "0/3+2" });
  });

  it("ordem: início, o mais longo, título, id; não depende da entrada", () => {
    const blocks = [
      block("z", "09:00", "10:00", "Ágata"), block("y", "09:00", "10:00", "Beta"), block("b", "09:00", "10:00", "Zeta"),
      block("a", "09:00", "10:00", "Zeta"), block("l", "09:00", "11:00", "Zulu"), block("i", "08:00", "08:30"),
    ];
    const ids = (list: TimeBlock[]) => placeDay(DAY, list).map((p) => p.item.id);
    expect(ids(blocks)).toEqual(["i", "l", "z", "y", "a", "b"]);
    expect(ids([...blocks].reverse())).toEqual(ids(blocks));
  });

  it("atravessar a meia-noite divide entre os dias; acabar nela, não", () => {
    const cross = block("a", "22:00", "2026-12-19T01:00");
    const exact = block("b", "22:00", "2026-12-19T00:00");
    expect(placeDay(DAY, [cross])[0]).toMatchObject({ from: 1320, to: 1440, before: false, after: true });
    expect(placeDay("2026-12-19", [cross])[0]).toMatchObject({ from: 0, to: 60, before: true, after: false });
    expect(placeDay(DAY, [exact])[0]).toMatchObject({ from: 1320, to: 1440, before: false, after: false });
    expect(placeDay("2026-12-19", [exact])).toEqual([]);
    expect(placeDay("2026-12-17", [cross, exact])).toEqual([]);
  });

  it("duração zero é um ponto no próprio dia, até à meia-noite", () => {
    const point = block("p", "00:00", "00:00");
    expect(placeDay(DAY, [point])[0]).toMatchObject({ from: 0, to: 0, before: false, after: false });
    expect(placeDay("2026-12-17", [point])).toEqual([]);
    expect(layout([block("p", "09:00", "09:00"), block("q", "09:00", "09:00")])).toEqual({ p: "0/2+1", q: "1/2+1" });
  });

  it("a altura mínima conta na sobreposição e não muda o horário", () => {
    const blocks = [block("a", "09:00", "09:05"), block("b", "09:10", "10:00")];
    expect(layout(blocks)).toEqual({ a: "0/1+1", b: "0/1+1" });
    expect(layout(blocks, 20)).toEqual({ a: "0/2+1", b: "1/2+1" });
    expect(placeDay(DAY, blocks, 20)[0]).toMatchObject({ from: 540, to: 545 });
  });

  it("dados aleatórios: quem se sobrepõe nunca divide coluna, e ninguém poderia se estender mais", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let round = 0; round < 150; round++) {
      const minHeight = [0, 20, 30][round % 3];
      const blocks = Array.from({ length: 1 + random(30) }, (_, i) => {
        const start = at(DAY, random(1700) - 200);
        const end = addMinutes(start, random(240));
        return { item: item(`m${i}`, { start, end }), slot: null, start, end };
      });
      const placed = placeDay(DAY, blocks, minHeight);
      const bottom = (p: PlacedBlock) => Math.max(p.to, p.from + Math.max(minHeight, 1));
      const overlap = (a: PlacedBlock, b: PlacedBlock) => a.from < bottom(b) && b.from < bottom(a);
      for (const a of placed) {
        expect(a.column + a.span).toBeLessThanOrEqual(a.columns);
        const others = placed.filter((b) => b !== a && overlap(a, b));
        for (const b of others) {
          expect(b.columns).toBe(a.columns);
          expect(a.column + a.span <= b.column || b.column + b.span <= a.column).toBe(true);
        }
        const right = a.column + a.span;
        if (right < a.columns) expect(others.some((b) => b.column === right)).toBe(true);
      }
    }
  });
});

describe("arrastar", () => {
  const b = { start: "2026-12-31T10:10", end: "2026-12-31T11:00" };

  it("mover desloca as duas pontas e mantém o minuto", () => {
    expect(dragBlock(b, "move", 0, 15)).toEqual({ start: "2026-12-31T10:25", end: "2026-12-31T11:15" });
    expect(dragBlock(b, "move", 1, -30)).toEqual({ start: "2027-01-01T09:40", end: "2027-01-01T10:30" });
    expect(dragBlock(b, "move", 0, 13 * 60)).toEqual({ start: "2026-12-31T23:10", end: "2027-01-01T00:00" });
  });

  it("esticar muda uma ponta e para a 15 min da outra", () => {
    expect(dragBlock(b, "end", 0, 30)).toEqual({ start: b.start, end: "2026-12-31T11:30" });
    expect(dragBlock(b, "end", 0, -300)).toEqual({ start: b.start, end: "2026-12-31T10:25" });
    expect(dragBlock(b, "start", 0, -60)).toEqual({ start: "2026-12-31T09:10", end: b.end });
    expect(dragBlock(b, "start", 1, 0)).toEqual({ start: "2026-12-31T10:45", end: b.end });
  });

  it("sem deslocamento nada muda, nem o bloco mais curto que o mínimo", () => {
    const short = { start: "2026-12-18T10:00", end: "2026-12-18T10:05" };
    for (const mode of ["move", "start", "end"] as const) expect(dragBlock(short, mode, 0, 0)).toEqual(short);
  });

  it("marcar no vazio vale nas duas direções e fica no dia", () => {
    const hours = (a: number, z: number) => Object.values(drawnBlock("2026-12-31", a, z)).map((s) => s.slice(5));
    expect(hours(545, 610)).toEqual(["12-31T09:00", "12-31T10:15"]);
    expect(hours(610, 545)).toEqual(hours(545, 610));
    expect(hours(540, 540)).toEqual(["12-31T09:00", "12-31T09:15"]);
    expect(hours(1440, 1440)).toEqual(["12-31T23:45", "01-01T00:00"]);
    expect(hours(-50, 2000)).toEqual(["12-31T00:00", "01-01T00:00"]);
  });
});
