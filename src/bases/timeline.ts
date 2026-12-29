// Cronograma numa base: a tabela inteira à esquerda e, no painel ao lado, as datas das mesmas linhas.
import type { Zoom } from "../blocks/config";
import { ganttSpan } from "../model/calendar";
import type { Item } from "../model/types";
import { defineArrowheads, drawAxis, drawDependencies, drawToday, fillTrack, timeRange, type PlacedRow, type TimeRange } from "../views/gantt";
import type { ViewContext } from "../views/shared";

/** Sem largura escolhida, as datas ficam ao menos com este pedaço da tela. */
const MIN_DATES = 1 / 3;
/** O que sobra de cada lado ao arrastar a divisória até o fim, em px. */
const MIN_PANE = 140;

export interface TimelineRows {
  /** Muda quando os itens mudam: aí tudo é refeito, e não só reposicionado. */
  version: number;
  /** Distingue as visualizações: entre duas do mesmo tipo, o Bases reaproveita a mesma. */
  view: string;
  /** Linhas abertas, com o centro da primeira linha de texto de cada uma. */
  rows: PlacedRow[];
  /** As que estão perto da tela. */
  visible: ReadonlySet<Item>;
  /** Faixas com as linhas de cada grupo; entre elas ficam os títulos. */
  bands: { top: number; height: number }[];
  /** Com o que está recolhido: o eixo não muda ao abrir e recolher. */
  items: Item[];
  rowHeight: number;
  /** Altura de uma linha comum: nas mais altas, a barra fica junto do nome, no alto. */
  line: number;
  height: number;
  zoom: Zoom;
  ctx: ViewContext;
}

export class Timeline {
  /** Onde a tabela é montada: é o painel que rola. */
  readonly table: HTMLElement;
  private readonly split: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly body: HTMLElement;
  private range: TimeRange | null = null;
  private drawn = "";
  private view = "";
  /** Onde abriu, no hoje; enquanto ninguém rolar, acompanha as mudanças de largura e de período. */
  private home: number | null = null;
  private svg: SVGSVGElement | null = null;
  /** Pela posição: agrupado por uma lista, o mesmo item aparece em mais de uma linha. */
  private readonly tracks = new Map<number, HTMLElement>();
  private chosen: number | null = null;
  private resizing = false;

  constructor(
    parent: HTMLElement,
    private readonly on: {
      /** A divisória mudou de lugar: redesenhar já. */
      resize: () => void;
      /** Largura a guardar; null volta à automática. */
      save: (width: number | null) => void;
      /** Terminou de arrastar uma barra. */
      idle: () => void;
    },
  ) {
    this.split = parent.createDiv({ cls: "wi-split" });
    this.table = this.split.createDiv({ cls: "wi-split-table" });
    this.bindDivider(this.split.createDiv({ cls: "wi-split-bar", attr: { "aria-label": "Arraste para dar mais espaço à tabela ou às datas. Dois cliques voltam ao automático." } }));
    // `wi-block` é onde os arraste das barras marcam que estão em curso
    const pane = this.split.createDiv({ cls: "wi-block wi-split-dates" });
    this.scroller = pane.createDiv({ cls: "wi-gantt" });
    this.scroller.style.setProperty("--wi-gantt-label", "0px");
    this.body = createDiv({ cls: "wi-gantt-body" });
    const follow = (from: HTMLElement, to: HTMLElement) =>
      from.addEventListener("scroll", () => {
        if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
      });
    follow(this.table, this.scroller);
    follow(this.scroller, this.table);
    // a mesma linha acende dos dois lados
    this.split.addEventListener("pointerover", (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
      for (const el of this.split.findAll(".wi-hover")) if (el.dataset.id !== id) el.removeClass("wi-hover");
      if (id) for (const el of this.split.findAll(`[data-id="${CSS.escape(id)}"]`)) el.addClass("wi-hover");
    });
    this.split.addEventListener("pointerleave", () => this.split.findAll(".wi-hover").forEach((el) => el.removeClass("wi-hover")));
    pane.addEventListener(
      "pointerdown",
      () => {
        // o arraste impede o foco de sair sozinho da célula em edição, que só grava ao sair
        const { activeElement } = pane.ownerDocument;
        if (activeElement instanceof HTMLElement && this.table.contains(activeElement) && activeElement.matches("input, [contenteditable]")) activeElement.blur();
        const end = () => {
          for (const type of ["pointerup", "pointercancel"] as const) pane.ownerDocument.removeEventListener(type, end);
          window.setTimeout(on.idle, 0);
        };
        for (const type of ["pointerup", "pointercancel"] as const) pane.ownerDocument.addEventListener(type, end);
      },
      { capture: true },
    );
    // soltar um arquivo aqui faria o Bases escrever propriedades na nota solta
    for (const type of ["dragenter", "dragover", "drop"] as const) pane.addEventListener(type, (e) => e.stopPropagation());
  }

  /** Uma barra ou uma dependência está sendo arrastada: nada pode sair do lugar. */
  get busy(): boolean {
    return !!this.split.querySelector(".wi-drag-active");
  }

  remove(): void {
    this.split.remove();
  }

  /** Dá à tabela a largura escolhida ou, sem escolha, a das colunas. Devolve se mudou. */
  fit(columns: number, chosen: unknown): boolean {
    if (!this.resizing) this.chosen = typeof chosen === "number" ? chosen : null;
    const total = this.split.clientWidth;
    if (!total) return false;
    const max = this.chosen === null ? total * (1 - MIN_DATES) : total - MIN_PANE;
    const width = `${Math.round(Math.max(Math.min(MIN_PANE, total / 2), Math.min(this.chosen ?? columns, max)))}px`;
    if (this.table.style.width === width) return false;
    this.table.style.width = width;
    return true;
  }

