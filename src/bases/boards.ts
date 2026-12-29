// Início, quadro, calendário e Gantt como visualizações do Bases: os mesmos desenhos dos blocos `items`, com filtro, ordem e busca do Bases.
import { BasesView, type BasesAllOptions, type IconName, type QueryController } from "obsidian";
import { parseConfig, type BlockConfig } from "../blocks/config";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Row } from "../model/query";
import { STATUSES, STOPPED, type Item, type Status } from "../model/types";
import { renderCalendar } from "../views/calendar";
import { renderDashboard } from "../views/dashboard";
import { renderGantt } from "../views/gantt";
import { renderKanban } from "../views/kanban";
import type { ViewContext } from "../views/shared";
import { arrangeTree } from "./arrange";
import { newButton, type ItemEntry, type NativeController } from "./internals";
import { ItemSource, type BaseStates } from "./source";
import { TABLE_VIEW } from "./table";

type BoardKind = "dashboard" | "kanban" | "calendar" | "gantt";

export interface Board {
  kind: BoardKind;
  /** `type` da view no arquivo `.base`. */
  type: string;
  name: string;
  icon: IconName;
  render: (el: HTMLElement, ctx: ViewContext) => void;
  /** Em "Configurar visualização"; as chaves são as mesmas dos blocos `items`. */
  options: BasesAllOptions[];
}

export const BOARDS: Board[] = [
  { kind: "dashboard", type: "work-items-dashboard", name: "Início", icon: "layout-dashboard", render: renderDashboard, options: [] },
  { kind: "kanban", type: "work-items-kanban", name: "Quadro", icon: "columns-3", render: renderKanban, options: [] },
  {
    kind: "calendar",
    type: "work-items-calendar",
    name: "Calendário",
    icon: "calendar",
    render: renderCalendar,
    options: [
      {
        type: "dropdown",
        key: "date_field",
        displayName: "Posicionar por",
        default: "span",
        options: { span: "Início até fim", start: "Início", end: "Fim" },
      },
    ],
  },
  {
    kind: "gantt",
    type: "work-items-gantt",
    name: "Gantt",
    icon: "chart-gantt",
    render: renderGantt,
    options: [
      { type: "dropdown", key: "zoom", displayName: "Escala", default: "week", options: { day: "Dia", week: "Semana", month: "Mês" } },
      { type: "toggle", key: "show_undated", displayName: "Mostrar itens sem data", default: true },
    ],
  },
];

const ALWAYS: Status[] = ["todo", "doing", "blocked", "done"];

/** O que o botão New faz: o mesmo que o "+ Adicionar" do desenho. */
export function clickAdd(toolbar: HTMLElement, el: HTMLElement): void {
  (toolbar.querySelector("button") ?? el.querySelector<HTMLElement>(".wi-add-btn"))?.click();
}

/** Largura da coluna do nome na configuração de uma tabela. */
export function tableColumnSize(sizes: unknown): number {
  const s = (sizes ?? {}) as Record<string, unknown>;
  const size = s["note.title"] ?? s["file.name"];
  return typeof size === "number" ? size : 300;
}

/** Trocar entre a tabela e o Gantt não deve tirar os nomes do lugar: `size` é a largura na tabela desta base. */
export function nameColumn(parent: HTMLElement, label: string, size: number, addButton: (box: HTMLElement, run: () => void) => void): NonNullable<ViewContext["nameColumn"]> {
  return {
    label,
    // em nota estreita, metade fica para as datas
    width: Math.min(size, Math.round((parent.clientWidth || 900) / 2)),
    rowHeight: parseFloat(getComputedStyle(parent).getPropertyValue("--bases-table-row-height")) || 30,
    addButton,
  };
}

interface BoardContext extends Pick<ViewContext, "plugin" | "rootId" | "sourcePath" | "state" | "nameColumn"> {
  board: Board;
  /** Os itens que passam no filtro, na ordem da base. */
  found: Item[];
  /** Há uma ordem escolhida, que vale no lugar da manual. */
  sorted: boolean;
  option: (key: string) => unknown;
  toolbar: HTMLElement;
}

