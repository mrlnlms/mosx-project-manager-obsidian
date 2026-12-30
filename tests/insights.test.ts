import { describe, expect, it } from "vitest";
import { insights } from "../src/model/insights";
import type { NewItem } from "../src/store/store";
import { makeStore } from "./helpers";

const TODAY = "2026-12-18";

async function project(dates: Partial<NewItem> = {}) {
  const { store } = await makeStore("");
  const p = store.create({ type: "project", title: "P", status: "doing", ...dates });
  const task = (title: string, start: string | null, end = start, more: Partial<NewItem> = {}) =>
    store.create({ type: "task", title, parent_id: p.id, start: start && `2026-${start}`, end: end && `2026-${end}`, ...more });
  const say = (id = p.id) => insights(store.index, store.get(id)!, TODAY).map((i) => `${i.tone}: ${i.text.map((t) => (typeof t === "string" ? t : `“${t.title}”`)).join("")}`);
  return { store, p, task, say };
}

describe("leitura do cronograma", () => {
  it("prazo contra o planejado: folga, sem folga, estouro e sem prazo", async () => {
    const { store, p, task, say } = await project({ start: "2026-12-18", end: "2026-12-28" });
    expect(say()).toEqual(["info: Ainda não há nada planejado dentro."]);
    const t = task("T", "12-18", "12-22");
    expect(say()).toEqual(["good: Folga de 6 dias: o planejado termina em 22/12."]);
    store.update(t.id, { end: "2026-12-28" });
    expect(say()).toEqual(["info: Sem folga: o planejado termina no dia do prazo."]);
    store.update(t.id, { start: "2026-12-17", end: "2026-12-29", status: "doing" });
    expect(say()).toEqual(["bad: O planejado passa 1 dia do prazo, por causa de “T”.", "warn: O planejado começa 1 dia antes do início marcado."]);
    store.update(p.id, { start: null, end: null });
    expect(say()).toEqual(["info: Sem prazo. O planejado termina em 29/12."]);
  });

  it("atrasos, bloqueio, o que não começou, sem data e dependência", async () => {
    const { store, task, say } = await project();
    const a = task("A", "12-01", "12-10");
    task("B", "12-01", "12-15");
    const c = task("C", "12-10", "12-20");
    task("D", "12-18", "12-19", { status: "blocked" });
    task("E", null);
    store.addDependency(c.id, a.id);
    expect(say()).toEqual([
      "bad: 2 itens atrasados. O mais antigo é “A”, há 8 dias.",
      "warn: 1 item sem data: não entra nesta conta de prazo.",
      "warn: “D” está bloqueado.",
      "warn: “C” já devia ter começado.",
      "info: Sem prazo. O planejado termina em 20/12.",
    ]);
    expect(say(a.id)).toEqual(["bad: O prazo venceu há 8 dias."]);
    expect(say(c.id)).toEqual(["warn: Devia ter começado há 8 dias e continua em A fazer.", "bad: Depende de “A”, que está atrasado."].sort());
    store.update(c.id, { start: "2026-12-05" });
    expect(say()).toContain("bad: “C” começa antes de “A” terminar.");
    expect(say(c.id)).toContain("bad: Começa antes de “A” terminar.");
  });

  it("os do próprio item têm lugar e versão curta; os de dentro, não", async () => {
    const { store, p, task } = await project({ start: "2026-12-10", end: "2026-12-15" });
    const a = task("A", "12-08", "12-16");
    const c = task("C", "12-10", "12-20");
    store.addDependency(c.id, a.id);
    const places = (id: string) =>
      insights(store.index, store.get(id)!, TODAY).map((i) => (i.own ? `${i.own.at}: ${i.own.text.map((t) => (typeof t === "string" ? t : t.title)).join("")}` : "dentro"));
    expect(places(p.id).sort()).toEqual(["dentro", "dentro", "dentro", "end: Planejado passa 5 dias, por causa de C", "end: Venceu há 3 dias", "start: Planejado começa 2 dias antes"]);
    expect(places(c.id).sort()).toEqual(["depends: A termina depois do início", "start: Devia ter começado há 8 dias"]);
  });

  it("ritmo: atrás e adiantado", async () => {
    const { store, task, say } = await project({ start: "2026-12-08", end: "2026-12-27" });
    const all = ["1", "2", "3", "4"].map((n) => task(n, "12-18", "12-27", { status: "doing" }));
    expect(say()).toContain("warn: Passaram 50% do prazo, e 0% dos itens estão feitos.");
    for (const i of all.slice(0, 2)) store.update(i.id, { status: "done" });
    expect(say().join()).not.toMatch(/Passaram|Adiantado/);
    store.update(all[2].id, { status: "done" });
    expect(say()).toContain("good: Adiantado: 75% dos itens feitos com 50% do prazo.");
  });

  it("buraco no meio, só de hoje em diante, e acúmulo no fim", async () => {
    const { task, say } = await project();
    task("velho", "10-01", "10-02", { status: "done" });
    task("a", "12-18", "12-19");
    const store2 = await project();
    expect(store2.say()).toEqual(["info: Sem prazo e sem nada planejado dentro."]);
    task("b", "12-30");
    expect(say()).toContain("info: Nada marcado de 20/12 a 29/12 (10 dias).");
    const far = await project();
    far.task("a", "12-18", "12-19");
    for (const n of ["x", "y", "z"]) far.store.create({ type: "task", title: n, parent_id: far.p.id, start: "2027-01-10", end: "2027-01-12" });
    expect(far.say()).toContain("warn: 3 dos 4 itens que faltam terminam na última semana, de 06/01/2027 a 12/01/2027.");
  });

  it("feito, tudo feito dentro, parado e reunião", async () => {
    const { store, p, task, say } = await project({ end: "2026-12-25" });
    const t = task("T", "12-18");
    store.update(p.id, { status: "done" });
    expect(say()).toEqual(["warn: Está como feito, mas há 1 item em aberto dentro."]);
    store.update(p.id, { status: "doing" });
    store.update(t.id, { status: "done" });
    expect(say()).toEqual(["good: Tudo dentro está feito. Já dá para marcar como feito."]);
    store.update(t.id, { status: "todo", start: "2026-12-01", end: "2026-12-02" });
    store.update(p.id, { status: "paused" });
    expect([say(), say(t.id)]).toEqual([[], []]);
    store.update(p.id, { status: "doing" });
    const m = store.create({ type: "meeting", title: "M", parent_id: p.id, start: "2026-12-16T10:00", end: "2026-12-16T11:00" });
    expect(say(m.id)).toEqual(["bad: A reunião foi há 2 dias e continua em aberto."]);
  });
});
