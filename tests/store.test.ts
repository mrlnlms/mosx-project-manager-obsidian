import { describe, expect, it } from "vitest";
import { slugify } from "../src/store/ids";
import { fileLines, makeStore, PATH, SAMPLE } from "./helpers";

const sampleLines = SAMPLE.trimEnd().split("\n");

describe("diff mínimo", () => {
  it("editar muda só a linha do item, no lugar, e atualiza updated", async () => {
    const { store, storage } = await makeStore();
    const before = fileLines(storage);
    store.update("tsk-cortar-clipes-de-dificuldade", { title: "Cortar clipes", status: "doing" });
    await store.flush();
    const after = fileLines(storage);
    expect(after.length).toBe(before.length);
    const changed = after.map((l, i) => (l !== before[i] ? i : -1)).filter((i) => i >= 0);
    expect(changed.length).toBe(1);
    const obj = JSON.parse(after[changed[0]]);
    expect(obj.id).toBe("tsk-cortar-clipes-de-dificuldade");
    expect(obj.title).toBe("Cortar clipes");
    expect(obj.updated).toBe("2026-12-18T15:30:00");
    expect(Object.keys(obj)).toEqual(Object.keys(JSON.parse(before[changed[0]])));
  });

  it("criar acrescenta ao fim, sem tocar nas outras linhas", async () => {
    const { store, storage } = await makeStore();
    const it = store.create({ type: "task", title: "Nova tarefa de teste", parent_id: "prj-pesquisa-de-usabilidade-app" });
    await store.flush();
    const after = fileLines(storage);
    expect(after.slice(0, sampleLines.length)).toEqual(sampleLines);
    expect(JSON.parse(after[sampleLines.length]).id).toBe(it.id);
    expect(after[after.length - 1]).toBe(""); // termina com \n
    expect(it.id).toMatch(/^tsk-nova-tarefa-de-teste-[a-z0-9]{4}$/);
    expect(it.start).toBeNull();
    expect(store.index.subtree("prj-pesquisa-de-usabilidade-app").length).toBe(62);
  });

  it("excluir marca a subárvore numa só escrita, só nessas linhas", async () => {
    const { store, storage } = await makeStore();
    const writesBefore = storage.writes;
    const removed = store.remove("mtg-sessao-p03");
    await store.flush();
    expect(storage.writes - writesBefore).toBe(1);
    const ids = new Set(removed.map((r) => r.id));
    expect(ids.has("tsk-cortar-clipes-de-dificuldade")).toBe(true);
    const after = fileLines(storage);
    after.forEach((l, i) => {
      if (!l) return;
      const o = JSON.parse(l);
      if (ids.has(o.id)) expect(o.deleted).toBe(true);
      else expect(l).toBe(sampleLines[i]);
    });
    expect(store.get("mtg-sessao-p03")).toBeUndefined();
    expect(store.index.subtree("act-campo-sessoes").length).toBe(26 - ids.size);
  });

  it("edições em sequência viram uma escrita (debounce)", async () => {
    const { store, storage } = await makeStore();
    const w = storage.writes;
    store.update("act-planejamento", { title: "A" });
    store.update("act-planejamento", { title: "B" });
    store.update("act-planejamento", { status: "doing" });
    await store.flush();
    expect(storage.writes - w).toBe(1);
  });
});

