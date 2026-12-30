// Horários reservados das tarefas.
import { describe, expect, it } from "vitest";
import { moveSlot, slotDays, suggestSlot } from "../src/model/slots";
import type { Item } from "../src/model/types";
import { parseItem, serializeItem } from "../src/model/validate";
import { describeStep } from "../src/store/history";
import { fileLines, makeStore, PATH, SAMPLE } from "./helpers";

const slot = (day: number, from: string, to: string) => ({ start: `2026-12-${day}T${from}`, end: `2026-12-${day}T${to}` });
const A = slot(20, "09:00", "10:00");
const B = slot(21, "14:00", "15:30");
const C = slot(22, "08:00", "08:15");
const tick = () => new Promise((r) => setTimeout(r, 0));

const base = {
  id: "tsk-t", type: "task", parent_id: null, title: "T", status: "todo", start: "2026-12-19", end: "2026-12-23", note: null,
  event_id: null, created: "2026-12-01T10:00:00", updated: "2026-12-01T10:00:00", deleted: false,
};
const line = (more: object = {}) => JSON.stringify({ ...base, ...more });
const parse = (raw: string) => parseItem(JSON.parse(raw)) as Item;
const open = (more: object = {}) => makeStore(line(more) + "\n");

describe("horário no lugar das datas", () => {
  const none = { start: null, end: null };
  const days = (more: object) => slotDays(parse(line(more))).map((d) => `${d.from.slice(8)}-${d.to.slice(8)}`).join();
  it("só vale sem início nem fim; dias seguidos se juntam, os separados não", () => {
    expect(days({ slots: [A] })).toBe("");
    expect(days({ ...none, end: "2026-12-23", slots: [A] })).toBe("");
    expect(days({ ...none, slots: [A] })).toBe("20-20");
    expect(days({ ...none, slots: [B, A] })).toBe("20-21");
    expect(days({ ...none, slots: [A, C] })).toBe("20-20,22-22");
    expect(days({ ...none, slots: [{ start: "2026-12-20T23:00", end: "2026-12-21T00:00" }] })).toBe("20-20");
  });
  it("entra no planejado de quem a contém, sem contar como sem data nem gravar", async () => {
    const { store } = await makeStore("");
    const p = store.create({ type: "project", title: "P" });
    const t = store.create({ type: "task", title: "T", parent_id: p.id });
    expect(store.index.inside(p.id)).toMatchObject({ start: null, undated: 1 });
    store.update(t.id, { slots: [A, C] });
    expect(store.index.inside(p.id)).toMatchObject({ start: "2026-12-20", end: "2026-12-22", undated: 0 });
    expect(store.get(t.id)).toMatchObject(none);
  });
});

describe("horários no arquivo", () => {
  it("linha sem horários não muda; com horários, vai e volta igual", () => {
    for (const raw of SAMPLE.split("\n").filter(Boolean)) {
      expect(parse(raw).slots).toEqual([]);
      expect(serializeItem(parse(raw))).not.toContain("slots");
    }
    for (const raw of [line(), line({ slots: [A, B] }), line({ slots: [A], futuro: 1 })]) expect(serializeItem(parse(raw))).toBe(raw);
    expect(parse(line({ slots: null })).slots).toEqual([]);
    expect(serializeItem(parse(line({ slots: null })))).toBe(line());
  });

  it("o que não dá para entender volta como estava ao editar outra coisa", async () => {
    const bad = ["amanhã", 0, false, { start: "x" }, [A, "x"], [A, { ...B, end: B.start }], [{ start: A.end, end: A.start }], [{ start: "0026-12-20T09:00", end: "0026-12-20T10:00" }], [{ ...A, sala: 3 }], [B, A]];
    for (const slots of bad) {
      const { store, storage } = await open({ slots });
      store.update("tsk-t", { status: "doing" });
      await store.flush();
      const saved = JSON.parse(fileLines(storage)[0]);
      expect(saved.status).toBe("doing");
      expect(JSON.stringify(saved.slots)).toBe(JSON.stringify(slots));
    }
  });

  it("horários novos substituem o valor inválido; desfazer o traz de volta", async () => {
    const slots = [A, "x"];
    const { store, storage } = await open({ slots });
    expect(store.get("tsk-t")?.slots).toEqual([A]);
    store.update("tsk-t", { slots: [A, B] });
    await store.flush();
    expect(JSON.parse(fileLines(storage)[0]).slots).toEqual([A, B]);
    store.undo();
    await store.flush();
    expect(JSON.parse(fileLines(storage)[0]).slots).toEqual(slots);
  });
});

