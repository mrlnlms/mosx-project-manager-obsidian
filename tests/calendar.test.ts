import { describe, expect, it } from "vitest";
import { axisDates, calendarDays, drawnDates, ganttSpan, monthGrid, periodDays, placeOnCalendar, shiftPeriod, weekSegments } from "../src/model/calendar";
import { keepOrder, query, rememberOrder } from "../src/model/query";
import { describeStep } from "../src/store/history";
import { makeStore } from "./helpers";

const research = async () => {
  const { store } = await makeStore();
  const rows = query(store.index, {
    root: "prj-pesquisa-de-usabilidade-app", includeSelf: false, types: null, status: null, depth: 0, sort: "tree",
  });
  return { store, items: rows.map((r) => r.item) };
};

describe("N dias sem fim de semana", () => {
  const days = (day: string) => periodDays("days", day, 1, 3, false);
  it("conta só os dias úteis", () => {
    expect(days("2026-12-17")).toEqual(["2026-12-17", "2026-12-18", "2026-12-21"]);
    expect(days("2026-12-19")).toEqual(["2026-12-21", "2026-12-22", "2026-12-23"]);
    expect(periodDays("days", "2026-12-18", 1, 3, true)).toEqual(["2026-12-18", "2026-12-19", "2026-12-20"]);
  });
  it("avançar e voltar não repete nem pula dia útil", () => {
    expect(shiftPeriod("days", "2026-12-17", 1, 3, false)).toBe("2026-12-22");
    expect(shiftPeriod("days", "2026-12-22", -1, 3, false)).toBe("2026-12-17");
    expect(shiftPeriod("days", "2026-12-19", 1, 3, false)).toBe("2026-12-24");
    expect(shiftPeriod("days", "2026-12-19", -1, 3, false)).toBe("2026-12-16");
  });
  it("a barra atravessa o fim de semana escondido; o que só está nele fica de fora", async () => {
    const { store } = await makeStore();
    const week = days("2026-12-17");
    const bar = (start: string, end: string) => weekSegments(week, [store.create({ type: "task", title: "Barra", start, end })], "span").map(({ from, to, before, after }) => ({ from, to, before, after }));
    expect(bar("2026-12-18", "2026-12-21")).toEqual([{ from: 1, to: 2, before: false, after: false }]);
    expect(bar("2026-12-19", "2026-12-21")).toEqual([{ from: 2, to: 2, before: true, after: false }]);
    expect(bar("2026-12-19", "2026-12-20")).toEqual([]);
  });
});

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
  it("marcar data não muda a linha de lugar; item novo entra no fim", async () => {
    const { store } = await makeStore("");
    const p = store.create({ type: "project", title: "P" });
    const make = (title: string) => store.create({ type: "task", title, parent_id: p.id });
    make("a");
    const b = make("b");
    store.create({ type: "task", title: "b1", parent_id: b.id });
    make("c");
    const rows = () => query(store.index, { root: null, includeSelf: false, types: null, status: null, depth: 0, sort: "tree" });
    const titles = (r: { item: { title: string } }[]) => r.map((x) => x.item.title);
    const before = rows();
    const seen = new Map(before.map((r, i) => [r.item.id, i]));
    const last = before[before.length - 1].item;
    store.update(last.id, { start: "2026-12-20", end: "2026-12-20" });
    expect(titles(rows())).not.toEqual(titles(before));
    expect(titles(keepOrder(rows(), seen))).toEqual(titles(before));
    make("d");
    expect(titles(keepOrder(rows(), seen))).toEqual([...titles(before), "d"]);
    // arrastar parte do que está na tela, não da ordem natural
    const shown = keepOrder(rows(), seen);
    const pos = new Map(shown.map((r, i) => [r.item.id, i]));
    const kids = shown.filter((r) => r.item.parent_id === p.id).map((r) => r.item);
    await new Promise((r) => setTimeout(r, 0)); // outra ação, outro passo
    store.reorder(kids[3].id, p.id, 0, pos);
    expect(store.children(p.id).map((i) => i.title)).toEqual([kids[3], kids[0], kids[1], kids[2]].map((i) => i.title));
    // desfeito, a tela volta a ser a de antes do arraste, mesmo redesenhada no meio
    const kept = new Map(pos);
    rememberOrder(keepOrder(rows(), kept), kept);
    expect(titles(keepOrder(rows(), kept))).not.toEqual(titles(shown));
    expect(describeStep(store.undo()!)).toBe(`ordem de “${kids[3].title}”`);
    expect(titles(keepOrder(rows(), kept))).toEqual(titles(shown));
  });
  it("marcar na linha: um dia, período nos dois sentidos, e completar a data que falta", async () => {
    const { store } = await makeStore();
    const none = store.get("tsk-pedir-3-depoimentos")!;
    expect(drawnDates(none, "2026-12-20", "2026-12-20")).toEqual({ start: "2026-12-20", end: "2026-12-20" });
    expect(drawnDates(none, "2026-12-20", "2026-12-15")).toEqual({ start: "2026-12-15", end: "2026-12-20" });
    const onlyStart = { ...none, start: "2026-12-10" };
    expect(drawnDates(onlyStart, "2026-12-20", "2026-12-22")).toEqual({ start: "2026-12-10", end: "2026-12-22" });
    expect(drawnDates({ ...none, end: "2026-12-10" }, "2026-12-01", "2026-12-01")).toEqual({ start: "2026-12-01", end: "2026-12-10" });
  });
  it("formas: barra, reunião em um dia, losango para só end, sem data", async () => {
    const { store } = await makeStore();
    expect(ganttSpan(store.get("act-campo-sessoes")!).shape).toBe("bar");
    expect(ganttSpan(store.get("mtg-sessao-p07")!)).toEqual({ shape: "bar", from: "2026-12-01", to: "2026-12-01" });
    expect(ganttSpan(store.get("tsk-confirmar-presenca-rodada-1")!)).toEqual({ shape: "milestone", from: "2026-11-06", to: "2026-11-06" });
    expect(ganttSpan(store.get("tsk-pedir-3-depoimentos")!).shape).toBe("none");
  });
  it("um ano errado no arquivo não estica o eixo", () => {
    expect(axisDates(["2027-01-05", "0202-12-28", "2026-12-01", "9999-01-01"], "2026-12-18")).toEqual(["2026-12-01", "2027-01-05"]);
  });
  it("atividades de Campo e Análise se sobrepõem", async () => {
    const { store } = await makeStore();
    const a = ganttSpan(store.get("act-campo-sessoes")!);
    const b = ganttSpan(store.get("act-analise-e-sintese")!);
    expect(b.from! <= a.to!).toBe(true);
  });
});
