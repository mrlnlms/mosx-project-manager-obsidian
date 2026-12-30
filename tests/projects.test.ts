import { describe, expect, it } from "vitest";
import { parseBlock } from "../src/blocks/config";
import { HUB_TYPE, hubConfig, hubState } from "../src/blocks/hub-config";
import { query } from "../src/model/query";
import { adoptFrontmatter, projectFromFrontmatter, writeProjectFields, type Frontmatter } from "../src/model/project";
import type { Item } from "../src/model/types";
import type { ProjectNotes } from "../src/store/projects";
import { MemoryStorage } from "../src/store/storage";
import { Store } from "../src/store/store";
import { fileLines, PATH, SAMPLE } from "./helpers";

const REF = { path: "Projetos/Meu projeto.md", created: "2026-12-01T10:00:00", updated: "2026-12-01T10:00:00" };
const read = (fm: Frontmatter) => projectFromFrontmatter(fm, REF);

/** Notas em memória: caminho → frontmatter. */
class MemoryNotes implements ProjectNotes {
  notes = new Map<string, Frontmatter>();
  fail = false;
  saves = 0;
  has(path: string): boolean {
    return this.notes.has(path);
  }
  async save(item: Item, base: Item | null): Promise<string> {
    if (this.fail) throw new Error("falhou");
    if (base && !this.notes.has(item.note ?? "")) throw new Error("a nota do projeto não foi encontrada.");
    this.saves++;
    const path = `Projetos/${item.title}.md`;
    const fm = (item.note && this.notes.get(item.note)) || {};
    if (item.note) this.notes.delete(item.note);
    writeProjectFields(fm, item, base);
    this.notes.set(path, fm);
    return path;
  }
  async release(item: Item, newId: string | null): Promise<void> {
    const fm = this.notes.get(item.note ?? "");
    if (!fm) return;
    if (newId) fm.item_id = newId;
    else delete fm.item_id;
  }
}

async function setup(text = "") {
  const storage = new MemoryStorage();
  await storage.write(PATH, text);
  const notes = new MemoryNotes();
  const errors: unknown[] = [];
  const store = new Store(storage, { path: PATH, now: () => new Date(2026, 11, 18, 15, 30), projects: notes, onProjectError: (e) => errors.push(e) });
  await store.load();
  return { storage, notes, store, errors };
}

describe("frontmatter", () => {
  it("só nota com item_id de projeto é projeto", () => {
    expect(read({ tipo: "projeto", status: "doing" })).toBeNull();
    expect(read({ item_id: "tsk-x" })).toBeNull();
    expect(read({ item_id: "prj-x", status: "paused", category: "iniciativa" })).toMatchObject({ title: "Meu projeto", status: "paused", category: "iniciativa" });
  });
  it("valor inválido vira aviso, não erro, e sobrevive à edição de outro campo", () => {
    const fm: Frontmatter = { item_id: "prj-x", status: "Em andamento", start: "ontem" };
    const p = read(fm)!;
    expect([p.status, p.start, p.problems?.length]).toEqual(["todo", null, 2]);
    writeProjectFields(fm, { ...p, end: "2027-01-01" }, p);
    expect(fm).toEqual({ item_id: "prj-x", status: "Em andamento", start: "ontem", end: "2027-01-01" });
  });
  it("adotar completa só o que falta", () => {
    const fm: Frontmatter = { status: "doing", cliente: "ACME", end: "2026-01-01" };
    adoptFrontmatter(fm, "prj-y", "2026-12-18");
    expect(fm).toEqual({ status: "doing", cliente: "ACME", end: "2026-01-01", item_id: "prj-y" });
  });
});

describe("posição ao criar", () => {
  it("no início só grava o item novo; no fim fica por último mesmo com data", async () => {
    const { store, storage } = await setup();
    const p = store.create({ type: "project", title: "P" });
    const add = (title: string, place?: "first" | "last", type: "task" | "meeting" = "task") => store.create({ type, title, parent_id: p.id, place });
    add("a");
    add("b");
    await store.flush();
    const before = fileLines(storage).filter(Boolean);
    add("c", "first");
    add("d", "first");
    await store.flush();
    expect(fileLines(storage).filter(Boolean).slice(0, before.length)).toEqual(before);
    add("e", "last", "meeting");
    expect(store.children(p.id).map((i) => i.title)).toEqual(["d", "c", "a", "b", "e"]);
  });
});

