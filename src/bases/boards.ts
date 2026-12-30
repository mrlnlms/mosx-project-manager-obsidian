// Início, quadro, calendário e Gantt como visualizações do Bases: os mesmos desenhos dos blocos `items`, com filtro, ordem e busca do Bases.
import { BasesView, type Component, type BasesAllOptions, type BasesPropertyId, type IconName, type QueryController } from "obsidian";
import { DAYS, parseConfig, type BlockConfig, type CalendarMode } from "../blocks/config";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Row } from "../model/query";
import type { ItemIndex } from "../model/tree";
import { STATUSES, STOPPED, type Item, type Status } from "../model/types";
import { MODE_LABEL, calendarOutgrown, renderCalendar } from "../views/calendar";
import { renderDashboard } from "../views/dashboard";
import { renderGantt } from "../views/gantt";
import { renderKanban } from "../views/kanban";
import { fmtDate, type CardFields, type RowGroup, type ViewContext } from "../views/shared";
import { arrangeTree } from "./arrange";
import { disableButtons, foldGroups, groupCollapsed, groupHeading, groupProperty, type BarButton, type ItemEntry, type NativeController } from "./internals";
import { FIELD_TYPES, allFields } from "./fields";
import { ItemSource, LABELS, type BaseStates } from "./source";
import { GANTT_TYPE } from "./templates";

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
  /** Botões da barra que não mudam nada aqui, e por quê. */
  inert?: { buttons: BarButton[]; why: string };
}

const COLOR_OPTION: BasesAllOptions = { type: "dropdown", key: "color_by", displayName: "Cor por", default: "status", options: { status: "Status", project: "Projeto" } };