export function drawBoard(el: HTMLElement, ctx: BoardContext): void {
  const { plugin, board, found, rootId, sorted, toolbar } = ctx;
  const { index } = plugin.store;
  let rows: Row[];
  if (board.kind === "gantt") rows = arrangeTree(index, found.map((i) => i.id), { sorted, context: false });
  else {
    // projeto parado leva os itens junto, a não ser que só eles tenham sido pedidos
    const own = rootId && index.projectOf(rootId)?.id;
    const active = found.filter((i) => {
      const project = index.projectOf(i.id);
      return !project || project.id === i.id || project.id === own || !STOPPED.includes(project.status);
    });
    rows = (active.length ? active : found).map((item) => ({ item, depth: 0 }));
  }

  const options = Object.fromEntries(board.options.flatMap((o) => ("key" in o ? [[o.key, ctx.option(o.key) ?? undefined]] : [])));
  const config: BlockConfig = parseConfig({ view: board.kind, scope: rootId ?? "all", ...options });
  if (board.kind === "kanban") config.status = STATUSES.filter((s) => ALWAYS.includes(s) || rows.some((r) => r.item.status === s));
  el.addClass(`wi-view-${board.kind}`);
  toolbar.empty();
  board.render(el.createDiv(), {
    plugin,
    config,
    rows,
    rootId,
    sourcePath: ctx.sourcePath,
    today: formatDate(new Date()),
    toolbar: board.kind === "kanban" ? null : toolbar,
    keepOrder: sorted,
    nameColumn: board.kind === "gantt" ? ctx.nameColumn : undefined,
    state: ctx.state,
    // colunas, ordem e larguras são da tabela
    layout: { get: () => ({ sort: null, filters: {}, widths: {} }), set: () => {} },
  });
}

export function boardView(plugin: WorkItemsPlugin, states: BaseStates, board: Board, controller: QueryController, parent: HTMLElement): BasesView {
  // dentro da função: em Obsidian sem Bases, `BasesView` não existe
  class ItemsBoard extends BasesView {
    override type = board.type;
    private readonly source: ItemSource;
    private readonly block: BoardBlock;

    constructor() {
      super(controller);
      const el = parent.createDiv();
      // fora da tela: o desenho põe aqui o "+ Adicionar" de cima, que na base é o botão New
      const toolbar = createDiv();
      this.source = new ItemSource(plugin, controller, states, () => clickAdd(toolbar, el));
      this.block = new BoardBlock(el, plugin, (body) => this.draw(body, toolbar));
      // soltar um arquivo aqui faria o Bases escrever propriedades na nota solta
      for (const type of ["dragenter", "dragover", "drop"] as const) this.registerDomEvent(el, type, (e) => e.stopPropagation());
    }

    override onload(): void {
      this.register(plugin.subscribe(() => this.source.reload()));
      this.addChild(this.block);
      void plugin.ready.then(() => this.source.reload());
    }

    override onunload(): void {
      this.source.release();
    }

    override onDataUpdated(): void {
      this.block.schedule();
    }

    /** Ordem em que as linhas do Gantt foram postas; mudou a ordenação ou a busca, recomeça. */
    private orderKey = "";

    private draw(el: HTMLElement, toolbar: HTMLElement): void {
      const { data, source } = this;
      if (!data) return;
      const c = controller as NativeController;
      const { index } = plugin.store;
      const sort = this.config.getSort();
      const { state } = source;

      const orderKey = JSON.stringify([c.viewName, sort, c.getSearchQuery()]);
      if (orderKey !== this.orderKey) state.ganttOrder.clear();
      this.orderKey = orderKey;

      // agrupado por uma lista, um item vem em mais de um grupo; e entre a mudança e a releitura ele pode já não existir
      const ids = new Set(data.groupedData.flatMap((g) => g.entries as ItemEntry[]).map((e) => e.wi.item.id));
      const found = [...ids].map((id) => index.get(id)).filter((i): i is Item => !!i && !i.deleted);
      const rootId = source.rootOf(found);
      drawBoard(el, {
        plugin,
        board,
        found,
        rootId,
        sorted: sort.length > 0,
        option: (key) => this.config.get(key),
        sourcePath: c.getCurrentFile()?.path ?? "",
        toolbar,
        state,
        nameColumn: nameColumn(parent, this.config.getDisplayName("note.title"), tableColumnSize(c.query?.views.find((v) => v.type === TABLE_VIEW)?.get("columnSize")), (box, run) =>
          newButton(c, box, run),
        ),
      });
    }
  }
  return new ItemsBoard();
}

/** Dá à visualização o que os blocos já têm: não redesenhar durante edição ou arraste, guardar foco e rolagem. */
export class BoardBlock extends LiveBlock {
  constructor(
    el: HTMLElement,
    plugin: WorkItemsPlugin,
    private readonly drawBoard: (el: HTMLElement) => void,
  ) {
    super(el, plugin, "", null);
  }

  protected draw(el: HTMLElement): void {
    this.drawBoard(el);
  }
}
