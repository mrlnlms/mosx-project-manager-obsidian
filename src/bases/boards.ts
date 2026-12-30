// Início, quadro, calendário e Gantt como visualizações do Bases: os mesmos desenhos dos blocos `items`, com filtro, ordem e busca do Bases.
import { BasesView, type Component, type BasesAllOptions, type BasesDropdownOption, type BasesPropertyId, type IconName, type QueryController } from "obsidian";
import { DAYS, parseConfig, type BlockConfig, type CalendarMode } from "../blocks/config";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Row } from "../model/query";
import type { ItemIndex } from "../model/tree";
import { STOPPED, isBuiltIn, type Item, type Status } from "../model/types";
import { MODE_LABEL, calendarOutgrown, renderCalendar } from "../views/calendar";
import { renderColumns } from "../views/columns";
import { renderDashboard } from "../views/dashboard";
import { renderGantt } from "../views/gantt";
import { renderKanban } from "../views/kanban";
import { fmtDate, type CardFields, type BoardLayout, type RowGroup, type ViewContext } from "../views/shared";
import { arrangeTree } from "./arrange";
import { AXES, allValues, boardGroup, groupByValue, laneChoices, lanesOf, pickColumns, turnLanes, type BoardGroup, type ValueGroup } from "./columns";
import { disableButtons, foldGroups, groupCollapsed, groupHeading, groupProperty, openGroupMenu, savedGrouping, setGrouping, followColumns, extendGroupMenu, type BarButton, type ItemEntry, type NativeController } from "./internals";
import { FIELD_TYPES, allFields } from "./fields";
import { ItemSource, LABELS, labelsOf, type BaseStates } from "./source";
import { COLUMNS_TYPE, GANTT_TYPE, PROPERTY_LABELS } from "./templates";

type BoardKind = "dashboard" | "kanban" | "columns" | "calendar" | "gantt";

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

/** Em px. */
const COLUMN_WIDTH = 260;
/** Colunas e faixas recolhidas, na configuração da visualização. */
const FOLDED_KEY = "folded";
/** Propriedade das faixas, escolhida no menu Group. */
const LANES_KEY = "lanes";

const COLOR_OPTION: BasesDropdownOption = { type: "dropdown", key: "color_by", displayName: "Cor por", default: "status", options: { status: "Status", project: "Projeto" } };

export const BOARDS: Board[] = [
  { kind: "dashboard", type: "work-items-dashboard", name: "Início", icon: "layout-dashboard", render: renderDashboard, options: [], inert: { buttons: ["sortMenu", "groupMenu", "propertyMenu"], why: "O Início já é organizado em cartões" } },
  { kind: "kanban", type: "work-items-kanban", name: "Quadro", icon: "columns-3", render: renderKanban, options: [] },
  {
    kind: "columns",
    type: COLUMNS_TYPE,
    name: "Quadro novo",
    icon: "square-kanban",
    render: renderColumns,
    options: [
      // o status quase sempre já é a coluna
      { ...COLOR_OPTION, default: "project" },
      { type: "slider", key: "columnWidth", displayName: "Largura das colunas", default: COLUMN_WIDTH, min: 200, max: 500, step: 10 },
    ],
  },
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
  /** Agrupamento do quadro novo; sem ele, as colunas são os status. */
  columns?: ColumnsInput;
  option: (key: string) => unknown;
  /** Grava na configuração da visualização, o que a redesenha. */
  save: (key: string, value: unknown) => void;
  toolbar: HTMLElement;
}

export interface ColumnsInput {
  /** null = nenhuma escolhida: status. */
  property: string | null;
  /** As colunas marcadas no menu Group, em ordem; null = todas. */
  order: readonly unknown[] | null;
  descending: boolean;
  /** Já agrupados pelo Bases, sem as colunas ocultas. */
  groups?: ValueGroup[];
  /** O que passa no filtro mas está numa coluna oculta, quando `groups` não o traz. */
  hidden?: Item[];
  /** Grava as colunas mostradas; ausente se este Obsidian não guarda essa escolha. */
  setOrder?: (property: string, order: (string | null)[]) => void;
  edit?: () => void;
}

