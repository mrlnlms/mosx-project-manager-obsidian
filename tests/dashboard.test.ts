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
  return { groups: d.groups.map((g) => [g.item.id, g.done, g.total, g.overdue]), overdue: ids(d.overdue), today: ids(d.today), week: ids(d.week), doing: ids(d.doing), blocked: ids(d.blocked), openEnded: ids(d.openEnded) };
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
      doing: ["tsk-antigo"], blocked: ["tsk-solta"], openEnded: ["tsk-comecou", "tsk-solta"],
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

  it("datas por extenso", () => {
    const say = (d: string) => relativeDay(d, TODAY);
    expect(["2026-12-15", "2026-12-17", `${TODAY}T09:00`, "2026-12-19", "2026-12-21", "2027-02-01"].map(say)).toEqual([
      "há 3 dias", "ontem", "hoje 09:00", "amanhã", "seg 21/12", "seg 01/02/2027",
    ]);
  });
});
