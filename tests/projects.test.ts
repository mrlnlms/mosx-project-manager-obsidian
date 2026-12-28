import { describe, expect, it } from "vitest";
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
  async save(item: Item, base: Item | null): Promise<string> {
    if (this.fail) throw new Error("falhou");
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
    expect(fm).toEqual({ status: "doing", cliente: "ACME", end: "2026-01-01", item_id: "prj-y", category: "projeto" });
  });
});

describe("store com projetos em notas", () => {
  it("projeto novo vai para a nota; tarefa dentro dele vai para o JSONL", async () => {
    const { store, storage, notes } = await setup();
    const p = store.create({ type: "project", title: "Novo" });
    store.create({ type: "task", title: "Tarefa", parent_id: p.id });
    await store.flush();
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

  it("falha ao editar desfaz; falha ao criar guarda no JSONL", async () => {
    const { store, storage, notes, errors } = await setup();
    const p = store.create({ type: "project", title: "P" });
    await store.flush();
    notes.fail = true;
    store.update(p.id, { status: "done" });
    await store.flush();
    expect(store.get(p.id)?.status).toBe("todo");
    const q = store.create({ type: "project", title: "Q" });
    await store.flush();
    await store.flush();
    expect(errors.length).toBe(2);
    expect(JSON.parse(fileLines(storage)[0]).id).toBe(q.id);
    expect(store.get(q.id)?.title).toBe("Q");
  });

  it("excluir marca os filhos e solta a nota", async () => {
    const { store, storage, notes } = await setup();
    const p = store.create({ type: "project", title: "P" });
    const t = store.create({ type: "task", title: "T", parent_id: p.id });
    await store.flush();
    store.remove(p.id);
    await store.flush();
    expect(notes.notes.get("Projetos/P.md")).toEqual({ status: "todo", category: "projeto" });
    expect(JSON.parse(fileLines(storage)[0])).toMatchObject({ id: t.id, deleted: true });
    expect(store.index.size).toBe(0);
  });

  it("tarefa vira projeto e volta, levando filhos e dependências", async () => {
    const { store, storage, notes } = await setup();
    const a = store.create({ type: "task", title: "A" });
    const kid = store.create({ type: "task", title: "Filho", parent_id: a.id });
    const dep = store.create({ type: "task", title: "Dep" });
    store.addDependency(dep.id, a.id);
    const p = store.changeType(a.id, "project");
    await store.flush();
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
    store.syncProjectNote("X/Novo nome.md", null);
    expect(store.get("prj-x")).toBeUndefined();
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
    const rows = query(store.index, { root: null, includeSelf: false, types: null, status: null, tags: [], category: ["iniciativa"], depth: 0, sort: "tree" });
    expect(rows.map((r) => r.item.title)).toEqual(["Meu projeto", "dentro"]);
  });
});