describe("store com projetos em notas", () => {
  it("projeto nasce no JSONL e passa para a nota com o mesmo id; a tarefa fica no JSONL", async () => {
    const { store, storage, notes } = await setup();
    const p = store.create({ type: "project", title: "Novo" });
    store.create({ type: "task", title: "Tarefa", parent_id: p.id });
    await store.flush();
    expect(notes.notes.size).toBe(0); // projeto sem nota vive no JSONL
    expect(fileLines(storage).filter(Boolean).length).toBe(2);
    await store.moveProjectToNote(p.id);
    expect(notes.notes.get("Projetos/Novo.md")).toMatchObject({ item_id: p.id, status: "todo" });
    expect(fileLines(storage).filter(Boolean).map((l) => JSON.parse(l).type)).toEqual(["task"]);
    expect(store.get(p.id)?.note).toBe("Projetos/Novo.md");
    const w = storage.writes;
    store.update(p.id, { status: "doing" });
    store.update(p.id, { title: "Outro nome" });
    await store.flush();
    expect(notes.notes.get("Projetos/Outro nome.md")?.status).toBe("doing");
    expect(storage.writes).toBe(w);
    expect(() => store.update(p.id, { title: "a/b" })).toThrow(/nome da nota/);
  });

  it("falha ao editar desfaz; falha ao criar a nota deixa o projeto no JSONL", async () => {
    const { store, storage, notes, errors } = await setup();
    const p = store.create({ type: "project", title: "P" });
    await store.moveProjectToNote(p.id);
    notes.fail = true;
    store.update(p.id, { status: "done" });
    await store.flush();
    expect(store.get(p.id)?.status).toBe("todo");
    const q = store.create({ type: "project", title: "Q" });
    await expect(store.moveProjectToNote(q.id)).rejects.toThrow();
    await store.flush();
    expect(errors.length).toBe(1);
    expect(JSON.parse(fileLines(storage)[0]).id).toBe(q.id);
    expect(store.get(q.id)?.title).toBe("Q");
  });

  it("excluir marca os filhos e solta a nota", async () => {
    const { store, storage, notes } = await setup();
    const p = store.create({ type: "project", title: "P" });
    const t = store.create({ type: "task", title: "T", parent_id: p.id });
    await store.moveProjectToNote(p.id);
    const removed = store.remove(p.id);
    await store.flush();
    expect(notes.notes.get("Projetos/P.md")).toEqual({ status: "todo" });
    expect(JSON.parse(fileLines(storage)[0])).toMatchObject({ id: t.id, deleted: true });
    expect(store.index.size).toBe(0);
    store.restore(removed);
    await store.flush();
    expect(notes.notes.get("Projetos/P.md")?.item_id).toBe(p.id);
    expect(store.children(p.id).map((i) => i.title)).toEqual(["T"]);
  });

  it("tarefa vira projeto e volta, levando filhos e dependências", async () => {
    const { store, storage, notes } = await setup();
    const a = store.create({ type: "task", title: "A" });
    const kid = store.create({ type: "task", title: "Filho", parent_id: a.id });
    const dep = store.create({ type: "task", title: "Dep" });
    store.addDependency(dep.id, a.id);
    const p = store.changeType(a.id, "project");
    await store.moveProjectToNote(p.id);
    expect(p.id).toMatch(/^prj-/);
    expect(notes.notes.get("Projetos/A.md")?.item_id).toBe(p.id);
    expect(store.get(kid.id)?.parent_id).toBe(p.id);
    expect(store.get(dep.id)?.depends_on).toEqual([p.id]);
    const back = store.changeType(p.id, "task");
    await store.flush();
    expect(back.id).toMatch(/^tsk-/);
    expect(notes.notes.get("Projetos/A.md")?.item_id).toBe(back.id);
    expect(store.get(kid.id)?.parent_id).toBe(back.id);
    expect(store.index.size).toBe(3);
    expect(fileLines(storage).filter(Boolean).length).toBe(4);
  });

  it("os horários da tarefa ficam na nota do projeto e voltam com ela", async () => {
    const { store, storage, notes } = await setup();
    const slots = [{ start: "2026-12-18T09:00", end: "2026-12-18T11:00" }, { start: "2026-12-19T14:00", end: "2026-12-19T15:30" }];
    const p = store.changeType(store.create({ type: "task", title: "A", slots }).id, "project");
    await store.moveProjectToNote(p.id);
    await store.flush();
    expect(notes.notes.get("Projetos/A.md")?.slots).toEqual(["2026-12-18T09:00/2026-12-18T11:00", "2026-12-19T14:00/2026-12-19T15:30"]);
    const again = new Store(storage, { path: PATH, projects: notes });
    await again.load();
    for (const [path, fm] of notes.notes) again.syncProjectNote(path, projectFromFrontmatter(fm, { ...REF, path }));
    expect(again.get(p.id)?.slots).toEqual(slots);
    again.update(p.id, { status: "doing" });
    expect(again.changeType(p.id, "task").slots).toEqual(slots);
  });
  it("horário escrito errado na nota não derruba a leitura nem é apagado", () => {
    const fm: Frontmatter = { item_id: "prj-x", slots: ["amanhã", "2026-12-18T09:00/2026-12-18T11:00"] };
    const p = read(fm)!;
    expect(p.slots).toEqual([{ start: "2026-12-18T09:00", end: "2026-12-18T11:00" }]);
    writeProjectFields(fm, { ...p, status: "doing" }, p);
    expect(fm.slots).toEqual(["amanhã", "2026-12-18T09:00/2026-12-18T11:00"]);
  });

  it("leitura do vault: adotar, editar por fora, duplicar, renomear, apagar", async () => {
    const { store } = await setup();
    let events = 0;
    store.on("change", () => events++);
    const p = read({ item_id: "prj-x", status: "doing" })!;
    store.syncProjectNote(REF.path, p);
    store.syncProjectNote(REF.path, { ...p, updated: "2026-12-19T00:00:00" });
    expect(events).toBe(1);
    expect(store.syncProjectNote("Cópia.md", { ...p, note: "Cópia.md", title: "Cópia" })).toBe("duplicate");
    expect(store.get("prj-x")?.title).toBe("Meu projeto");
    store.renameProjectNote(REF.path, "X/Novo nome.md", "Novo nome");
    expect(store.get("prj-x")).toMatchObject({ title: "Novo nome", note: "X/Novo nome.md" });
  });

  it("nota apagada: vira projeto sem nota, com os itens; se voltar, reassume com as edições", async () => {
    const { store, storage, notes } = await setup();
    const p = read({ item_id: "prj-x", status: "doing", category: "iniciativa", color: "#a1b2c3" })!;
    notes.notes.set(REF.path, { item_id: "prj-x", status: "doing" });
    store.syncProjectNote(REF.path, p);
    store.create({ type: "task", title: "T", parent_id: "prj-x" });
    store.projectNoteDeleted(REF.path);
    await store.flush();
    expect(store.get("prj-x")).toMatchObject({ title: "Meu projeto", status: "doing", category: "iniciativa", color: "#a1b2c3", note: null });
    expect(store.children("prj-x").length).toBe(1);
    expect(fileLines(storage).filter(Boolean).length).toBe(2);
    store.update("prj-x", { status: "paused" });
    store.syncProjectNote(REF.path, p);
    await store.flush();
    expect(store.isNoteProject("prj-x")).toBe(true);
    expect(notes.notes.get(REF.path)?.status).toBe("paused");
    expect(fileLines(storage).filter(Boolean).length).toBe(1);
  });

  it("itens de projeto parado acompanham o status dele, sem mudar o próprio", async () => {
    const { store } = await setup();
    const p = store.create({ type: "project", title: "P" });
    const t = store.create({ type: "task", title: "T", parent_id: p.id });
    store.create({ type: "task", title: "solta" });
    const open = ["todo", "doing", "blocked"];
    const all = [...open, "paused", "done", "cancelled"];
    const titles = (status: string[] | null, extra: object = {}) =>
      query(store.index, { root: null, includeSelf: false, types: null, status: status as Item["status"][] | null, depth: 0, sort: "title", ...extra }).map((r) => r.item.title);
    for (const status of ["paused", "cancelled"] as const) {
      store.update(p.id, { status });
      expect(titles(open)).toEqual(["solta"]);
      expect(titles([status])).toEqual(["P", "T"]); // o filtro do status traz o projeto com o conteúdo
      expect(titles(all)).toEqual(["P", "solta", "T"]);
      expect(titles(all, { hideStopped: true })).toEqual(["P", "solta"]);
      expect(titles(open, { root: p.id, hideStopped: true })).toEqual(["T"]); // dentro do próprio projeto nada some
    }
    expect(titles(null)).toEqual(["solta"]); // padrão sem cancelados
    expect(store.get(t.id)?.status).toBe("todo");
    store.update(p.id, { status: "done" });
    expect(titles(open, { hideStopped: true })).toEqual(["solta", "T"]);
    expect(titles(null, { unassigned: true })).toEqual(["solta"]);
  });

  it("projeto convertido com id antigo ganha prefixo prj- ao ir para a nota", async () => {
    const { store, notes } = await setup('{"id":"tsk-velho","type":"project","parent_id":null,"title":"Velho","status":"todo"}\n{"id":"tsk-f","type":"task","parent_id":"tsk-velho","title":"F","status":"todo"}\n');
    await store.moveProjectToNote("tsk-velho");
    const id = String(notes.notes.get("Projetos/Velho.md")?.item_id);
    expect(id).toMatch(/^prj-/);
    expect(store.get("tsk-f")?.parent_id).toBe(id);
    expect(store.index.size).toBe(2);
  });

  it("vincular nota existente: mantém o nome e as propriedades dela; desvincular devolve ao JSONL", async () => {
    const { store, storage, notes } = await setup();
    const p = store.create({ type: "project", title: "Virtual" });
    store.create({ type: "task", title: "T", parent_id: p.id });
    notes.notes.set("Notas/Minha nota.md", { tags: ["antiga"], description: "já existia", cliente: "ACME" });
    await store.moveProjectToNote(p.id, "Notas/Minha nota.md");
    const fm = notes.notes.get("Projetos/Minha nota.md")!; // a memória sempre grava em Projetos/
    expect(fm).toMatchObject({ item_id: p.id, status: "todo", tags: ["antiga"], description: "já existia", cliente: "ACME" });
    expect(store.get(p.id)?.title).toBe("Minha nota");
    store.unlinkProjectNote(p.id);
    await store.flush();
    expect("item_id" in fm).toBe(false);
    expect(store.get(p.id)).toMatchObject({ note: null, title: "Minha nota" });
    expect(store.children(p.id).length).toBe(1);
    expect(fileLines(storage).filter(Boolean).length).toBe(2);
  });

  it("hub: filtros por visualização, com padrão onde o gravado não vale", () => {
    const st = hubState({ table: { status: "done", type: "pizza", project: "none" } });
    expect(st.table).toEqual({ type: "all", status: "done", project: "none" });
    expect(st.gantt.type).toBe("plan");
    const { tabs } = parseBlock(hubConfig(st));
    expect(tabs.map((t) => t.name)).toEqual(["Início", "Tabela", "Quadro", "Agenda", "Cronograma"]);
    expect(tabs[1].config).toMatchObject({ unassigned: true, status: ["done"], new_type: "task" });
    const typeFor = (table: object) => parseBlock(hubConfig(hubState({ table }))).tabs[1].config.new_type;
    expect([typeFor({}), typeFor({ type: "project" }), typeFor({ type: "meeting" }), typeFor({ type: "project", project: "prj-x" })]).toEqual(["task", "project", "meeting", "task"]);
    expect(tabs[3].config).toMatchObject({ unassigned: false, types: ["task", "meeting"] });
    for (const type of Object.keys(HUB_TYPE)) for (const project of [null, "none", "prj-x"])
      expect(() => parseBlock(hubConfig(hubState({ table: { type, project } })))).not.toThrow();
  });

  it("projeto antigo do JSONL segue valendo até ser passado para a nota, com o mesmo id", async () => {
    const { store, storage, notes } = await setup(SAMPLE);
    const id = "prj-pesquisa-de-usabilidade-app";
    store.syncProjectNote("Projetos/x.md", projectFromFrontmatter({ item_id: id }, { ...REF, path: "Projetos/x.md" }));
    expect(store.get(id)?.title).toBe("Pesquisa de usabilidade — App de pagamentos");
    await store.moveProjectToNote(id);
    expect(store.isNoteProject(id)).toBe(true);
    expect(store.index.subtree(id).length).toBe(61);
    expect([...notes.notes.values()].some((f) => f.item_id === id)).toBe(true);
    expect(fileLines(storage).some((l) => l && JSON.parse(l).id === id)).toBe(false);
  });

  it("filtro por categoria traz o projeto e o que está dentro", async () => {
    const { store } = await setup();
    store.syncProjectNote(REF.path, read({ item_id: "prj-x", category: "Iniciativa" }));
    store.create({ type: "task", title: "dentro", parent_id: "prj-x" });
    store.create({ type: "task", title: "solta" });
    const rows = query(store.index, { root: null, includeSelf: false, types: null, status: null, category: ["iniciativa"], depth: 0, sort: "tree" });
    expect(rows.map((r) => r.item.title)).toEqual(["Meu projeto", "dentro"]);
  });
});