export const BOARDS: Board[] = [
  { kind: "dashboard", type: "work-items-dashboard", name: "Início", icon: "layout-dashboard", render: renderDashboard, options: [], inert: { buttons: ["sortMenu", "groupMenu", "propertyMenu"], why: "O Início já é organizado em cartões" } },
  { kind: "kanban", type: "work-items-kanban", name: "Quadro", icon: "columns-3", render: renderKanban, options: [] },
  {
    kind: "calendar",
    type: "work-items-calendar",
    name: "Calendário",
    icon: "calendar",
    render: renderCalendar,
    inert: { buttons: ["sortMenu", "groupMenu", "propertyMenu"], why: "O calendário já é organizado pelas datas" },
    options: [
      { type: "dropdown", key: "mode", displayName: "Mostrar", default: "month", options: MODE_LABEL },
      { type: "slider", key: "days", displayName: 'Dias, no modo "Dias"', default: DAYS.default, min: DAYS.min, max: DAYS.max, step: 1 },
      { type: "toggle", key: "weekends", displayName: "Fim de semana", default: true },
      { type: "toggle", key: "week_numbers", displayName: "Número da semana", default: false },
      {
        type: "dropdown",
        key: "date_field",
        displayName: "Posicionar por",
        default: "span",
        options: { span: "Início até fim", start: "Início", end: "Fim" },
      },
      COLOR_OPTION,
    ],
  },
  {
    kind: "gantt",
    type: GANTT_TYPE,
    name: "Gantt",
    icon: "chart-gantt",
    render: renderGantt,
    options: [
      { type: "dropdown", key: "zoom", displayName: "Escala", default: "week", options: { day: "Dia", week: "Semana", month: "Mês" } },
      { type: "toggle", key: "show_undated", displayName: "Mostrar itens sem data", default: true },
      COLOR_OPTION,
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

/** No hub sem o Bases: `size` é a largura do nome na tabela. */
export function nameColumn(parent: HTMLElement, label: string, size: number, addButton: (box: HTMLElement, run: () => void) => void): NonNullable<ViewContext["nameColumn"]> {
  return {
    label,
    // em nota estreita, metade fica para as datas
    width: Math.min(size, Math.round((parent.clientWidth || 900) / 2)),
    rowHeight: parseFloat(getComputedStyle(parent).getPropertyValue("--bases-table-row-height")) || 30,
    addButton,
  };
}

interface BoardContext extends Pick<ViewContext, "plugin" | "owner" | "saveMode" | "rootId" | "sourcePath" | "state" | "nameColumn" | "card" | "foldGroups"> {
  board: Board;
  /** Os itens que passam no filtro, na ordem da base. */
  found: Item[];
  /** Há uma ordem escolhida, que vale no lugar da manual. */
  sorted: boolean;
  /** Grupos do Bases, no quadro; `ids` na ordem dele. */
  groups?: (Omit<RowGroup, "rows"> & { ids: string[] })[];
  option: (key: string) => unknown;
  toolbar: HTMLElement;
}

export function drawBoard(el: HTMLElement, ctx: BoardContext): void {
  const { plugin, board, found, rootId, sorted, toolbar } = ctx;
  const { index } = plugin.store;
  let rows: Row[];
  let groups: RowGroup[] | undefined;
  if (board.kind === "gantt") {
    rows = arrangeTree(index, found.map((i) => i.id), { sorted, context: false });
  } else {
    // projeto parado leva os itens junto, a não ser que só eles tenham sido pedidos
    const own = rootId && index.projectOf(rootId)?.id;
    const active = found.filter((i) => {
      const project = index.projectOf(i.id);
      return !project || project.id === i.id || project.id === own || !STOPPED.includes(project.status);
    });
    rows = (active.length ? active : found).map((item) => ({ item, depth: 0 }));
    const byId = new Map(rows.map((r) => [r.item.id, r]));
    groups = ctx.groups?.map(({ ids, ...g }) => ({ ...g, rows: ids.flatMap((id) => byId.get(id) ?? []) })).filter((g) => g.rows.length);
  }

  const options = Object.fromEntries(board.options.flatMap((o) => ("key" in o ? [[o.key, ctx.option(o.key) ?? undefined]] : [])));
  const config: BlockConfig = parseConfig({ view: board.kind, scope: rootId ?? "all", ...options });
  if (board.kind === "kanban") config.status = STATUSES.filter((s) => ALWAYS.includes(s) || rows.some((r) => r.item.status === s));
  el.addClass(`wi-view-${board.kind}`);
  toolbar.empty();
  board.render(el.createDiv(), {
    plugin,
    owner: ctx.owner,
    saveMode: ctx.saveMode,
    config,
    rows,
    rootId,
    sourcePath: ctx.sourcePath,
    today: formatDate(new Date()),
    toolbar: board.kind === "kanban" ? null : toolbar,
    keepOrder: sorted,
    groups,
    foldGroups: ctx.foldGroups,
    card: ctx.card,
    nameColumn: board.kind === "gantt" ? ctx.nameColumn : undefined,
    state: ctx.state,
    // colunas, ordem e larguras são da tabela
    layout: { get: () => ({ sort: null, filters: {}, widths: {} }), set: () => {} },
  });
}

/** As propriedades escolhidas numa base, para o cartão do quadro. */
export function cardFields(plugin: WorkItemsPlugin, order: string[], label: (prop: string) => string, formula: (item: Item, prop: string) => string): CardFields {
  const keys = order.map((prop) => ({ prop, key: prop.replace(/^note\./, "") }));
  const has = (key: string) => keys.some((k) => k.key === key);
  // o nome está sempre no cartão, e estes têm lugar próprio
  const others = keys.filter(({ key }) => !["title", "file.name", "path", "start", "end"].includes(key));
  return {
    path: has("path"),
    start: has("start"),
    end: has("end"),
    others: (item) => {
      const fields = allFields(item, plugin.store.index, LABELS);
      return others.flatMap(({ prop, key }) => {
        const v = fields[key];
        const text = prop.startsWith("formula.") ? formula(item, prop) : Array.isArray(v) ? v.join(", ") : FIELD_TYPES[key]?.startsWith("date") ? fmtDate(String(v ?? "")) : String(v ?? "");
        return text ? [{ label: label(prop), text }] : [];
      });
    },
  };
}

/** O que um item precisa para cair no grupo destes: dá para saber por projeto e por tipo. */
function groupCreate(index: ItemIndex, property: string, items: Item[]): RowGroup["create"] {
  if (property === "type") return { type: items[0]?.type };
  if (property !== "project" && property !== "project_id") return undefined;
  const projects = new Set(items.map((i) => index.projectOf(i.id)?.id));
  // dois projetos com o mesmo nome caem no mesmo grupo
  return projects.size === 1 ? { parent: [...projects][0] } : undefined;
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
      this.block = new BoardBlock(el, plugin, (body, owner) => this.draw(body, toolbar, owner));
      // soltar um arquivo aqui faria o Bases escrever propriedades na nota solta
      for (const type of ["dragenter", "dragover", "drop"] as const) this.registerDomEvent(el, type, (e) => e.stopPropagation());
    }

    override onload(): void {
      this.register(plugin.subscribe(() => this.source.reload()));
      this.addChild(this.block);
      void plugin.ready.then(() => this.source.reload());
      if (board.inert) this.register(disableButtons(controller as NativeController, board.inert.buttons, board.inert.why));
    }

    /** Chamado pelo Bases ao recolher ou abrir um grupo. */
    onGroupCollapsedChange(): void {
      this.block.schedule();
    }

    override onunload(): void {
      this.source.release();
    }

    override onDataUpdated(): void {
      this.block.schedule();
    }

    private draw(el: HTMLElement, toolbar: HTMLElement, owner: Component): void {
      const { data, source } = this;
      if (!data) return;
      const c = controller as NativeController;
      const { index } = plugin.store;
      const sort = this.config.getSort();
      const { state } = source;

      // agrupado por uma lista, um item vem em mais de um grupo; e entre a mudança e a releitura ele pode já não existir
      const ids = new Set(data.groupedData.flatMap((g) => g.entries as ItemEntry[]).map((e) => e.wi.item.id));
      const found = [...ids].map((id) => index.get(id)).filter((i): i is Item => !!i && !i.deleted);
      const rootId = source.rootOf(found);
      const property = groupProperty(this);
      const groups =
        property === null
          ? undefined
          : data.groupedData.filter((g) => g.entries.length).map((g) => {
              const items = (g.entries as ItemEntry[]).map((e) => index.get(e.wi.item.id)).filter((i): i is Item => !!i && !i.deleted);
              return { key: g.hasKey() ? String(g.key) : "", ids: items.map((i) => i.id), create: groupCreate(index, property, items), heading: groupHeading(this, g), collapsed: groupCollapsed(this, g) };
            });
      const entries = new Map(data.data.map((e) => [(e as ItemEntry).wi.item.id, e]));
      drawBoard(el, {
        plugin,
        owner,
        saveMode: (mode: CalendarMode) => {
          this.config.set("mode", mode);
          this.block.schedule();
        },
        board,
        found,
        rootId,
        sorted: sort.length > 0,
        groups,
        foldGroups: (collapse) => {
          foldGroups(this, collapse);
          this.block.schedule();
        },
        card: cardFields(
          plugin,
          this.config.getOrder(),
          (prop) => this.config.getDisplayName(prop as BasesPropertyId),
          (item, prop) => {
            const v = entries.get(item.id)?.getValue(prop as BasesPropertyId);
            return v?.isTruthy() ? v.toString() : "";
          },
        ),
        option: (key) => this.config.get(key),
        sourcePath: c.getCurrentFile()?.path ?? "",
        toolbar,
        state,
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
    private readonly drawBoard: (el: HTMLElement, owner: Component) => void,
  ) {
    super(el, plugin, "", null);
  }

  override onload(): void {
    super.onload();
    // a altura mudou: no calendário cabem mais ou menos itens por dia
    const size = new ResizeObserver(() => {
      if (calendarOutgrown(this.containerEl)) this.schedule();
    });
    size.observe(this.containerEl);
    this.register(() => size.disconnect());
  }

  protected draw(el: HTMLElement): void {
    this.drawBoard(el, this.drawing);
  }
}