function columnsLayout({ plugin, columns, option, save }: BoardContext, rows: Row[], isActive: (item: Item) => boolean): BoardLayout {
  const { index } = plugin.store;
  const labels = labelsOf(plugin);
  const input = columns ?? { property: null, order: null, descending: false };
  // base salva com outra propriedade: até o menu Group ser acertado, valem os status
  const property = input.property !== null && AXES.includes(input.property) ? input.property : "status";
  const { order, groups } = property === input.property ? input : { order: null, groups: undefined };
  const { descending, hidden: out = [], setOrder, edit } = input;
  const byId = new Map(rows.map((r) => [r.item.id, r]));
  const saved = option(FOLDED_KEY);
  const folded = new Set(Array.isArray(saved) ? saved.map(String) : []);
  const items = rows.map((r) => r.item);
  const found = groups?.map((g) => ({ ...g, ids: g.ids.filter((id) => byId.has(id)) })).filter((g) => g.ids.length || order) ?? groupByValue(items, property, index, labels, descending);
  // com um limite de resultados, `out` traz também itens de colunas à vista
  const rest = groupByValue(out.filter(isActive), property, index, labels).filter(({ key }) => !order?.some((v) => (v === null ? null : String(v)) === key));
  const { shown, hidden } = pickColumns([...found, ...rest], property, order, labels);
  const group = (prop: string, g: ValueGroup) => boardGroup(prop, g, byId, folded, index, labels);
  const lanesBy = lanesOf(option(LANES_KEY), property);
  const write = (next: ValueGroup["key"][]) => setOrder?.(property, next);
  const keys = shown.map((g) => g.key);
  return {
    columns: shown.map((g) => group(property, g)),
    hidden: hidden.map((g) => ({ column: { ...group(property, g), rows: [] }, count: g.ids.length })),
    lanes: lanesBy ? groupByValue(items, lanesBy, index, labels).map((g) => group(lanesBy, g)) : null,
    axes: lanesBy ? [property, lanesBy] : [property],
    colorBy: option("color_by") === "status" ? "status" : "project",
    width: Number(option("columnWidth")) || COLUMN_WIDTH,
    fold: ({ id }: BoardGroup, fold) => save(FOLDED_KEY, fold ? [...folded, id] : [...folded].filter((f) => f !== id)),
    toggle: setOrder && (({ key }, show) => write(show ? withColumn(keys, key, allValues(property, labels)) : keys.filter((k) => k !== key))),
    showAll: setOrder && (() => write([...keys, ...hidden.map((g) => g.key)])),
    moveColumn:
      setOrder &&
      (({ key }, at) => {
        const others = keys.filter((k) => k !== key);
        write([...others.slice(0, at), key, ...others.slice(at)]);
      }),
    removeStatus: ({ key, status }) => {
      if (status && plugin.removeStatus(status) && order) write(keys.filter((k) => k !== key));
    },
    edit,
  };
}

/** A coluna que volta entra no lugar de sempre (status e tipo), ou no fim. */
function withColumn(keys: (string | null)[], key: string | null, known: string[] | null): (string | null)[] {
  const place = (k: string | null) => (k === null || !known ? -1 : known.indexOf(k));
  const next = place(key) < 0 ? -1 : keys.findIndex((k) => place(k) > place(key));
  return next < 0 ? [...keys, key] : [...keys.slice(0, next), key, ...keys.slice(next)];
}

