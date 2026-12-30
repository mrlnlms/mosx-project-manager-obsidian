import { describe, expect, it } from "vitest";
import { COLUMNS, type Column } from "../src/blocks/config";
import { arrangeRows, emptyLayout, filterOptions, nextSort, parseLayout, type ColumnFilter, type TableSort } from "../src/blocks/table-layout";
import { query } from "../src/model/query";
import { ItemIndex } from "../src/model/tree";
import type { Item } from "../src/model/types";
import { makeStore } from "./helpers";

const { store } = await makeStore();
const template = store.index.all()[0];
const item = (id: string, parent_id: string | null, patch: Partial<Item> = {}): Item => ({
  ...template, id, parent_id, type: "task", title: id, status: "todo", start: null, end: null, note: null, order: null,
  depends_on: [], category: null, slots: [], created: `2026-12-01T10:00:00`, ...patch,
});

const index = new ItemIndex([
  item("p1", null, { type: "project", title: "Zebra", category: "Casa" }),
  item("a1", "p1", { type: "activity", title: "Ação", end: "2026-12-10" }),
  item("t1", "a1", { title: "item 10", end: "2026-12-20", status: "blocked" }),
  item("t2", "a1", { title: "item 2", status: "done" }),
  item("a2", "p1", { type: "activity", title: "Beta", end: "2026-12-05" }),
  item("t3", "a2", { title: "Zinco", end: "2026-12-01", status: "blocked" }),
  item("p2", null, { type: "project", title: "Abelha", status: "doing" }),
  item("t4", "p2", { type: "meeting", title: "Reunião", start: "2026-12-10T09:00", end: "2026-12-10T10:00" }),
]);

const all = (types: Item["type"][] | null = null) =>
  query(index, { root: null, includeSelf: false, types, status: null, depth: 0, sort: "tree" });
function run(o: { sort?: TableSort; filters?: Partial<Record<Column, ColumnFilter>>; tree?: boolean; columns?: Column[]; keep?: Set<string>; types?: Item["type"][] }) {
  return arrangeRows(index, all(o.types), { sort: o.sort ?? null, filters: o.filters ?? {} }, { columns: o.columns ?? [...COLUMNS], tree: o.tree ?? true, keep: o.keep });
}
const show = (rows: ReturnType<typeof run>) => rows.map((r) => `${r.level}${r.context ? "~" : ":"}${r.item.id}`);

describe("tabela: ordenar pelo cabeçalho", () => {
  it("clique: crescente, decrescente, ordem do bloco", () => {
    const up = nextSort(null, "end");
    expect(up).toEqual({ column: "end", desc: false });
    expect(nextSort(up, "end")).toEqual({ column: "end", desc: true });
    expect(nextSort({ column: "end", desc: true }, "end")).toBeNull();
    expect(nextSort(up, "title")).toEqual({ column: "title", desc: false });
  });

  it("em árvore, ordena entre irmãos e mantém os filhos com o pai", () => {
    expect(show(run({ sort: { column: "title", desc: false } }))).toEqual(["1:p2", "2:t4", "1:p1", "2:a1", "3:t2", "3:t1", "2:a2", "3:t3"]);
  });

  it("sem valor fica por último nos dois sentidos", () => {
    const ends = (desc: boolean) => run({ sort: { column: "end", desc }, tree: false }).map((r) => r.item.end?.slice(8, 10) ?? "-");
    expect(ends(false)).toEqual(["01", "05", "10", "10", "20", "-", "-", "-"]);
    expect(ends(true)).toEqual(["20", "10", "10", "05", "01", "-", "-", "-"]);
  });

  it("com os pais escondidos pelo bloco, ordena juntos os que aparecem no mesmo nível", () => {
    const rows = run({ sort: { column: "end", desc: false }, types: ["task", "project"] });
    expect(show(rows)).toEqual(["1:p1", "2:t3", "2:t1", "2:t2", "1:p2"]);
  });

  it("nota: com nota primeiro, e o contrário ao inverter", () => {
    const noted = new ItemIndex([item("n1", null), item("n2", null, { note: "a.md" })]);
    const rows = query(noted, { root: null, includeSelf: false, types: null, status: null, depth: 0, sort: "tree" });
    const ids = (desc: boolean) => arrangeRows(noted, rows, { sort: { column: "note", desc }, filters: {} }, { columns: [...COLUMNS], tree: true }).map((r) => r.item.id);
    expect([ids(false), ids(true)]).toEqual([["n2", "n1"], ["n1", "n2"]]);
  });

  it("status segue a ordem do fluxo, e coluna fora da tabela não ordena", () => {
    expect(run({ sort: { column: "status", desc: true }, tree: false })[0].item.id).toBe("t2");
    expect(show(run({ sort: { column: "status", desc: true }, columns: ["title"] }))).toEqual(show(run({})));
  });
});

