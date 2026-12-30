import { describe, expect, it } from "vitest";
import { agenda, dayLevel, hoursLabel, yearCounts } from "../src/model/calendar-overview";
import { parseItem } from "../src/model/validate";
import type { Item, Slot } from "../src/model/types";

const mk = (id: string, type: string, start: string | null, end: string | null, more: { status?: string; slots?: Slot[] } = {}): Item => ({
  ...(parseItem({ id, type, title: id, status: more.status ?? "todo", start, end, parent_id: null }) as Item),
  slots: more.slots ?? [],
});

const slot = (day: string, from: string, to: string): Slot => ({ start: `${day}T${from}`, end: `${day}T${to}` });

describe("contagem do ano", () => {
  const days = (items: Item[], year = 2026) => Object.fromEntries([...yearCounts(items, year)].map(([d, c]) => [d, [c.due, c.meetings]]));

  it("conta o prazo, ou o início se não há prazo, e nunca o período", () => {
    expect(
      days([mk("so-inicio", "task", "2026-03-02", null), mk("so-fim", "task", null, "2026-03-05"), mk("longa", "task", "2026-01-10", "2026-04-10"), mk("sem-data", "task", null, null)]),
    ).toEqual({ "2026-03-02": [1, 0], "2026-03-05": [1, 0], "2026-04-10": [1, 0] });
  });

  it("reunião de vários dias conta só no dia em que começa", () => {
    expect(days([mk("m", "meeting", "2026-12-01T09:00", "2026-12-03T18:00"), mk("t", "task", null, "2026-12-01")])).toEqual({ "2026-12-01": [1, 1] });
  });

  it("feito conta; cancelado e horário reservado, não", () => {
    expect(
      days([
        mk("feita", "task", null, "2026-05-01", { status: "done" }),
        mk("cancelada", "task", null, "2026-05-01", { status: "cancelled" }),
        mk("horarios", "task", null, "2026-05-08", { slots: [slot("2026-05-04", "09:00", "10:00")] }),
      ]),
    ).toEqual({ "2026-05-01": [1, 0], "2026-05-08": [1, 0] });
  });

  it("virada de ano: cada um no ano do seu dia", () => {
    const items = [mk("atravessa", "task", "2026-12-20", "2027-01-05"), mk("reveillon", "meeting", "2026-12-31T22:00", "2027-01-01T02:00")];
    expect(days(items, 2026)).toEqual({ "2026-12-31": [0, 1] });
    expect(days(items, 2027)).toEqual({ "2027-01-05": [1, 0] });
  });

  it("29 de fevereiro", () => {
    expect(days([mk("b", "task", null, "2028-02-29")], 2028)).toEqual({ "2028-02-29": [1, 0] });
  });

  it("faixas da cor", () => {
    expect([0, 1, 2, 3, 4, 5, 40].map(dayLevel)).toEqual([0, 1, 2, 3, 3, 4, 4]);
  });
});

describe("lista", () => {
  const list = (items: Item[], from = "2026-12-18") =>
    agenda(items, from).map(({ day, entries }) => [day, ...entries.map((e) => `${e.kind === "time" ? e.start.slice(11) : e.kind} ${e.item.id}`)]);

  it("no dia: o que tem hora, por horário, depois prazos, depois inícios", () => {
    expect(
      list([
        mk("comeca", "task", "2026-12-18", "2026-12-22"),
        mk("prazo-b", "task", null, "2026-12-18"),
        mk("prazo-a", "activity", "2026-12-01", "2026-12-18"),
        mk("reuniao", "meeting", "2026-12-18T14:00", "2026-12-18T15:30"),
        mk("foco", "task", null, null, { slots: [slot("2026-12-18", "16:00", "17:00"), slot("2026-12-18", "09:00", "10:00")] }),
      ]),
    ).toEqual([
      ["2026-12-18", "09:00 foco", "14:00 reuniao", "16:00 foco", "due prazo-a", "due prazo-b", "start comeca"],
      ["2026-12-22", "due comeca"],
    ]);
  });

  it("horário e prazo no mesmo dia: só no horário; nos outros dias, os dois", () => {
    const t = mk("t", "task", "2026-12-19", "2026-12-21", { slots: [slot("2026-12-19", "09:00", "10:00"), slot("2026-12-20", "09:00", "10:00"), slot("2026-12-21", "09:00", "10:00")] });
    expect(list([t])).toEqual([["2026-12-19", "09:00 t"], ["2026-12-20", "09:00 t"], ["2026-12-21", "09:00 t"]]);
    expect(list([{ ...t, slots: t.slots.slice(1, 2) }])).toEqual([["2026-12-19", "start t"], ["2026-12-20", "09:00 t"], ["2026-12-21", "due t"]]);
  });

  it("só tarefa mostra os horários reservados", () => {
    expect(list([mk("a", "activity", null, "2026-12-20", { slots: [slot("2026-12-19", "09:00", "10:00")] })])).toEqual([["2026-12-20", "due a"]]);
  });

  it("início igual ao fim aparece uma vez; só com início, como início", () => {
    expect(list([mk("um-dia", "task", "2026-12-20", "2026-12-20"), mk("aberta", "task", "2026-12-21", null)])).toEqual([["2026-12-20", "due um-dia"], ["2026-12-21", "start aberta"]]);
  });

  it("hoje entra inteiro; o que veio antes ou só atravessa, não", () => {
    expect(
      list([
        mk("cedo", "meeting", "2026-12-18T00:00", "2026-12-18T00:30"),
        mk("ontem", "meeting", "2026-12-17T22:00", "2026-12-18T02:00"),
        mk("vencida", "task", null, "2026-12-17"),
        mk("longa", "task", "2026-10-01", "2027-02-28"),
      ]),
    ).toEqual([["2026-12-18", "00:00 cedo"], ["2027-02-28", "due longa"]]);
  });

  it("reunião de vários dias só no primeiro; os dias seguem em ordem na virada do ano", () => {
    expect(list([mk("jan", "task", null, "2027-01-01"), mk("m", "meeting", "2026-12-30T09:00", "2027-01-02T18:00"), mk("bissexto", "task", null, "2028-02-29")])).toEqual([
      ["2026-12-30", "09:00 m"],
      ["2027-01-01", "due jan"],
      ["2028-02-29", "due bissexto"],
    ]);
  });

  it("nada com data", () => {
    expect(agenda([mk("x", "task", null, null)], "2026-12-18")).toEqual([]);
  });

  it("texto do horário", () => {
    expect(hoursLabel("2026-12-18T14:00", "2026-12-18T15:30")).toBe("14:00–15:30");
    expect(hoursLabel("2026-12-31T22:00", "2027-01-01T00:30")).toBe("22:00–00:30");
    expect(hoursLabel("2026-12-01T09:00", "2026-12-02T09:00")).toBe("09:00 → 02/12");
    expect(hoursLabel("2026-12-01T09:00", "2026-12-03T18:00")).toBe("09:00 → 03/12");
    expect(hoursLabel("2026-12-01T09:00", null)).toBe("09:00");
  });
});
