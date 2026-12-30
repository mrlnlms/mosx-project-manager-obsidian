// Nada do que está no disco pode se perder ao gravar.
import { describe, expect, it } from "vitest";
import { ItemIndex } from "../src/model/tree";
import type { Item } from "../src/model/types";
import { MemoryStorage } from "../src/store/storage";
import { Store } from "../src/store/store";
import { fileLines, makeStore, PATH, SAMPLE } from "./helpers";

const A = "act-planejamento";
const onDisk = (s: MemoryStorage) => new Map(fileLines(s).filter(Boolean).map((l) => JSON.parse(l) as Item).map((i) => [i.id, i]));
/** Outro aparelho altera um item (e, por padrão, acrescenta outro). */
async function outside(storage: MemoryStorage, id: string, patch: Partial<Item>, extra = true) {
  const lines = fileLines(storage).filter(Boolean).map((l) => {
    const o = JSON.parse(l);
    return o.id === id ? JSON.stringify({ ...o, ...patch }) : l;
  });
  if (extra) lines.push(JSON.stringify({ ...JSON.parse(lines[0]), id: "tsk-de-fora", type: "task", title: "De fora", note: null }));
  await storage.write(PATH, lines.join("\n") + "\n");
}

describe("arquivo mudou por fora antes da nossa escrita", () => {
  it("junta: fica o item novo de lá e a edição daqui, também em memória", async () => {
    const { store, storage } = await makeStore();
    await outside(storage, A, {});
    store.update(A, { status: "blocked" });
    await store.flush();
    expect(onDisk(storage).get("tsk-de-fora")?.title).toBe("De fora");
    expect(onDisk(storage).get(A)?.status).toBe("blocked");
    expect(store.get("tsk-de-fora")?.title).toBe("De fora");
    expect(await store.checkExternal()).toBe(false);
  });

  it("mesmo item, campos diferentes: ficam os dois; mesmo campo: vale o mais recente", async () => {
    const { store, storage } = await makeStore();
    await outside(storage, A, { title: "Título de lá", status: "todo", updated: "2026-12-18T15:00:00" });
    store.update(A, { status: "blocked" });
    await store.flush();
    expect(onDisk(storage).get(A)).toMatchObject({ title: "Título de lá", status: "blocked" });
    await outside(storage, A, { status: "paused", updated: "2027-01-01T00:00:00" }, false);
    store.update(A, { status: "done" });
    await store.flush();
    expect(onDisk(storage).get(A)?.status).toBe("paused");
  });

  it("datas que não combinam entre si: vale o lado mais recente inteiro", async () => {
    const { store, storage } = await makeStore();
    await outside(storage, A, { end: "2026-09-20", updated: "2026-12-18T15:00:00" });
    store.update(A, { start: "2026-09-30" });
    await store.flush();
    expect(onDisk(storage).get(A)).toMatchObject({ start: "2026-09-30", end: "2026-10-02" });
  });

  it("linha removida por fora continua removida; editada aqui, volta", async () => {
    const { store, storage } = await makeStore();
    const gone = [A, "tsk-pedir-3-depoimentos"];
    await storage.write(PATH, SAMPLE.split("\n").filter((l) => !gone.some((g) => l.includes(`"id":"${g}"`))).join("\n"));
    store.update(A, { status: "blocked" });
    await store.flush();
    expect(onDisk(storage).has(A)).toBe(true);
    expect(onDisk(storage).has("tsk-pedir-3-depoimentos")).toBe(false);
  });

  it("arquivo vazio ou apagado não leva os dados junto", async () => {
    for (const wipe of [(s: MemoryStorage) => s.write(PATH, ""), async (s: MemoryStorage) => void s.files.delete(PATH)]) {
      const { store, storage } = await makeStore();
      await wipe(storage);
      store.update(A, { status: "blocked" });
      await store.flush();
      expect(onDisk(storage).size).toBe(120);
    }
  });
});

describe("falha de disco", () => {
  it("carga que falhou não apaga a base: o item criado se junta ao que está no arquivo", async () => {
    const storage = new MemoryStorage();
    await storage.write(PATH, SAMPLE);
    const read = storage.read.bind(storage);
    storage.read = () => Promise.reject(new Error("EBUSY"));
    const store = new Store(storage, { path: PATH });
    await expect(store.load()).rejects.toThrow("EBUSY");
    storage.read = read;
    store.create({ type: "task", title: "Nova" });
    await store.flush();
    expect(onDisk(storage).size).toBe(121);
    expect(store.index.size).toBe(121);
  });

  it("escrita que falhou avisa uma vez, é tentada de novo e não se perde ao recarregar", async () => {
    const storage = new MemoryStorage();
    await storage.write(PATH, SAMPLE);
    let warns = 0;
    const store = new Store(storage, { path: PATH, onWriteError: () => warns++ });
    await store.load();
    const process = storage.process.bind(storage);
    storage.process = () => Promise.reject(new Error("cheio"));
    store.update(A, { status: "blocked" });
    await store.flush();
    await store.checkExternal();
    expect(warns).toBe(1);
    await expect(store.reload()).rejects.toThrow(/não foram gravadas/);
    storage.process = process;
    await store.checkExternal();
    expect(onDisk(storage).get(A)?.status).toBe("blocked");
  });

  it("edição feita durante uma recarga não se perde", async () => {
    const { store, storage } = await makeStore();
    await outside(storage, A, { title: "De lá" });
    const read = storage.read.bind(storage);
    storage.read = async (p) => {
      const text = await read(p);
      store.update(A, { status: "blocked" });
      return text;
    };
    await store.checkExternal();
    storage.read = read;
    await store.flush();
    expect(onDisk(storage).get(A)).toMatchObject({ title: "De lá", status: "blocked" });
    expect(onDisk(storage).has("tsk-de-fora")).toBe(true);
  });
});

describe("ciclo de pais nos dados", () => {
  const item = (id: string, parent_id: string | null): Item => ({
    ...(JSON.parse(SAMPLE.split("\n")[0]) as Item), id, parent_id, type: "task", title: id, note: null, depends_on: [], order: null, description: null, category: null, slots: [],
  });
  const items = [item("c", "b"), item("b", "a"), item("a", "c"), item("d", "b"), item("e", "e"), item("f", null)];

  it("nenhum item some, em qualquer ordem de linhas, e o aviso aparece", () => {
    for (const list of [items, [...items].reverse()]) {
      const index = new ItemIndex(list);
      expect(index.subtreeWithDepth(null).length).toBe(items.length);
      expect(index.roots().map((i) => i.id).sort()).toEqual(["a", "e", "f"]);
      expect(index.pathOf("d")).toMatchObject({ text: "a / b / d", cycle: true, orphan: false });
      expect(index.pathOf("f").cycle).toBe(false);
    }
  });

  it("mover o item marcado conserta; mover outro para baixo dele não fecha novo ciclo", () => {
    const index = new ItemIndex(items);
    expect(index.canMove("a", null).ok).toBe(true);
    expect(index.canMove("b", "c").ok).toBe(false);
    expect(new ItemIndex([...items.slice(0, 2), item("a", null)]).pathOf("c").cycle).toBe(false);
  });
});
