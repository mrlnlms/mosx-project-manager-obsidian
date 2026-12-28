// Cabeçalho da tabela: ordenar, filtrar e mudar a largura das colunas.
import { setIcon } from "obsidian";
import type { Column } from "../blocks/config";
import { FILTER_KIND, MIN_WIDTH, filterOptions, isBlank, nextSort, type ColumnFilter } from "../blocks/table-layout";
import { STATUSES, ITEM_TYPES } from "../model/types";
import { STATUS_LABEL, TYPE_LABEL, type ViewContext } from "./shared";

export const HEADER: Record<Column, string> = {
  title: "Título",
  type: "Tipo",
  status: "Status",
  start: "Início",
  end: "Fim",
  path: "Caminho",
  note: "Nota",
  parent: "Pai",
  depends: "Depende de",
  category: "Categoria",
};

/** Pontas da ordem de cada coluna, do primeiro ao último clique em ordenar. */
function sortEnds(column: Column): [string, string] {
  switch (column) {
    case "start":
    case "end":
      return ["Mais antiga", "Mais recente"];
    case "status":
      return [STATUS_LABEL[STATUSES[0]], STATUS_LABEL[STATUSES[STATUSES.length - 1]]];
    case "type":
      return [TYPE_LABEL[ITEM_TYPES[0]], TYPE_LABEL[ITEM_TYPES[ITEM_TYPES.length - 1]]];
    case "note":
      return ["Com nota", "Sem nota"];
    default:
      return ["A", "Z"];
  }
}

export type Widths = Partial<Record<Column, number>>;

export interface HeadContext {
  /** Com todas as linhas do bloco, antes dos filtros das colunas. */
  ctx: ViewContext;
  /** Aplica larguras sem redesenhar. */
  applyWidths: (widths: Widths) => void;
}

/** Nome (ordena), botão de filtro e borda de arrastar. `box`: onde vão os dois primeiros. */
export function renderHeadCell(th: HTMLElement, box: HTMLElement, column: Column, head: HeadContext): void {
  const { layout } = head.ctx;
  const { sort, filters } = layout.get();
  box.addClass("wi-th");
  const dir = sort?.column === column ? (sort.desc ? "descending" : "ascending") : null;
  if (dir) th.setAttr("aria-sort", dir);
  const name = box.createEl("button", { cls: "wi-th-sort", attr: { "data-wi-key": `sort:${column}` } });
  name.createSpan({ cls: "wi-th-name", text: HEADER[column] });
  setIcon(name.createSpan({ cls: "wi-th-dir" }), dir === null ? "arrow-up-down" : dir === "ascending" ? "arrow-up" : "arrow-down");
  name.addEventListener("click", () => layout.set({ sort: nextSort(layout.get().sort, column) }));

  const on = !!filters[column];
  const filter = box.createEl("button", {
    cls: `wi-th-filter clickable-icon${on ? " is-active" : ""}`,
    attr: { "aria-label": `Ordenar e filtrar ${HEADER[column]}`, "data-wi-key": `filter:${column}` },
  });
  setIcon(filter, "list-filter");
  filter.addEventListener("click", () => {
    const open = head.ctx.state.popover;
    open?.close();
    if (open?.column !== column) openFilter(filter, column, head.ctx);
  });

  const edge = th.createSpan({ cls: "wi-th-resize" });
  edge.addEventListener("pointerdown", (e) => startResize(e, edge, th, column, head));
  edge.addEventListener("dblclick", () => {
    head.ctx.state.heights.byId.clear();
    layout.set({ widths: {} });
  });
}

/** Arrastar a borda. A primeira mudança fixa todas as colunas: só a arrastada muda, as outras são empurradas. */
function startResize(down: PointerEvent, edge: HTMLElement, th: HTMLElement, column: Column, { ctx, applyWidths }: HeadContext): void {
  if (down.button !== 0) return;
  down.preventDefault();
  const doc = edge.ownerDocument;
  const block = th.closest(".wi-block");
  const em = parseFloat(getComputedStyle(th.closest("table") ?? th).fontSize);
  const before = ctx.layout.get().widths;
  const start: Widths = { ...before };
  for (const c of ctx.config.columns) {
    const cell = th.parentElement?.querySelector(`.wi-col-${c}`);
    if (cell) start[c] = cell.getBoundingClientRect().width / em;
  }
  const from = start[column] ?? MIN_WIDTH;
  const rtl = getComputedStyle(th).direction === "rtl" ? -1 : 1;
  let widths: Widths | null = null;
  let raf = 0;
  block?.addClass("wi-drag-active");
  edge.addClass("is-active");

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    const dx = (e.clientX - down.clientX) * rtl;
    if (!widths && Math.abs(dx) < 3) return;
    widths = { ...start, [column]: Math.max(MIN_WIDTH, Math.round((from + dx / em) * 100) / 100) };
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      if (widths) applyWidths(widths);
    });
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    if (raf) cancelAnimationFrame(raf);
    block?.removeClass("wi-drag-active");
    edge.removeClass("is-active");
    if (!widths) return;
    if (e.type !== "pointerup") {
      applyWidths(before);
      return;
    }
    applyWidths(widths);
    ctx.state.heights.byId.clear(); // o texto quebra em outro ponto
    ctx.layout.set({ widths });
  };
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}

function optionLabel(column: Column, value: string): string {
  if (column === "status") return STATUS_LABEL[STATUSES.find((s) => s === value) ?? "todo"];
  if (column === "type") return TYPE_LABEL[ITEM_TYPES.find((t) => t === value) ?? "task"];
  if (column === "note") return value ? "Com nota" : "Sem nota";
  return value || "Sem categoria";
}