  draw(next: TimelineRows): void {
    if (this.busy) return;
    const { ctx, rowHeight, line } = next;
    const room = this.scroller.clientWidth;
    const layout = JSON.stringify([next.version, next.view, next.zoom, rowHeight, line, next.height, room, next.bands]);
    if (layout !== this.drawn) this.drawAll(next, room);
    this.drawn = layout;

    const { range, svg } = this;
    if (!range || !svg) return;
    const keep = new Set<number>();
    for (const r of next.rows) {
      if (!next.visible.has(r.item)) continue;
      keep.add(r.y);
      if (this.tracks.has(r.y)) continue;
      const row = this.body.createDiv({ cls: `wi-gantt-row wi-status-${r.item.status}`, attr: { "data-id": r.item.id } });
      row.setCssStyles({ top: `${r.y - line / 2}px`, height: `${rowHeight}px` });
      fillTrack(row.createDiv({ cls: "wi-gantt-track" }), this.body, svg, r.item, r.span, ctx, range);
      this.tracks.set(r.y, row);
    }
    for (const [y, row] of this.tracks)
      if (!keep.has(y)) {
        row.remove();
        this.tracks.delete(y);
      }
    this.select(ctx.state.selected);
    this.level();
  }

  select(selected: ReadonlySet<string>): void {
    for (const row of this.tracks.values()) row.toggleClass("wi-selected", selected.has(row.dataset.id ?? ""));
  }

  /** Eixo, faixas, setas e a linha de hoje. */
  private drawAll(next: TimelineRows, room: number): void {
    const { scroller, body } = this;
    const { ctx } = next;
    const left = scroller.scrollLeft;
    // o painel que cresce encurta a rolagem: isso não é alguém rolando
    const home = this.home === null ? null : Math.min(this.home, scroller.scrollWidth - scroller.clientWidth);
    const old = this.view === next.view && (home === null || Math.abs(left - home) > 1) ? this.range : null;
    const top = this.table.scrollTop;
    this.view = next.view;
    const range = (this.range = timeRange(next.items.map((i) => ganttSpan(i)), ctx.today, next.zoom, room));
    scroller.style.setProperty("--wi-gantt-width", `${range.width}px`);
    scroller.empty();
    body.empty();
    this.tracks.clear();
    drawAxis(scroller.createDiv({ cls: "wi-gantt-row wi-gantt-axis" }).createDiv({ cls: "wi-gantt-track" }), range, next.zoom);
    scroller.append(body);
    body.setCssStyles({ height: `${next.height}px` });
    body.style.setProperty("--wi-time-line", `${next.line}px`);
    for (const { top: y, height } of next.bands) body.createDiv({ cls: "wi-time-band" }).setCssStyles({ top: `${y}px`, height: `${height}px` });
    const svg = (this.svg = body.createSvg("svg", { cls: "wi-gantt-links" }));
    svg.setAttribute("width", String(range.width));
    svg.setAttribute("height", String(next.height));
    drawDependencies(svg, next.rows, ctx, range, defineArrowheads(svg));
    drawToday(body, ctx.today, range);
    // o que se via continua no lugar, mesmo que o eixo comece em outro dia; na primeira vez, abre no hoje
    if (old) scroller.scrollLeft = old.px === range.px ? left + range.x(old.from) : range.x(old.from) + (left / old.px) * range.px;
    else {
      scroller.scrollLeft = Math.max(0, range.x(ctx.today) - room / 4);
      this.home = scroller.scrollLeft; // o navegador limita e arredonda
    }
    scroller.scrollTop = top;
  }

  /** Os dois lados rolam a mesma distância, ainda que só um tenha barra de rolagem embaixo. */
  private level(): void {
    const { table, scroller, body } = this;
    const content = table.querySelector<HTMLElement>(".bases-table-container");
    if (!content) return;
    const gap = table.scrollHeight - parseFloat(content.style.marginBottom || "0") - table.clientHeight - (scroller.scrollHeight - parseFloat(body.style.marginBottom || "0") - scroller.clientHeight);
    const set = (el: HTMLElement, px: number) => {
      const value = px > 0 ? `${px}px` : "";
      if (el.style.marginBottom !== value) el.style.marginBottom = value;
    };
    set(body, gap);
    set(content, -gap);
    if (scroller.scrollTop !== table.scrollTop) scroller.scrollTop = table.scrollTop;
  }

  private bindDivider(bar: HTMLElement): void {
    bar.addEventListener("dblclick", () => this.on.save(null));
    bar.addEventListener("pointerdown", (down) => {
      if (down.button !== 0) return;
      down.preventDefault();
      bar.setPointerCapture(down.pointerId);
      const start = this.table.offsetWidth;
      const before = this.chosen;
      let frame = 0;
      const move = (e: PointerEvent) => {
        if (!this.resizing && Math.abs(e.clientX - down.clientX) < 3) return;
        this.resizing = true;
        bar.addClass("is-active");
        this.chosen = Math.max(MIN_PANE, Math.min(this.split.clientWidth - MIN_PANE, start + e.clientX - down.clientX));
        frame ||= window.requestAnimationFrame(() => {
          frame = 0;
          this.on.resize();
        });
      };
      const end = (e: PointerEvent) => {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", end);
        bar.removeEventListener("pointercancel", end);
        bar.removeClass("is-active");
        window.cancelAnimationFrame(frame);
        if (!this.resizing) return;
        this.resizing = false;
        if (e.type === "pointerup") this.on.save(this.chosen);
        else {
          this.chosen = before;
          this.on.resize();
        }
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", end);
      bar.addEventListener("pointercancel", end);
    });
  }
}
