// Cronograma numa base: a tabela inteira à esquerda e, no painel ao lado, as datas das mesmas linhas.
import type { Zoom } from "../blocks/config";
import { placeName } from "../model/calendar";
import { planOf } from "../model/plan";
import { slotDays } from "../model/slots";
import { isOverdue } from "../model/query";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import { defineArrowheads, drawAxis, drawDependencies, drawToday, enableRowDrag, fillTrack, rowSpans, timeRange, undatedLabel, type PlacedRow, type TimeRange } from "../views/gantt";
import { mark } from "../views/mark";
import { itemMark, orphanMark, treeToggle, type ViewContext, statusKey } from "../views/shared";

/** Sem largura escolhida, as datas ficam ao menos com este pedaço da tela. */
const MIN_DATES = 1 / 3;
/** O que sobra de cada lado ao arrastar a divisória até o fim, em px. */
const MIN_PANE = 140;
/** Tabela recolhida: escondida atrás das datas. Tem de ter largura, porque é ela que diz quais linhas estão à vista. */
export const HIDDEN_PX = 54;
/** Menor distância da borda em que a linha de soltar começa. */
const DROP_PAD = 8;
/** Losango e bolinha não comportam o nome: ele vem depois da bolinha de dependência. */
const LINK_ROOM = 12;

export interface TimelineRows {
  /** Muda quando os itens mudam: aí tudo é refeito, e não só reposicionado. */
  version: number;
  /** Distingue as visualizações: entre duas do mesmo tipo, o Bases reaproveita a mesma. */
  view: string;
  /** Linhas abertas, com o centro de cada uma. */
  rows: (PlacedRow & { folded: boolean | null })[];
  toggle: (item: Item) => void;
  /** As que estão perto da tela. */
  visible: ReadonlySet<Item>;
  /** Faixas com as linhas de cada grupo; entre elas ficam os títulos. */
  bands: { top: number; height: number }[];
  /** Com a tabela recolhida, os nomes são escritos aqui: os dos itens e os dos grupos. */
  names: boolean;
  groups: { top: number; height: number; name: string; folded: boolean; toggle: () => void }[];
  /** Com o que está recolhido: o eixo não muda ao abrir e recolher. */
  items: Item[];
  rowHeight: number;
  barHeight: number;
  height: number;
  zoom: Zoom;
  ctx: ViewContext;
}

export class Timeline {
  /** Onde a tabela é montada: é o painel que rola. */
  readonly table: HTMLElement;
  /** Canto do cabeçalho das datas: recebe os botões do da tabela quando ela está recolhida. */
  readonly corner: HTMLElement;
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
  /** Os nomes à vista, com o trecho da barra de cada um; sem data, null. */
  private readonly names = new Map<number, { el: HTMLElement; bar: { start: number; end: number } | null }>();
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
    this.corner = pane.createDiv({ cls: "wi-split-corner" });
    this.scroller.style.setProperty("--wi-gantt-label", "0px");
    this.body = createDiv({ cls: "wi-gantt-body" });
    const follow = (from: HTMLElement, to: HTMLElement) =>
      from.addEventListener("scroll", () => {
        if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
      });
    follow(this.table, this.scroller);
    follow(this.scroller, this.table);
    this.scroller.addEventListener("scroll", () => this.placeNames());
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

  /** Dá à tabela a largura escolhida ou, sem escolha, a das colunas; `hidden`: recolhida. Devolve se mudou. */
  fit(columns: number, chosen: unknown, hidden: boolean): boolean {
    this.split.toggleClass("wi-rail", hidden);
    this.table.style.marginInlineEnd = hidden ? `-${HIDDEN_PX}px` : "";
    if (!this.resizing) this.chosen = typeof chosen === "number" ? chosen : null;
    const total = this.split.clientWidth;
    if (!total) return false;
    if (hidden) return this.setWidth(HIDDEN_PX);
    const max = this.chosen === null ? total * (1 - MIN_DATES) : total - MIN_PANE;
    return this.setWidth(Math.round(Math.max(Math.min(MIN_PANE, total / 2), Math.min(this.chosen ?? columns, max))));
  }

  private setWidth(px: number): boolean {
    const width = `${px}px`;
    if (this.table.style.width === width) return false;
    this.table.style.width = width;
    return true;
  }

  /** Camada para arrastar uma linha por aqui, sobre a parte à vista; `start`: onde o nome ou a barra dela começa. */
  dragLayer(item: Item): { el: HTMLElement; start: number } {
    const { scroller, body } = this;
    const el = body.createDiv({ cls: "wi-bases-drag" });
    el.setCssStyles({ insetInlineStart: `${scroller.scrollLeft}px`, width: `${scroller.clientWidth}px` });
    const row = body.querySelector(`.wi-gantt-row[data-id="${CSS.escape(item.id)}"]`);
    const at = row?.querySelector(".wi-gantt-name") ?? row?.querySelector(".wi-gantt-bar, .wi-gantt-milestone, .wi-gantt-point");
    const x = at ? at.getBoundingClientRect().left - scroller.getBoundingClientRect().left : 0;
    return { el, start: Math.max(DROP_PAD, Math.min(x, scroller.clientWidth / 2)) };
  }

