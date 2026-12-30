import { describe, expect, it } from "vitest";
import { dashboard, relativeDay } from "../src/model/dashboard";
import { makeStore } from "./helpers";

const TODAY = "2026-12-18";
const line = (id: string, over: object = {}) =>
  JSON.stringify({ id, type: "task", parent_id: null, title: id, status: "todo", start: null, end: null, note: null, event_id: null, created: "2026-12-01T10:00:00", updated: "2026-12-01T10:00:00", deleted: false, ...over });

async function board(lines: string[], rootId: string | null = null) {
  const { store } = await makeStore(lines.join("\n") + "\n");
  const items = rootId ? store.index.subtree(rootId) : store.index.all();
  const d = dashboard(store.index, items, rootId, TODAY);
  const ids = (l: { id: string }[]) => l.map((i) => i.id);
  return { groups: d.groups.map((g) => [g.item.id, g.done, g.total, g.overdue]), overdue: ids(d.overdue), today: ids(d.today), week: ids(d.week), doing: ids(d.doing), openEnded: ids(d.openEnded) };
}

describe("Início", () => {
  it("cada item cai no cartão da sua data", async () => {
    const d = await board([
      line("tsk-ontem", { end: "2026-12-17" }),
      line("tsk-antigo", { end: "2026-12-01", status: "doing" }),
      line("tsk-hoje", { start: "2026-12-10", end: TODAY }),
      line("mtg-hoje", { type: "meeting", start: `${TODAY}T09:00`, end: `${TODAY}T10:00` }),
      line("tsk-amanha", { start: "2026-12-19", end: "2027-01-30" }),
      line("tsk-limite", { end: "2026-12-25" }),
      line("tsk-depois", { end: "2026-12-26" }),
      line("tsk-solta", { status: "blocked" }),
      line("tsk-comecou", { start: "2026-12-01" }),
      line("tsk-feita", { end: "2026-12-01", status: "done" }),
      line("tsk-pausada", { status: "paused" }),
    ]);
    expect(d).toEqual({
      groups: [], overdue: ["tsk-antigo", "tsk-ontem"], today: ["tsk-hoje", "mtg-hoje"], week: ["tsk-amanha", "tsk-limite"],
      doing: ["tsk-antigo"], openEnded: ["tsk-comecou", "tsk-solta"],
    });
  });

  it("andamento conta tarefas de todos os níveis; dentro do projeto, os grupos são as atividades", async () => {
    const lines = [
      line("prj-a", { type: "project" }),
      line("prj-fim", { type: "project", status: "done" }),
      line("act-a", { type: "activity", parent_id: "prj-a" }),
      line("tsk-1", { parent_id: "act-a", status: "done" }),
      line("tsk-2", { parent_id: "tsk-1", end: "2026-12-01" }),
      line("tsk-3", { parent_id: "prj-a", status: "cancelled" }),
      line("tsk-4", { parent_id: "prj-a" }),
    ];
    expect((await board(lines)).groups).toEqual([["prj-a", 1, 3, 1]]);
    expect((await board(lines, "prj-a")).groups).toEqual([["act-a", 1, 2, 1]]);
  });

  it("projetos com problema primeiro, depois os para olhar, e os em dia no fim; cada status com as suas tarefas", async () => {
    const { store } = await makeStore(
      [
        line("prj-dia", { type: "project", end: "2026-12-19" }),
        line("tsk-dia", { parent_id: "prj-dia", start: "2026-12-18", end: "2026-12-19" }),
        line("prj-olhar", { type: "project", end: "2026-12-30" }),
        line("tsk-presa", { parent_id: "prj-olhar", start: "2026-12-20", end: "2026-12-30", status: "blocked" }),
        line("prj-mal", { type: "project", end: "2027-01-30" }),
        line("tsk-atrasada", { parent_id: "prj-mal", end: "2026-12-01" }),
      ].join("\n") + "\n",
    );
    const { groups, byStatus } = dashboard(store.index, store.index.all(), null, TODAY);
    expect(groups.map((g) => [g.item.id, g.alerts[0]?.tone])).toEqual([["prj-mal", "bad"], ["prj-olhar", "warn"], ["prj-dia", undefined]]);
    expect([...byStatus].map(([s, items]) => [s, items.length])).toEqual([["todo", 2], ["blocked", 1]]);
  });

  it("prazo vencido vem antes, do mais antigo ao mais novo, por mais avisos que o outro tenha", async () => {
    const d = await board([
      line("prj-novo", { type: "project", end: "2026-12-16" }),
      line("tsk-a", { parent_id: "prj-novo", end: "2026-12-01" }),
      line("prj-antigo", { type: "project", end: "2026-11-15" }),
      line("tsk-b", { parent_id: "prj-antigo", end: "2026-11-10", status: "done" }),
      line("tsk-c", { parent_id: "prj-antigo", start: "2026-11-01", end: "2026-11-15", status: "cancelled" }),
      line("prj-prazo", { type: "project", end: "2027-01-30" }),
      line("tsk-d", { parent_id: "prj-prazo", end: "2026-12-01" }),
    ]);
    expect(d.groups.map(([id]) => id)).toEqual(["prj-antigo", "prj-novo", "prj-prazo"]);
  });

  it("parados: já começaram e nada mudou, nem dentro; feitos: só os da última semana, o mais recente antes", async () => {
    const at = (day: string) => `2026-12-${day}T10:00:00`;
    const { store } = await makeStore(
      [
        line("tsk-esquecida", { status: "blocked", updated: at("02") }),
        line("tsk-limite", { status: "doing", updated: at("08") }),
        line("tsk-ontem", { status: "doing", updated: at("09") }),
        line("tsk-nova", { status: "todo", updated: at("01") }),
        line("act-viva", { type: "activity", parent_id: "prj-p", status: "doing", updated: at("01") }),
        line("prj-p", { type: "project", status: "doing", updated: at("01") }),
        line("tsk-dentro", { parent_id: "act-viva", updated: at("17") }),
        line("tsk-feita", { status: "done", done_at: at("12") }),
        line("tsk-hoje", { status: "done", done_at: at("18") }),
        line("tsk-velha", { status: "done", done_at: at("11") }),
        line("tsk-sem-registro", { status: "done" }),
      ].join("\n") + "\n",
    );
    const { stale, finished } = dashboard(store.index, store.index.all(), null, TODAY);
    expect(stale.map((s) => s.item.id)).toEqual(["tsk-esquecida", "tsk-limite"]);
    expect(finished.map((i) => i.id)).toEqual(["tsk-hoje", "tsk-feita"]);
  });

  it("datas por extenso", () => {
    const say = (d: string) => relativeDay(d, TODAY);
    expect(["2026-12-15", "2026-12-17", `${TODAY}T09:00`, "2026-12-19", "2026-12-21", "2027-02-01"].map(say)).toEqual([
      "há 3 dias", "ontem", "hoje 09:00", "amanhã", "seg 21/12", "seg 01/02/2027",
    ]);
  });
});
