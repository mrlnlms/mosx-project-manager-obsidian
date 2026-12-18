import { describe, expect, it } from "vitest";
import { calendarDays, ganttSpan, monthGrid, placeOnCalendar } from "../src/model/calendar";
import { query } from "../src/model/query";
import { makeStore } from "./helpers";

const research = async () => {
  const { store } = await makeStore();
  const rows = query(store.index, {
    root: "prj-pesquisa-de-usabilidade-app", includeSelf: false, types: null, status: null, tags: [], depth: 0, sort: "tree",
  });
  return { store, items: rows.map((r) => r.item) };
};

describe("calendário", () => {
  it("dezembro de 2026 no projeto de pesquisa (aceite M5)", async () => {
    const { items } = await research();
    const { byDay } = placeOnCalendar(items, "end");
    const has = (day: string, id: string) => (byDay.get(day) ?? []).some((i) => i.id === id);
    expect(has("2026-12-01", "mtg-sessao-p07")).toBe(true);
    expect(has("2026-12-03", "mtg-sessao-p08")).toBe(true);
    expect(has("2026-12-10", "mtg-sessao-p09")).toBe(true);
    expect(has("2026-12-17", "mtg-sessao-p10")).toBe(true);
    expect(has("2026-12-21", "mtg-sessao-p11-reposicao")).toBe(true);
    expect(has("2026-12-04", "mtg-checkpoint-semanal-04-12")).toBe(true);
    expect(has("2026-12-18", "mtg-checkpoint-semanal-18-12")).toBe(true);
    expect(byDay.get("2026-12-18")?.[0].id).toBe("mtg-checkpoint-semanal-18-12");
    // tarefa aparece no prazo
    expect(has("2026-12-11", "tsk-enviar-termo-de-consentiment")).toBe(true);
  });

  it("itens sem data ficam fora e são contados", async () => {
    const { store } = await makeStore();
    const items = store.index.subtree("prj-portfolio-e-cases");
    const p = placeOnCalendar(items, "end");
    expect(p.undated).toBe(2);
    const all = [...p.byDay.values()].flat().map((i) => i.id);
    expect(all).not.toContain("tsk-pedir-3-depoimentos");
  });

  it("date_field start e span", async () => {
    const { store } = await makeStore();
    const t = store.get("tsk-enviar-termo-de-consentiment")!; // 2026-12-07 → 2026-12-11
    expect(calendarDays(t, "start")).toEqual(["2026-12-07"]);
    expect(calendarDays(t, "span")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(calendarDays(store.get("tsk-confirmar-presenca-rodada-1")!, "start")).toEqual(["2026-11-06"]);
  });

  it("grade de dezembro/2026 começando na segunda e no domingo", () => {
    const mon = monthGrid(2026, 12, 1);
    expect(mon[0][0]).toBe("2026-11-30");
    expect(mon[0][1]).toBe("2026-12-01");
    expect(mon[mon.length - 1][6]).toBe("2027-01-03");
    const sun = monthGrid(2026, 12, 0);
    expect(sun[0][0]).toBe("2026-11-29");
  });
});

describe("gantt", () => {
  it("formas: barra, reunião em um dia, losango para só end, sem data", async () => {
    const { store } = await makeStore();
    expect(ganttSpan(store.get("act-campo-sessoes")!).shape).toBe("bar");
    expect(ganttSpan(store.get("mtg-sessao-p07")!)).toEqual({ shape: "bar", from: "2026-12-01", to: "2026-12-01" });
    expect(ganttSpan(store.get("tsk-confirmar-presenca-rodada-1")!)).toEqual({ shape: "milestone", from: "2026-11-06", to: "2026-11-06" });
    expect(ganttSpan(store.get("tsk-pedir-3-depoimentos")!).shape).toBe("none");
  });
  it("atividades de Campo e Análise se sobrepõem", async () => {
    const { store } = await makeStore();
    const a = ganttSpan(store.get("act-campo-sessoes")!);
    const b = ganttSpan(store.get("act-analise-e-sintese")!);
    expect(b.from! <= a.to!).toBe(true);
  });
});