/** Janela do filtro, fora do bloco: a tabela se redesenha a cada mudança e ela continua aberta. */
function openFilter(anchor: HTMLElement, column: Column, ctx: ViewContext): void {
  const { state, layout } = ctx;
  const doc = anchor.ownerDocument;
  const block = anchor.closest<HTMLElement>(".wi-block");
  const key = `[data-wi-key="filter:${column}"]`;
  const pop = doc.body.createDiv({ cls: "wi-filter-pop", attr: { role: "dialog", "aria-label": `Ordenar e filtrar ${HEADER[column]}` } });

  const outside = (e: Event) => {
    const t = e.target;
    if (!(t instanceof Node) || pop.contains(t)) return;
    // o próprio botão fecha no clique
    if (t.instanceOf(Element) && t.closest(key) && block?.contains(t)) return;
    close();
  };
  const close = () => {
    doc.removeEventListener("pointerdown", outside, true);
    pop.remove();
    if (state.popover?.close === close) state.popover = null;
  };
  doc.addEventListener("pointerdown", outside, true);
  state.popover = { column, close };
  pop.addEventListener("keydown", (e) => {
    if (e.isComposing || (e.key !== "Escape" && !(e.key === "Enter" && e.target instanceof HTMLInputElement))) return;
    e.preventDefault();
    e.stopPropagation();
    close();
    block?.querySelector<HTMLElement>(key)?.focus();
  });

  const apply = (f: ColumnFilter | null) => {
    const filters = { ...layout.get().filters };
    if (f && !isBlank(f)) filters[column] = f;
    else delete filters[column];
    layout.set({ filters });
    clear.disabled = !filters[column];
  };
  const order = pop.createDiv({ cls: "wi-filter-sort" });
  const [first, last] = sortEnds(column);
  const choices = [false, true].map((desc) => {
    const b = order.createEl("button");
    setIcon(b.createSpan({ cls: "wi-th-dir" }), desc ? "arrow-down" : "arrow-up");
    b.createSpan({ text: desc ? `${last} → ${first}` : `${first} → ${last}` });
    b.addEventListener("click", () => {
      const cur = layout.get().sort;
      // clicar na que já vale volta à ordem do bloco
      layout.set({ sort: cur?.column === column && cur.desc === desc ? null : { column, desc } });
      mark();
    });
    return { b, desc };
  });
  const mark = () => {
    const cur = layout.get().sort;
    for (const { b, desc } of choices) {
      const on = cur?.column === column && cur.desc === desc;
      b.toggleClass("is-active", on);
      b.setAttr("aria-pressed", String(on));
    }
  };
  mark();
  const body = pop.createDiv({ cls: "wi-filter-body" });
  const clear = pop.createEl("button", { cls: "wi-filter-clear", text: "Limpar filtro" });
  const draw = () => {
    body.empty();
    const cur = layout.get().filters[column];
    clear.disabled = !cur;
    drawFields(body, column, ctx, cur, apply);
  };
  draw();
  clear.addEventListener("click", () => {
    apply(null);
    draw();
    body.querySelector("input")?.focus();
  });

  const a = anchor.getBoundingClientRect();
  const p = pop.getBoundingClientRect();
  const { innerWidth, innerHeight } = doc.win;
  pop.style.left = `${Math.max(8, Math.min(a.left, innerWidth - p.width - 8))}px`;
  pop.style.top = `${a.bottom + 4 + p.height > innerHeight ? Math.max(8, a.top - p.height - 4) : a.bottom + 4}px`;
  body.querySelector("input")?.focus();
}

function drawFields(body: HTMLElement, column: Column, ctx: ViewContext, cur: ColumnFilter | undefined, apply: (f: ColumnFilter) => void): void {
  const checkbox = (label: string, checked: boolean) => {
    const row = body.createEl("label", { cls: "wi-filter-option" });
    const box = row.createEl("input", { type: "checkbox" });
    box.checked = checked;
    row.createSpan({ text: label });
    return box;
  };
  const kind = FILTER_KIND[column];
  if (kind === "text") {
    const input = body.createEl("input", { type: "text", value: cur?.kind === "text" ? cur.text : "", attr: { placeholder: "Contém…", "aria-label": "Contém" } });
    input.addEventListener("input", () => apply({ kind, text: input.value }));
  } else if (kind === "set") {
    const values = new Set(cur?.kind === "set" ? cur.values : []);
    const options = filterOptions(ctx.plugin.store.index, ctx.rows, column, [...values]);
    if (!options.length) body.createDiv({ cls: "wi-muted", text: "Nada para filtrar." });
    for (const v of options) {
      const box = checkbox(optionLabel(column, v), values.has(v));
      box.addEventListener("change", () => {
        if (box.checked) values.add(v);
        else values.delete(v);
        apply({ kind, values: [...values] });
      });
    }
  } else {
    const f = cur?.kind === "date" ? { ...cur } : { kind, from: null, to: null, empty: false };
    const field = (label: string, end: "from" | "to") => {
      const row = body.createEl("label", { cls: "wi-filter-date", text: label });
      const input = row.createEl("input", { type: "date", value: f[end] ?? "" });
      input.addEventListener("change", () => {
        f[end] = input.value || null;
        apply({ ...f });
      });
    };
    field("De", "from");
    field("Até", "to");
    const box = checkbox("Sem data", f.empty);
    box.addEventListener("change", () => {
      f.empty = box.checked;
      apply({ ...f });
    });
  }
}