  draw(next: TimelineRows): void {
    const { ctx, rowHeight } = next;
    const room = this.scroller.clientWidth;
    const layout = JSON.stringify([next.version, next.view, next.zoom, rowHeight, next.height, room, next.bands, next.names, next.groups, ctx.config.color_by]);
    const { busy } = this;
    // ao levar uma linha até a borda a tela rola, e as novas têm de aparecer
    if (busy && (layout !== this.drawn || !this.body.querySelector(".wi-bases-drag"))) return;
    // a barra marcada continua marcada depois do redesenho
    const { activeElement } = this.body.doc;
    const marked = this.body.contains(activeElement) ? activeElement?.getAttribute("data-wi-key") : null;
    if (layout !== this.drawn) this.drawAll(next, room);
    this.drawn = layout;

    const { range, svg } = this;
    if (!range || !svg) return;
    const keep = new Set<number>();
    for (const r of next.rows) {
      if (!next.visible.has(r.item)) continue;
      keep.add(r.y);
      if (this.tracks.has(r.y)) continue;
      const row = this.body.createDiv({ cls: `wi-gantt-row wi-status-${statusKey(ctx.plugin, r.item.status)}`, attr: { "data-id": r.item.id } });
      row.setCssStyles({ top: `${r.y - rowHeight / 2}px`, height: `${rowHeight}px` });
      if (next.names && isOverdue(ctx.plugin.store.index, r.item, ctx.today)) row.createSpan({ cls: "wi-gantt-late" });
      const track = row.createDiv({ cls: "wi-gantt-track" });
      fillTrack(track, this.body, svg, r.item, r.span, ctx, range);
      if (next.names) this.addName(track, r, next, range);
      this.tracks.set(r.y, row);
    }
    for (const [y, row] of this.tracks)
      if (!keep.has(y) && !busy) {
        row.remove();
        this.tracks.delete(y);
        this.names.delete(y);
      }
    if (marked && !this.body.contains(this.body.doc.activeElement)) mark(this.body.querySelector<HTMLElement>(`[data-wi-key="${CSS.escape(marked)}"]`));
    this.placeNames();
    this.select(ctx.state.selected);
    this.level();
  }

  private addName(track: HTMLElement, { item, span, y, folded }: TimelineRows["rows"][number], { ctx, toggle }: TimelineRows, range: TimeRange): void {
    const el = track.createSpan({ cls: `wi-gantt-name wi-bar-${statusKey(ctx.plugin, item.status)}` });
    if (folded !== null) {
      treeToggle(el, folded, () => toggle(item));
      // a barra e a linha, por baixo, também ouvem o botão do mouse
      el.firstElementChild?.addEventListener("pointerdown", (e) => e.stopPropagation());
    }
    itemMark(el, item);
    el.appendText(item.title);
    orphanMark(el, ctx.plugin.store.index, item);
    const plan = planOf(ctx.plugin.store.index, item);
    if (plan?.undated) el.createSpan({ cls: "wi-gantt-name-note", text: ` · ${undatedLabel(plan)}` });
    let bar = null;
    // sem data própria, o nome vai no planejado ou no horário reservado
    if (!span.from) {
      const spans = [...slotDays(item), ...(plan?.start && plan.end ? [{ from: plan.start, to: plan.end }] : [])];
      if (spans.length) bar = { start: Math.min(...spans.map((s) => range.x(s.from))), end: Math.max(...spans.map((s) => range.x(s.to))) + range.px };
    }
    if (span.from && span.to) {
      const start = range.x(span.from);
      const middle = start + range.px / 2;
      bar = span.shape === "bar" ? { start, end: range.x(span.to) + range.px } : { start: middle + 5 + LINK_ROOM, end: middle + 5 + LINK_ROOM };
    }
    // na linha sem data, o arraste que marca o período passa por baixo do nome
    if (bar) {
      el.addClass("mod-open");
      el.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        enableRowDrag(e, item, ctx);
      });
      // o nome que passa da ponta da barra também serve para puxar a linha
      track.addEventListener("pointerdown", (e) => {
        const box = el.getBoundingClientRect();
        if (e.target === track && e.clientX >= box.left && e.clientX <= box.right) enableRowDrag(e, item, ctx);
      });
      el.addEventListener("click", () => {
        mark(track.querySelector<HTMLElement>("[data-wi-key]"));
        void editItem(ctx.plugin, item);
      });
    }
    this.names.set(y, { el, bar });
  }

  private placeNames(): void {
    if (!this.names.size) return;
    const { scrollLeft, clientWidth } = this.scroller;
    for (const { el, bar } of this.names.values()) {
      const place = bar ? placeName(bar, scrollLeft, clientWidth) : { at: "none", x: scrollLeft + 8, max: clientWidth - 8 };
      el.dataset.at = place.at;
      el.setCssStyles({ transform: `translateX(${place.x}px)`, maxWidth: `${place.max}px` });
    }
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
    const range = (this.range = timeRange(rowSpans(next.items, ctx), ctx.today, next.zoom, room));
    scroller.style.setProperty("--wi-gantt-width", `${range.width}px`);
    scroller.empty();
    body.empty();
    this.tracks.clear();
    this.names.clear();
    drawAxis(scroller.createDiv({ cls: "wi-gantt-row wi-gantt-axis" }).createDiv({ cls: "wi-gantt-track" }), range, next.zoom);
    scroller.append(body);
    body.setCssStyles({ height: `${next.height}px` });
    body.style.setProperty("--wi-time-row", `${next.rowHeight}px`);
    body.style.setProperty("--wi-time-bar", `${next.barHeight}px`);
    for (const { top: y, height } of next.bands) body.createDiv({ cls: "wi-time-band" }).setCssStyles({ top: `${y}px`, height: `${height}px` });
    if (next.names)
      for (const g of next.groups) {
        const line = body.createDiv({ cls: "wi-time-group" });
        line.setCssStyles({ top: `${g.top}px`, height: `${g.height}px` });
        const title = line.createSpan();
        treeToggle(title, g.folded, g.toggle);
        title.appendText(g.name);
        title.addEventListener("click", g.toggle);
      }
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