describe("tabela: filtrar pelo cabeçalho", () => {
  it("texto ignora acento e caixa; em árvore, traz os pais como contexto", () => {
    expect(show(run({ filters: { title: { kind: "text", text: "ACAO" } } }))).toEqual(["1~p1", "2:a1"]);
    expect(show(run({ filters: { title: { kind: "text", text: "item" } } }))).toEqual(["1~p1", "2~a1", "3:t1", "3:t2"]);
    expect(show(run({ filters: { title: { kind: "text", text: "item" } }, tree: false }))).toEqual(["3:t1", "3:t2"]);
  });

  it("filtros de colunas diferentes se somam; os valores de uma lista se alternam", () => {
    const status: ColumnFilter = { kind: "set", values: ["blocked"] };
    expect(show(run({ filters: { status }, tree: false }))).toEqual(["3:t1", "3:t3"]);
    expect(show(run({ filters: { status, title: { kind: "text", text: "zin" } }, tree: false }))).toEqual(["3:t3"]);
    expect(run({ filters: { status: { kind: "set", values: ["blocked", "done"] } }, tree: false })).toHaveLength(3);
  });

  it("período inclui as pontas, também com hora; sem data só se pedido", () => {
    const end = (from: string | null, to: string | null, empty: boolean) =>
      run({ filters: { end: { kind: "date", from, to, empty } }, tree: false }).map((r) => r.item.id);
    expect(end("2026-12-05", "2026-12-10", false)).toEqual(["a1", "a2", "t4"]);
    expect(end(null, "2026-12-01", true)).toEqual(["p1", "t2", "t3", "p2"]);
    expect(end(null, null, true)).toEqual(["p1", "t2", "p2"]);
  });

  it("recém-criado fica à vista; filtro de coluna fora da tabela não vale", () => {
    const filters = { status: { kind: "set", values: ["doing"] } } satisfies Partial<Record<Column, ColumnFilter>>;
    expect(show(run({ filters }))).toEqual(["1:p2"]);
    expect(show(run({ filters, keep: new Set(["t3"]) }))).toEqual(["1~p1", "2~a2", "3:t3", "1:p2"]);
    expect(run({ filters, columns: ["title"] })).toHaveLength(8);
  });

  it("filtro e ordem juntos mantêm a árvore", () => {
    expect(show(run({ filters: { status: { kind: "set", values: ["blocked"] } }, sort: { column: "end", desc: false } }))).toEqual(["1~p1", "2~a2", "3:t3", "2~a1", "3:t1"]);
  });

  it("opções: só o que existe, na ordem do fluxo ou alfabética, sem valor no fim", () => {
    expect(filterOptions(index, all(), "status", [])).toEqual(["todo", "doing", "blocked", "done"]);
    expect(filterOptions(index, all(), "category", ["antiga"])).toEqual(["antiga", "Casa", ""]);
  });
});

describe("tabela: o que fica gravado", () => {
  it("volta igual depois do JSON", () => {
    const l = { sort: { column: "end", desc: true }, filters: { end: { kind: "date", from: "2026-12-01", to: null, empty: true } }, widths: { title: 20 } };
    expect(parseLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });

  it("ignora o que não vale", () => {
    expect(parseLayout(undefined)).toEqual(emptyLayout());
    expect(parseLayout({ sort: { column: "pizza" }, filters: { title: { kind: "set", values: ["a"] }, tags: { kind: "set", values: [] }, end: { kind: "date", from: "ontem" } }, widths: { title: "20", end: 0.1 } })).toEqual({
      ...emptyLayout(), widths: { end: 3 },
    });
  });
});