export function drawBoard(el: HTMLElement, ctx: BoardContext): void {
  const { plugin, board, found, rootId, sorted, toolbar } = ctx;
  const { index } = plugin.store;
  let rows: Row[];
  let groups: RowGroup[] | undefined;
  let isActive = (_: Item): boolean => true;
  if (board.kind === "gantt") {
    rows = arrangeTree(index, found.map((i) => i.id), { sorted, context: false });
  } else {
    // projeto parado leva os itens junto, a não ser que só eles tenham sido pedidos
    const own = rootId && index.projectOf(rootId)?.id;
    isActive = (i) => {
      const project = index.projectOf(i.id);
      return !project || project.id === i.id || project.id === own || !STOPPED.includes(project.status);
    };
    const active = found.filter(isActive);
    rows = (active.length ? active : found).map((item) => ({ item, depth: 0 }));
    const byId = new Map(rows.map((r) => [r.item.id, r]));
    groups = ctx.groups?.map(({ ids, ...g }) => ({ ...g, rows: ids.flatMap((id) => byId.get(id) ?? []) })).filter((g) => g.rows.length);
  }

  const options = Object.fromEntries(board.options.flatMap((o) => ("key" in o ? [[o.key, ctx.option(o.key) ?? undefined]] : [])));
  // o quadro novo não existe nos blocos: as opções dele não passam pela configuração deles
  const config: BlockConfig = parseConfig(board.kind === "columns" ? { view: "kanban", scope: rootId ?? "all" } : { view: board.kind, scope: rootId ?? "all", ...options });
  if (board.kind === "kanban") config.status = plugin.statuses().filter((s) => ALWAYS.includes(s) || !isBuiltIn(s) || rows.some((r) => r.item.status === s));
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
    board: board.kind === "columns" ? columnsLayout(ctx, rows, isActive) : undefined,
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
    /** Visualização e propriedade do último desenho. */
    private grouped = "";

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
      if (board.kind === "columns") this.register(extendGroupMenu(this, AXES, (name) => plugin.addStatus(name), (at) => this.drawLaneChoice(at)));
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
      if (board.kind === "columns")
        this.grouped = followColumns(this, this.grouped, AXES, (property) => allValues(property, labelsOf(plugin)), (from, to) => {
          const saved = this.config.get(LANES_KEY);
          const lanes = turnLanes(saved, from, to);
          if (saved && lanes !== saved) this.config.set(LANES_KEY, lanes);
        });
      this.block.schedule();
    }

    /** As faixas, no menu Group. */
    private drawLaneChoice(at: HTMLElement): void {
      const columns = groupProperty(this) ?? "status";
      const current = lanesOf(this.config.get(LANES_KEY), columns);
      at.createDiv({ cls: "bases-toolbar-section-header", text: "Faixas" });
      const box = at.createDiv({ cls: "wi-lane-choice", attr: { role: "radiogroup", "aria-label": "Faixas" } });
      for (const property of [null, ...laneChoices(columns)]) {
        const b = box.createEl("button", { text: property ? PROPERTY_LABELS[property] : "Nenhuma", attr: { role: "radio", "aria-checked": String(property === current) } });
        b.addEventListener("click", () => {
          this.config.set(LANES_KEY, property);
          this.block.schedule();
          at.empty();
          this.drawLaneChoice(at);
        });
      }
    }

    private columns(): ColumnsInput {
      const { property, order, descending } = savedGrouping(this);
      const shown = new Set(this.data.data.map((e) => (e as ItemEntry).wi.item.id));
      return {
        property,
        order,
        descending,
        groups: property === null ? undefined : this.data.groupedData.map((g) => ({ key: g.hasKey() ? String(g.key) : null, ids: (g.entries as ItemEntry[]).map((e) => e.wi.item.id) })),
        hidden: order ? [...(controller as NativeController).results.values()].map((e) => (e as ItemEntry).wi.item).filter((i) => !shown.has(i.id)) : undefined,
        setOrder: setGrouping(this),
        edit: openGroupMenu(this),
      };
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
        property === null || board.kind === "columns"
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
        columns: board.kind === "columns" ? this.columns() : undefined,
        option: (key) => this.config.get(key),
        save: (key, value) => {
          this.config.set(key, value);
          this.block.schedule();
        },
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