describe("projetos com e sem nota, sequências aleatórias", () => {
  /** Reabrir o vault: arquivo mais notas, como main.ts faz. */
  async function reopen(storage: MemoryStorage, notes: MemoryNotes): Promise<Store> {
    const store = new Store(storage, { path: PATH, projects: notes });
    await store.load();
    for (const [path, fm] of notes.notes) store.syncProjectNote(path, projectFromFrontmatter(fm, { ...REF, path }));
    return store;
  }
  const state = (s: Store) =>
    s.index.all().map((i) => ({ id: i.id, title: i.title, status: i.status, parent: i.parent_id, note: i.note })).sort((a, b) => (a.id < b.id ? -1 : 1));

  it("nenhum projeto se perde ou duplica, e reabrir dá o mesmo estado", { timeout: 60000 }, async () => {
    for (let seed = 1; seed <= Number(process.env.SEEDS ?? 300); seed++) {
      let x = seed * 7919;
      const rnd = (n: number) => (x = (x * 16807) % 2147483647) % n;
      const { store, storage, notes } = await setup();
      const alive = new Set<string>();
      const log: string[] = [];
      let n = 0;
      for (let step = 0; step < 25; step++) {
        const projects = store.index.all().filter((i) => i.type === "project");
        const p = projects[rnd(Math.max(1, projects.length))];
        const op = rnd(13);
        log.push(`${op}:${p?.title ?? "-"}`);
        if (op <= 1 || !p) {
          const q = store.create({ type: "project", title: `P${n++}` });
          alive.add(q.id);
          alive.add(store.create({ type: "task", title: `T${n++}`, parent_id: q.id }).id);
        } else if (op === 2) void store.moveProjectToNote(p.id).catch(() => {});
        else if (op === 3) store.update(p.id, { status: (["todo", "doing", "done"] as const)[rnd(3)] });
        else if (op === 4) store.update(p.id, { title: `R${n++}` });
        else if (op === 5) store.unlinkProjectNote(p.id);
        else if (op === 6) {
          const removed = store.remove(p.id);
          if (rnd(2)) {
            if (rnd(2)) await store.flush();
            store.restore(removed);
          } else for (const i of removed) alive.delete(i.id);
        } else if (op === 7 && p.note) {
          if (notes.notes.delete(p.note)) store.projectNoteDeleted(p.note);
        } else if (op === 8) {
          // o cache de metadados devolve o que foi gravado
          for (const [path, fm] of notes.notes) store.syncProjectNote(path, projectFromFrontmatter(fm, { ...REF, path }));
        } else if (op === 9) {
          const line = JSON.stringify({ id: `tsk-fora-${n}`, type: "task", title: `F${n++}`, status: "todo", parent_id: p.id, updated: "2026-12-18T15:00:00" });
          alive.add(JSON.parse(line).id);
          await storage.process(PATH, (text) => `${text}${line}\n`);
        } else if (op === 10) await store.flush();
        else if (op >= 11) {
          // os que vieram de fora e ainda não foram lidos continuam no arquivo
          const unread = [...alive].filter((id) => !store.get(id));
          try {
            if (op === 11) store.undo();
            else store.redo();
          } catch {
            // recusado: nada mudou
          }
          alive.clear();
          for (const id of [...unread, ...store.index.all().map((i) => i.id)]) alive.add(id);
        }
      }
      for (let i = 0; i < 5; i++) await store.flush();
      await store.checkExternal();
      const where = `semente ${seed}: ${log.join(" ")}`;
      expect(new Set(store.index.all().map((i) => i.id)), where).toEqual(alive);
      expect(state(await reopen(storage, notes)), where).toEqual(state(store));
    }
  });
});