describe("robustez do carregamento", () => {
  it("linhas embaralhadas (filho antes do pai) dão o mesmo resultado", async () => {
    const shuffled = [...sampleLines].reverse().join("\n") + "\n";
    const { store } = await makeStore(shuffled);
    expect(store.index.size).toBe(120);
    expect(store.index.subtree("prj-pesquisa-de-usabilidade-app").length).toBe(61);
    expect(store.index.subtree("act-campo-sessoes").length).toBe(26);
    expect(store.index.pathOf("tsk-cortar-clipes-de-dificuldade").ancestors.length).toBe(5);
  });

  it("id repetido: vale a linha de maior updated, em qualquer posição", async () => {
    const orig = JSON.parse(sampleLines[1]);
    const newer = JSON.stringify({ ...orig, title: "Planejamento (v2)", updated: "2030-01-01T00:00:00" });
    const older = JSON.stringify({ ...orig, title: "Planejamento (velho)", updated: "2000-01-01T00:00:00" });
    for (const text of [[newer, ...sampleLines], [...sampleLines, newer], [...sampleLines, older]]) {
      const { store } = await makeStore(text.join("\n") + "\n");
      const expected = text.includes(older) ? orig.title : "Planejamento (v2)";
      expect(store.get(orig.id)?.title).toBe(expected);
      expect(store.index.size).toBe(120);
    }
  });

  it("campo desconhecido sobrevive à reescrita, depois das chaves conhecidas", async () => {
    const orig = JSON.parse(sampleLines[2]);
    const withExtra = JSON.stringify({ x_custom: 1, ...orig, zz: { a: [1] } });
    const { store, storage } = await makeStore([withExtra, ...sampleLines.slice(0, 2), ...sampleLines.slice(3)].join("\n"));
    store.update(orig.id, { status: "doing" });
    await store.flush();
    const line = fileLines(storage)[0];
    const keys = Object.keys(JSON.parse(line));
    expect(keys.slice(-2)).toEqual(["x_custom", "zz"]);
    expect(keys.slice(0, -2)).toEqual(Object.keys(orig));
    expect(JSON.parse(line).zz).toEqual({ a: [1] });
  });

  it("linha inválida e linha em branco não derrubam o carregamento; inválida é preservada", async () => {
    const warns: string[] = [];
    const text = [sampleLines[0], "{quebrado", "", '{"id":"x","type":"bogus","title":"t","status":"todo"}', ...sampleLines.slice(1)].join("\n");
    const { store, storage } = await makeStore(text, (m) => warns.push(m));
    expect(store.index.size).toBe(120);
    expect(warns.length).toBe(2);
    store.update("act-planejamento", { title: "X" });
    await store.flush();
    const out = fileLines(storage);
    expect(out[1]).toBe("{quebrado");
    expect(out.indexOf("")).toBe(out.length - 1);
  });

  it("arquivo inexistente: base vazia, e o arquivo só nasce na primeira gravação", async () => {
    const { MemoryStorage } = await import("../src/store/storage");
    const { Store } = await import("../src/store/store");
    const storage = new MemoryStorage();
    const store = new Store(storage, { path: PATH });
    await store.load();
    expect(store.index.size).toBe(0);
    expect(storage.files.has(PATH)).toBe(false);
    store.create({ type: "task", title: "Primeira" });
    await store.flush();
    expect(fileLines(storage).filter(Boolean).length).toBe(1);
  });
});

describe("mudança externa", () => {
  it("recarregar após alteração externa reflete a mudança; escrita nossa não dispara", async () => {
    const { store, storage } = await makeStore();
    let events = 0;
    store.on("change", () => events++);
    store.update("act-planejamento", { title: "Nosso" });
    await store.flush();
    events = 0;
    expect(await store.checkExternal()).toBe(false);
    const edited = fileLines(storage).map((l) => l.replace('"title":"Recrutamento"', '"title":"Recrutamento (externo)"'));
    await storage.write(PATH, edited.join("\n"));
    expect(await store.checkExternal()).toBe(true);
    expect(store.get("act-recrutamento")?.title).toBe("Recrutamento (externo)");
    expect(store.get("act-planejamento")?.title).toBe("Nosso");
    expect(events).toBe(1);
  });

  it("não recarrega com escrita pendente", async () => {
    const { store, storage } = await makeStore();
    store.update("act-planejamento", { title: "Pendente" });
    await storage.write(PATH, SAMPLE);
    expect(await store.checkExternal()).toBe(false);
    expect(store.get("act-planejamento")?.title).toBe("Pendente");
  });
});

describe("validação nas mutações", () => {
  it("recusa início depois do fim, data mal formada, título vazio e pai inválido", async () => {
    const { store } = await makeStore();
    expect(() => store.update("act-planejamento", { start: "2027-01-01", end: "2026-01-01" })).toThrow();
    expect(() => store.update("act-planejamento", { start: "18/12/2026" })).toThrow();
    expect(() => store.update("act-planejamento", { title: "  " })).toThrow();
    expect(() => store.create({ type: "activity", title: "x", parent_id: null })).toThrow();
    expect(() => store.move("act-campo-sessoes", "mtg-sessao-p03")).toThrow();
  });

  it("ano digitado pela metade é recusado", async () => {
    const { store } = await makeStore();
    const t = store.create({ type: "task", title: "Com data", end: "2026-12-20" });
    expect(() => store.update(t.id, { end: "0202-12-20" })).toThrow("Confira o ano");
    expect(store.get(t.id)?.end).toBe("2026-12-20");
  });
  it("reunião nova sem data recebe hoje 09:00–10:00", async () => {
    const { store } = await makeStore();
    const m = store.create({ type: "meeting", title: "Reunião rápida" });
    expect([m.start, m.end]).toEqual(["2026-12-18T09:00", "2026-12-18T10:00"]);
  });

  it("move troca o pai e reflete na árvore", async () => {
    const { store } = await makeStore();
    store.move("tsk-cortar-clipes-de-dificuldade", null);
    expect(store.index.pathOf("tsk-cortar-clipes-de-dificuldade").text).toBe("Cortar clipes de dificuldade");
    expect(store.index.subtree("act-campo-sessoes").length).toBe(25);
  });
});

describe("slugify", () => {
  it("bate com os ids da amostra", () => {
    expect(slugify("Pesquisa de usabilidade — App de pagamentos")).toBe("pesquisa-de-usabilidade-app");
    expect(slugify("Enviar termo de consentimento")).toBe("enviar-termo-de-consentiment");
  });
});