describe("horários no store", () => {
  it("saem em ordem e sem repetidos, sem mexer no prazo", async () => {
    const { store, storage } = await open();
    expect(store.update("tsk-t", { slots: [C, A, B, { ...A }] })).toMatchObject({ slots: [A, B, C], start: base.start, end: base.end });
    expect(store.create({ type: "task", title: "N", slots: [B, A, B] })).toMatchObject({ slots: [A, B], start: null, end: null });
    store.update("tsk-t", { slots: [] });
    await store.flush();
    expect(fileLines(storage)[0]).not.toContain("slots");
  });

  it("recusa horário errado e horário em projeto, sem mudar nada", async () => {
    const { store } = await open({ slots: [A] });
    const set = (start: string, end: string) => () => store.update("tsk-t", { slots: [{ start, end }] });
    expect(set(A.start, A.start)).toThrow("antes do fim");
    expect(set(A.end, A.start)).toThrow("antes do fim");
    expect(set("2026-12-20", A.end)).toThrow("Horário inválido");
    expect(set("0026-12-20T09:00", A.end)).toThrow("Confira o ano");
    expect(store.get("tsk-t")?.slots).toEqual([A]);
    expect(() => store.create({ type: "project", title: "P", slots: [A] })).toThrow("Projeto não tem horários");
    const p = store.create({ type: "project", title: "P" });
    expect(() => store.update(p.id, { slots: [A] })).toThrow("Projeto não tem horários");
  });

  it("junta com o que mudou por fora", async () => {
    const outside = async (theirs: object, start: object = {}) => {
      const { store, storage } = await open(start);
      await storage.write(PATH, line({ ...start, updated: "2026-12-18T15:00:00", ...theirs }) + "\n");
      return { store, saved: async () => (await store.flush(), JSON.parse(fileLines(storage)[0])) };
    };
    const one = await outside({ title: "De lá" });
    one.store.update("tsk-t", { slots: [A] });
    expect(await one.saved()).toMatchObject({ title: "De lá", slots: [A] });

    const two = await outside({ slots: [B] }, { slots: [A] });
    two.store.update("tsk-t", { status: "doing" });
    expect(await two.saved()).toMatchObject({ status: "doing", slots: [B] });

    // de lá veio algo que não entendemos, e aqui mudou outro campo
    const three = await outside({ slots: [B, "x"] }, { slots: [A] });
    three.store.update("tsk-t", { status: "doing" });
    expect(await three.saved()).toMatchObject({ status: "doing", slots: [B, "x"] });

    const four = await outside({ title: "De lá" }, { slots: [A, "x"] });
    four.store.update("tsk-t", { slots: [C] });
    expect(await four.saved()).toMatchObject({ title: "De lá", slots: [C] });
  });

  it("desfaz e refaz", async () => {
    const { store } = await open({ slots: [A] });
    store.update("tsk-t", { slots: [A, B] });
    await tick();
    expect(describeStep(store.undo()!)).toBe("horários de “T”");
    expect(store.get("tsk-t")?.slots).toEqual([A]);
    store.redo();
    expect(store.get("tsk-t")?.slots).toEqual([A, B]);
  });

  it("vira reunião no primeiro horário; os outros tipos guardam os horários", async () => {
    const { store } = await open({ slots: [A, B] });
    expect(store.changeType("tsk-t", "meeting")).toMatchObject({ ...A, slots: [] });
    store.undo();
    expect(store.get("tsk-t")).toMatchObject({ type: "task", start: base.start, end: base.end, slots: [A, B] });
    const p = store.changeType("tsk-t", "project");
    expect(p.slots).toEqual([A, B]);
    expect(store.changeType(p.id, "task").slots).toEqual([A, B]);

    const { store: other } = await open();
    expect(other.changeType("tsk-t", "meeting")).toMatchObject({ start: "2026-12-19T09:00", end: "2026-12-19T10:00", slots: [] });
  });
});

describe("contas do painel", () => {
  it("mudar o início mantém a duração, mesmo passando da meia-noite", () => {
    expect(moveSlot(B, "2026-12-31T23:00")).toEqual({ start: "2026-12-31T23:00", end: "2027-01-01T00:30" });
  });

  it("sugere a próxima hora cheia livre, hoje ou no início da tarefa", () => {
    const now = new Date(2026, 11, 18, 15, 30);
    expect(suggestSlot(now, null, [])).toEqual(slot(18, "16:00", "17:00"));
    expect(suggestSlot(now, "2026-12-10", [])).toEqual(slot(18, "16:00", "17:00"));
    expect(suggestSlot(now, "2026-12-20", [])).toEqual(slot(20, "16:00", "17:00"));
    expect(suggestSlot(now, null, [slot(18, "16:30", "17:30")])).toEqual(slot(18, "18:00", "19:00"));
    const late = suggestSlot(new Date(2026, 11, 18, 23, 40), null, []);
    expect(late).toEqual({ start: "2026-12-18T23:00", end: "2026-12-19T00:00" });
    expect(suggestSlot(new Date(2026, 11, 18, 23, 40), null, [late])).toEqual(slot(19, "09:00", "10:00"));
  });
});
