// Tudo o que usamos do Bases e que NÃO é API pública fica aqui. Conferido no Obsidian 1.16.2.
// Se um update mudar algo, `missingInTable` e `missingInController` acusam e a view mostra um aviso em vez de quebrar.
import { BasesEntry, NullValue, type App, type BasesEntryGroup, type BasesPropertyId, type BasesView, type BasesViewFactory, type BasesViewRegistration, type Component, type QueryController, type TFile, type View, type WorkspaceLeaf } from "obsidian";
import type { Fields } from "./fields";
import type { Item } from "../model/types";
import { addButton } from "../views/draft";
import type { HubScope, TypeCounts } from "./scope";
import { FIXED, isHubHome } from "./templates";

/** O que a nossa tabela sabe de cada linha, além do que o Bases guarda. */
export interface RowInfo {
  item: Item;
  depth: number;
  hasKids: boolean;
  /** Não passa no filtro: está ali só para situar os itens de dentro. */
  context: boolean;
  /** Linha de "+ Adicionar", ainda não gravada. */
  draft: boolean;
}

export type ItemEntry = BasesEntry & { frontmatter: Fields; note: object; wi: RowInfo };

export interface CellRenderer {
  el: HTMLElement;
  render(entry: ItemEntry): void;
  /** Só nos editores nativos de propriedade. */
  propertyEditor?: { focus(at?: string): void } | null;
}

export interface NativeRow {
  el: HTMLElement;
  entry: ItemEntry;
  cells: { el: HTMLElement; prop: BasesPropertyId; renderer: CellRenderer }[];
}

export interface QueryContext {
  filter?: { test(entry: BasesEntry): boolean } | null;
}

export interface NativeController extends QueryController {
  /** Nosso, posto pelo hub: o que mostrar além do filtro. */
  hubScope?: () => HubScope;
  /** Nosso, posto pelo hub: recebe se há itens no recorte e o filtro escondeu todos. */
  hubBlocked?: (blocked: boolean) => void;
  /** Nosso, posto pelo hub: recebe quantos itens de cada tipo passam no filtro, com os tipos escondidos. */
  hubCounts?: (counts: TypeCounts) => void;
  app: App;
  sortMenu?: BarMenu;
  groupMenu?: BarMenu;
  propertyMenu?: BarMenu;
  resultsMenu?: ResultsMenu;
  filterMenu?: { filterEditor?: { app: App; sections: { root: unknown }[] } };
  results: Map<TFile, BasesEntry>;
  errors: Set<string>;
  error: string | null;
  initialScan: boolean;
  queryState: string;
  queue: { stop(): void };
  view: (BasesView & { focus?(): void }) | null;
  viewContainerEl: HTMLElement;
  viewHeaderEl: HTMLElement;
  viewName: string;
  viewMenu: { toolbarItem: { menu: ViewMenu }; selectPage: ViewPicker | null };
  query: ViewList | null;
  events: { on(name: "view-changed", run: () => void): unknown; off(name: "view-changed", run: () => void): void };
  selectView(name: string): void;
  getQueryViewNames(): string[];
  setQuery(query: BaseQuery): void;
  getEphemeralState(): Record<string, unknown>;
  setEphemeralState(state: unknown): void;
  searchMenu?: { open(): void; close(): void };
  newItemMenu: { open(): Promise<void> };
  requestNotifyView(): void;
  notifyView(): void;
  runQuery(ctx: QueryContext): void;
  getProperties(): BasesPropertyId[];
  getSearchQuery(): string | null;
  getCurrentFile(): TFile | null;
  clearError(): void;
  update(): void;
}

/** Um botão da barra e o seu popover. */
interface BarMenu {
  toolbarItem?: { containerEl: HTMLElement; setEnabled?(on: boolean): void; menu?: { pageStack?: unknown[] } };
  open?(): void;
  createPage?(menu: unknown): GroupPage;
}

/** O botão da contagem. A página dele também abre por dentro do "Display", no celular. */
interface ResultsMenu {
  toolbarItem: { button: { buttonEl: HTMLElement } };
  isLimited: boolean;
  createPage(menu: unknown): { containerEl: HTMLElement; display(): void };
  updateQuery(...args: unknown[]): void;
}

export type BarButton = "sortMenu" | "groupMenu" | "propertyMenu";

/** O conteúdo de um `.base`, já lido; `toString` devolve o YAML. */
interface BaseQuery {
  toString(): string;
}

/** A aba nativa de um arquivo `.base`. */
export interface NativeBaseTab extends View {
  controller: NativeController;
  contentEl: HTMLElement;
  file: TFile | null;
  query: BaseQuery | null;
  setViewData(text: string, clear: boolean): void;
  saveQuery(query: BaseQuery): void;
}

interface ViewConfig {
  name: string;
  type: string;
  order?: BasesPropertyId[] | null;
  groupBy?: { property: string; direction: string } | null;
  groupOrder?: unknown[] | null;
  get(key: string): unknown;
  /** null apaga. Grava a base. */
  set(key: string, value: unknown): void;
}

interface ViewList {
  views: ViewConfig[];
  /** `migrateDisplayName` só preenche o nome que falta. */
  getPropertyConfig?(prop: string): { migrateDisplayName?(name: string): void };
  save(): void;
}

/** O popover do seletor. */
interface ViewMenu {
  parentEl: HTMLElement;
  pageStack: unknown[];
  _isOpen: boolean;
  setOpen(open: boolean): void;
  show(page: unknown): void;
  back(): void;
}

/** Página "Configurar visualização" do seletor. */
interface ViewForm {
  view: ViewConfig;
  formEl: HTMLElement;
  /** O ⋮ da página: visualização padrão, duplicar e excluir. */
  moreButton: unknown;
  addActions(menu: { items: { iconEl?: HTMLElement }[] }): void;
  renderForm(view: ViewConfig, isNew?: boolean): void;
}

/** Primeira página do seletor: a lista de visualizações e o "Add view" (`config` nulo). */
interface ViewPicker {
  queryController: NativeController;
  chooser: { setSuggestions(options: PickerOption[]): void };
  renderSuggestion(option: PickerOption, el: HTMLElement): void;
  handleNext?(view: ViewConfig): void;
  addView(): void;
}

interface PickerOption {
  config: ViewConfig | null;
  group: string;
}

interface CellIndex {
  groupIdx: number;
  row: number;
  column: number;
}

export interface Transaction {
  changes: { file: TFile; start: Fields; end: Fields }[];
  state: unknown;
}

export interface NativeTable extends BasesView {
  queryController: NativeController;
  scrollEl: HTMLElement;
  containerEl: HTMLElement;
  theadEl: HTMLElement;
  header: { el: HTMLElement; cells: { el: HTMLElement; prop: BasesPropertyId }[] };
  columnInfo: Record<string, { customWidth: number; contentWidth: number; getWidth(min: number, max: number): number } | undefined>;
  minColWidth: number;
  maxColWidth: number;
  groups: { tbodyEl: HTMLElement; tableEl: HTMLElement }[];
  rows: NativeRow[];
  activeCell: CellIndex | null;
  selection: { groupIdx: number; top: number; bottom: number } | null;
  undoTransaction(): Promise<void>;
  redoTransaction(): Promise<void>;
  onDataUpdated(): void;
  updateVirtualDisplay(): void;
  onGroupCollapsedChange(group: BasesEntryGroup): void;
  getRowBaseHeight(): number;
  getRowHeightMult(): number;
  getEphemeralState(): unknown;
  createRenderer(prop: BasesPropertyId, el: HTMLElement): CellRenderer;
  updateProperty(file: TFile, name: string, value: unknown): Promise<void>;
  clearSelectedCells(): Promise<void>;
  createTransaction(run: (changes: Transaction["changes"]) => Promise<void>): Promise<void>;
  onTableCellContextmenu(e: MouseEvent, cell: HTMLElement): void;
  onTableSelectionStart(e: PointerEvent, cell: HTMLElement): void;
}

export type NativeTableClass = new (controller: QueryController, el: HTMLElement) => NativeTable;

interface BasesPlugin {
  getRegistration(type: string): BasesViewRegistration | undefined;
  /** O próprio registro, não uma cópia. */
  getRegistrations(): Record<string, BasesViewRegistration>;
}

interface InternalPlugins {
  getPluginById(id: string): { enabled?: boolean; enable?(byUser: boolean): Promise<void>; instance?: Partial<BasesPlugin> } | null;
  on?(name: "change", run: () => void): unknown;
  off?(name: "change", run: () => void): void;
}

function basesHost(app: App): InternalPlugins | undefined {
  return (app as App & { internalPlugins?: InternalPlugins }).internalPlugins;
}

function basesPlugin(app: App): Partial<BasesPlugin> | null {
  return basesHost(app)?.getPluginById("bases")?.instance ?? null;
}

export function nativeTableRegistration(app: App): BasesViewRegistration | null {
  return basesPlugin(app)?.getRegistration?.("table") ?? null;
}

/**
 * Tira os nossos tipos da lista "Layout" das bases de notas. Eles seguem registrados: o Bases só
 * lista o que é enumerável, e uma base que já usa um deles continua abrindo.
 */
export function hideFromOtherBases(app: App, types: Iterable<string>): void {
  const all = basesPlugin(app)?.getRegistrations?.();
  if (all) for (const type of types) if (type in all) Object.defineProperty(all, type, { enumerable: false });
}

/**
 * Numa base de itens, o seletor só oferece as nossas visualizações, e a nova nasce como tabela de itens
 * (o Bases a criaria como tabela de notas). Devolve como desfazer.
 */
export function offerOnlyOurViews(app: App, c: NativeController, types: ReadonlySet<string>, table: string, orderFor: (type: string) => BasesPropertyId[], groupFor: (type: string) => Pick<ViewConfig, "groupBy" | "groupOrder">): () => void {
  const bases = basesPlugin(app);
  const menu = c.viewMenu?.toolbarItem?.menu;
  if (!bases?.getRegistrations || typeof menu?.show !== "function") return () => {};
  const list = () => Object.fromEntries([...types].flatMap((t) => [[t, bases.getRegistration?.(t)]]).filter(([, r]) => r)) as Record<string, BasesViewRegistration>;
  const own = Object.getOwnPropertyDescriptor(menu, "show");
  const show = menu.show.bind(menu);
  menu.show = (page) => {
    const form = page as ViewForm;
    // a mesma aba pode ter aberto uma base de notas depois: ali, o seletor é o do Bases
    const ours = c.query?.views.some((v) => types.has(v.type));
    if (ours && typeof form.renderForm === "function" && form.view) {
      const render = form.renderForm.bind(form);
      const added = !c.query?.views.includes(form.view);
      let order: BasesPropertyId[] | null = null;
      form.renderForm = (view, isNew) => {
        // chamado de novo a cada troca de layout, aí sem `isNew`: cada um começa com as suas propriedades
        if (added && (!order || view.order?.join() === order.join())) {
          order = orderFor(view.type);
          view.order = [...order];
          Object.assign(view, groupFor(view.type));
        }
        // o formulário lê a lista do plugin, sem dizer para qual base: vale só durante este desenho
        const before = Object.getOwnPropertyDescriptor(bases, "getRegistrations");
        bases.getRegistrations = list;
        try {
          render(view, isNew);
        } finally {
          if (before) Object.defineProperty(bases, "getRegistrations", before);
          else delete bases.getRegistrations;
        }
      };
      if (added) form.view.type = table;
      form.renderForm(form.view, added);
    }
    show(page);
  };
  return () => {
    if (own) Object.defineProperty(menu, "show", own);
    else Reflect.deleteProperty(menu, "show");
  };
}

const isFixed = (view: ViewConfig) => view.get(FIXED) === true;
const isHome = (view: ViewConfig) => isHubHome(view.type, view.get(FIXED));

/** A visualização aberta é o Início fixo do hub? */
export function atHubHome(c: NativeController): boolean {
  return !!c.query?.views.some((v) => v.name === c.viewName && isHome(v));
}

/** As visualizações da base, para desenhar as abas do hub. */
export function hubTabs(app: App, c: NativeController): { name: string; icon: string; fixed: boolean; plain: boolean }[] {
  const bases = basesPlugin(app);
  return (c.query?.views ?? []).map((v) => ({ name: v.name, icon: bases?.getRegistration?.(v.type)?.icon ?? "lucide-table", fixed: isFixed(v), plain: isHome(v) }));
}

/** Põe uma visualização criada pelo usuário antes de outra, ou no fim. */
export function moveView(c: NativeController, name: string, before: string | null): void {
  const { query } = c;
  const view = query?.views.find((v) => v.name === name);
  if (!query || !view) return;
  const others = query.views.filter((v) => v !== view);
  const at = others.findIndex((v) => v.name === before);
  others.splice(at < 0 ? others.length : at, 0, view);
  query.views.splice(0, Infinity, ...others);
  query.save();
}

/** Põe uma parte nossa no alto do popover da contagem, que fica aceso com `partial`. Falso se o Bases mudou por dentro. */
export function extendResults(c: NativeController, fill: (at: HTMLElement) => void, partial: () => boolean): boolean {
  const menu = c.resultsMenu;
  if (typeof menu?.createPage !== "function" || typeof menu.updateQuery !== "function" || !menu.toolbarItem?.button?.buttonEl) return false;
  const create = menu.createPage.bind(menu);
  menu.createPage = (host) => {
    const page = create(host);
    const display = page.display.bind(page);
    page.display = () => {
      display();
      const at = createDiv({ cls: "bases-toolbar-section" });
      page.containerEl.prepend(at);
      fill(at);
    };
    return page;
  };
  const update = menu.updateQuery.bind(menu);
  menu.updateQuery = (...args) => {
    update(...args);
    menu.toolbarItem.button.buttonEl.toggleClass("is-active", menu.isLimited || partial());
  };
  return true;
}

/** Com as abas no lugar do seletor, a lista de visualizações dele nunca aparece: voltar a ela fecha o popover. */
export function skipViewList(c: NativeController): void {
  const { menu } = c.viewMenu.toolbarItem;
  const back = menu.back.bind(menu);
  menu.back = () => {
    back();
    // duplicar volta à lista e abre outro formulário em seguida
    queueMicrotask(() => menu.pageStack.length === 1 && menu.setOpen(false));
  };
}

/** Abre a configuração da visualização atual, ou a de uma nova, presa a `at`. */
export function openViewForm(c: NativeController, at: HTMLElement, which: "current" | "new"): void {
  const { menu } = c.viewMenu.toolbarItem;
  if (menu._isOpen) {
    const same = menu.parentEl === at;
    menu.setOpen(false);
    if (same) return;
  }
  menu.parentEl = at;
  menu.setOpen(true);
  const list = c.viewMenu.selectPage;
  const view = c.query?.views.find((v) => v.name === c.viewName);
  if (which === "new") list?.addView();
  else if (view) list?.handleNext?.(view);
}

/** As abas foram redesenhadas com o formulário aberto: ele passa a acompanhar a aba nova. */
export function moveViewForm(c: NativeController, at: HTMLElement): void {
  const { menu } = c.viewMenu.toolbarItem;
  if (!menu._isOpen) return;
  menu.parentEl = at;
  at.addClass("has-active-menu");
}

/**
 * No seletor do hub, as visualizações fixas ficam em cima, no lugar delas e sem trocar de layout, duplicar
 * nem excluir. As criadas pelo usuário vêm depois da linha e só se reordenam entre si.
 */
export function pinFixedViews(c: NativeController): void {
  const menu = c.viewMenu?.toolbarItem?.menu;
  if (typeof menu?.show !== "function") return;
  const show = menu.show.bind(menu);
  menu.show = (page) => {
    const picker = page as ViewPicker;
    const form = page as ViewForm;
    if (typeof picker.renderSuggestion === "function" && picker.chooser) pinInPicker(picker);
    else if (form.view && form.formEl && typeof form.addActions === "function") {
      // nada a configurar: a seta do teclado e o botão direito também chegam aqui
      if (isHome(form.view)) return;
      if (isFixed(form.view)) {
        form.moreButton = null;
        // o campo do layout é o segundo, logo depois do nome
        form.formEl.children[1]?.remove();
      } else {
        const add = form.addActions.bind(form);
        form.addActions = (actions) => {
          add(actions);
          // "Definir como padrão" é ir para o topo da lista, que é das fixas
          actions.items = actions.items.filter((i) => !i.iconEl?.querySelector(".lucide-layers-2"));
        };
      }
    }
    show(page);
  };
}

function pinInPicker(picker: ViewPicker): void {
  const { chooser, queryController: c } = picker;
  const set = chooser.setSuggestions.bind(chooser);
  chooser.setSuggestions = (options) => {
    const fixed = options.filter((o) => o.config && isFixed(o.config));
    set([...fixed.map((o) => ({ ...o, group: "wi-fixed" })), ...options.filter((o) => !fixed.includes(o))]);
  };
  const render = picker.renderSuggestion;
  picker.renderSuggestion = (option, el) => {
    if (!option.config || !c.query) return render.call(picker, option, el);
    if (isFixed(option.config)) {
      render.call(picker, option, el);
      // o ícone é a alça de arrastar: a cópia vem sem ela
      const icon = el.querySelector(".bases-toolbar-menu-item-info-icon");
      icon?.replaceWith(icon.cloneNode(true));
      if (isHome(option.config)) el.querySelector(".bases-toolbar-menu-item-icon")?.remove();
      return;
    }
    // ao soltar, o Bases usa a posição dentro do grupo como se fosse a da lista inteira
    const { query } = c;
    const views = query.views.filter((v) => !isFixed(v));
    const save = () => {
      query.views.splice(0, Infinity, ...query.views.filter(isFixed), ...views);
      query.save();
    };
    const controller = Object.create(c, { query: { value: { views, save } } }) as NativeController;
    render.call(Object.create(picker, { queryController: { value: controller } }) as ViewPicker, option, el);
  };
}

interface PropertyInfo {
  name: string;
  widget: string;
}

interface PropertyManager {
  getAllProperties(): Record<string, PropertyInfo>;
  getPropertyInfo(name: string): PropertyInfo;
  getAssignedWidget(name: string): string | null;
}

/**
 * Filtro, ordem e colunas listam as propriedades que as notas do vault usam, e sugerem os valores delas.
 * Numa base de itens, passam a listar as dos itens (`types`) e a sugerir os valores deles. Devolve como desfazer.
 */
export function offerItemProperties(c: NativeController, types: Record<string, string>, values: (key: string) => string[]): () => void {
  const { app } = c;
  const manager = (app as App & { metadataTypeManager?: PropertyManager }).metadataTypeManager;
  if (typeof manager?.getAllProperties !== "function") return () => {};
  const infos: Record<string, PropertyInfo> = Object.fromEntries(Object.entries(types).map(([name, widget]) => [name, { name, widget }]));
  const byName = new Map(Object.entries(infos));
  const own = (name: string) => byName.get(name.toLowerCase());
  const metadataTypeManager = Object.create(manager) as PropertyManager;
  metadataTypeManager.getAllProperties = () => infos;
  metadataTypeManager.getPropertyInfo = (name) => own(name) ?? manager.getPropertyInfo(name);
  // o tipo que o usuário deu a uma propriedade das notas não vale para a do item com o mesmo nome
  metadataTypeManager.getAssignedWidget = (name) => own(name)?.widget ?? manager.getAssignedWidget(name);
  const metadataCache = Object.create(app.metadataCache) as App["metadataCache"] & { getFrontmatterPropertyValuesForKey(key: string): string[] };
  metadataCache.getFrontmatterPropertyValuesForKey = values;

  const use = (which: App) => {
    c.app = which;
    const editor = c.filterMenu?.filterEditor;
    if (!editor) return;
    editor.app = which;
    // as linhas do filtro guardam a lista com que foram criadas: sem isto, a base anterior deixaria a dela
    for (const section of editor.sections) section.root = null;
  };
  use(Object.create(app, { metadataTypeManager: { value: metadataTypeManager }, metadataCache: { value: metadataCache } }) as App);
  return () => use(app);
}

const TABLE_METHODS = [
  "updateVirtualDisplay", "getRowBaseHeight", "getRowHeightMult", "getEphemeralState", "createRenderer", "updateProperty",
  "clearSelectedCells", "createTransaction", "undoTransaction", "redoTransaction", "onTableCellContextmenu", "onTableSelectionStart", "onDataUpdated",
] as const;
const CONTROLLER_METHODS = ["requestNotifyView", "notifyView", "runQuery", "getProperties", "getSearchQuery", "getCurrentFile", "clearError", "update"] as const;

/** Nomes das partes internas que sumiram ou mudaram de forma. */
function missingInTable(table: NativeTable): string[] {
  const out: string[] = [];
  for (const m of TABLE_METHODS) if (typeof table[m] !== "function") out.push(`table.${m}`);
  for (const k of ["groups", "rows"] as const) if (!Array.isArray(table[k])) out.push(`table.${k}`);
  if (!Array.isArray(table.header?.cells)) out.push("table.header");
  if (typeof table.columnInfo !== "object") out.push("table.columnInfo");
  for (const k of ["scrollEl", "containerEl", "theadEl"] as const) if (!(table[k] instanceof HTMLElement)) out.push(`table.${k}`);
  return out;
}

export function missingInController(controller: NativeController): string[] {
  const out: string[] = [];
  for (const m of CONTROLLER_METHODS) if (typeof controller[m] !== "function") out.push(`controller.${m}`);
  if (!(controller.results instanceof Map)) out.push("controller.results");
  if (!(controller.errors instanceof Set)) out.push("controller.errors");
  if (typeof controller.queue?.stop !== "function") out.push("controller.queue");
  if (typeof controller.newItemMenu?.open !== "function") out.push("controller.newItemMenu");
  if (typeof BasesEntry !== "function") out.push("BasesEntry");
  return out;
}

/** Deixa inativos os botões que não mudam nada na visualização aberta. Valem também no menu único da barra estreita. */
export function disableButtons(c: NativeController, buttons: readonly BarButton[], why: string): () => void {
  const items = buttons.flatMap((b) => c[b]?.toolbarItem ?? []);
  for (const item of items) {
    item.setEnabled?.(false);
    item.containerEl.addClass("wi-bases-inert");
    item.containerEl.title = why;
  }
  return () => {
    for (const item of items) {
      item.setEnabled?.(true);
      item.containerEl.removeClass("wi-bases-inert");
      item.containerEl.removeAttribute("title");
    }
  };
}

interface NativeGroups {
  config: { groupBy?: { property?: string } | null };
  createGroupHeadingEl?(group: BasesEntryGroup): HTMLElement | null;
  isGroupCollapsed?(group: BasesEntryGroup): boolean;
  /** O que está recolhido em cada visualização; o Bases guarda. */
  queryController: { getGroupFolds?(): Set<string>; saveGroupFolds?(): void };
}

/** Propriedade do agrupamento, sem o prefixo; null = sem grupos. */
export function groupProperty(view: BasesView): string | null {
  return (view as unknown as NativeGroups).config.groupBy?.property?.replace(/^note\./, "") ?? null;
}

export function groupCollapsed(view: BasesView, group: BasesEntryGroup): boolean {
  return (view as unknown as NativeGroups).isGroupCollapsed?.(group) ?? false;
}

interface GroupingConfig {
  name: string;
  groupBy?: { property: string; direction: "ASC" | "DESC" } | null;
  /** Obsidian 1.14.3 ou mais novo. */
  groupOrder?: unknown[] | null;
  setGroupBy?(by: { property: string; direction: "ASC" | "DESC" }): void;
  setGroupOrder?(order: unknown[] | null): void;
}

const groupingOf = (view: BasesView) => view.config as unknown as GroupingConfig;

/** O que está escolhido no menu Group. */
export function savedGrouping(view: BasesView): { property: string | null; order: unknown[] | null; descending: boolean } {
  const { groupBy, groupOrder } = groupingOf(view);
  return { property: groupProperty(view), order: groupBy && groupOrder ? groupOrder : null, descending: groupBy?.direction === "DESC" };
}

/** O valor de todos os grupos, com os desmarcados; vazio quando o menu não está em ordem manual. */
function allGroups(view: BasesView): (string | null)[] {
  const c = view as unknown as { queryController: { getAllGroups?(): { key: unknown }[] } };
  return (c.queryController.getAllGroups?.() ?? []).map(({ key }) => (key instanceof NullValue ? null : String(key)));
}

/** Como gravar as colunas mostradas; undefined se este Obsidian não guarda essa escolha. */
export function setGrouping(view: BasesView): ((property: string, order: (string | null)[]) => void) | undefined {
  const config = groupingOf(view);
  if (typeof config.setGroupBy !== "function" || typeof config.setGroupOrder !== "function") return undefined;
  return (property, order) => {
    config.setGroupBy?.({ property: `note.${property}`, direction: config.groupBy?.direction ?? "ASC" });
    config.setGroupOrder?.(order);
  };
}

export function openGroupMenu(view: BasesView): (() => void) | undefined {
  const { groupMenu } = (view as unknown as { queryController: NativeController }).queryController;
  return typeof groupMenu?.open === "function" ? () => groupMenu.open?.() : undefined;
}

type GroupRow = { group: "rows" } | { group: "actions"; name: string };

/** Página do menu Group. */
interface GroupPage {
  containerEl: HTMLElement;
  display(): void;
  /** As linhas da lista: os valores e, no fim, "Add group" e "Hide all". */
  items?: GroupRow[];
  toggleAllItem?: GroupRow;
  showItems?(): void;
  /** O que foi digitado no "Add group". */
  addValue?(value: unknown): void;
  groupByRow?: { propertyCombobox?: { filterProperties?(test: (property: string) => boolean): void } } | null;
}

function groupMenuOf(view: BasesView): BarMenu | undefined {
  return (view as unknown as { queryController: NativeController }).queryController.groupMenu;
}

/**
 * O menu Group do quadro novo: só as propriedades de `allowed`, "Add group" que cria um status, e as faixas
 * no fim. `addStatus` devolve o nome da coluna. Devolve como desfazer: a barra é da base inteira.
 */
export function extendGroupMenu(view: BasesView, allowed: readonly string[], addStatus: (name: string) => string | null, fill: (at: HTMLElement) => void): () => void {
  const menu = groupMenuOf(view);
  if (typeof menu?.createPage !== "function") return () => {};
  const create = menu.createPage.bind(menu);
  menu.createPage = (host) => {
    const page = create(host);
    const at = createDiv({ cls: "bases-toolbar-section wi-group-lanes" });
    page.containerEl.append(at);
    page.containerEl.querySelector(".bases-groupby-container .bases-toolbar-section-header")?.setText("Colunas");

    const showItems = page.showItems?.bind(page);
    if (showItems)
      page.showItems = () => {
        const byStatus = (groupProperty(view) ?? "status") === "status";
        // projeto e tipo já estão todos na lista: não há valor a digitar
        page.items = page.items?.filter((i) => i.group === "rows" || i === page.toggleAllItem || byStatus);
        for (const i of page.items ?? []) if (i.group === "actions" && i !== page.toggleAllItem) i.name = "Novo status";
        showItems();
      };
    const addValue = page.addValue?.bind(page);
    if (addValue)
      page.addValue = (value) => {
        const name = addStatus(String(value));
        if (name) addValue(name);
      };

    const display = page.display.bind(page);
    page.display = () => {
      display();
      page.groupByRow?.propertyCombobox?.filterProperties?.((p) => allowed.includes(p.replace(/^note\./, "")));
      at.empty();
      fill(at);
    };
    return page;
  };
  return () => void Reflect.deleteProperty(menu, "createPage");
}

/** Mostra no menu Group, se aberto, o que mudou por fora dele. */
function redrawGroupMenu(view: BasesView): void {
  const pages = groupMenuOf(view)?.toolbarItem?.menu?.pageStack;
  (pages?.[pages.length - 1] as GroupPage | undefined)?.display?.();
}

/**
 * Acerta o que o menu Group deixa pela metade ao trocar a propriedade das colunas:
 * - sem propriedade (a lixeira), ou com uma fora de `allowed` (base salva antes), voltam os status;
 * - em ordem manual ele desmarca todas, e o quadro ficaria vazio: aqui todas voltam marcadas (`valuesOf`: as que existem sem itens);
 * - `onChange` recebe a anterior, para as faixas não ficarem iguais às colunas.
 * `before` e o que devolve identificam a visualização e a propriedade; desmarcar tudo à mão continua valendo.
 */
export function followColumns(view: BasesView, before: string, allowed: readonly string[], valuesOf: (property: string) => string[] | null, onChange: (from: string, to: string) => void): string {
  const config = groupingOf(view);
  const key = () => JSON.stringify([config.name, groupProperty(view) ?? "status"]);
  const [name, from] = before ? (JSON.parse(before) as [string, string]) : ["", ""];
  const property = groupProperty(view);
  const stray = property !== null && !allowed.includes(property);
  if (stray || (!property && name === config.name)) setGrouping(view)?.("status", valuesOf("status") ?? []);
  if (name !== config.name) return key();
  if (stray || !property) redrawGroupMenu(view);
  else if (key() === before) return before;
  else if (config.groupOrder?.length === 0) {
    const all = valuesOf(property) ?? allGroups(view);
    if (all.length) config.setGroupOrder?.(all);
  }
  const to = groupProperty(view) ?? "status";
  if (to !== from) onChange(from, to);
  redrawGroupMenu(view);
  return key();
}

/** Recolhe ou abre todos os grupos; quem chama redesenha. */
export function foldGroups(view: BasesView, collapse: boolean): void {
  const c = (view as unknown as NativeGroups).queryController;
  const { getGroupId } = view.constructor as unknown as { getGroupId?(group: BasesEntryGroup): string | null };
  const folds = c.getGroupFolds?.();
  if (!folds || !getGroupId) return;
  for (const g of view.data.groupedData) {
    const id = getGroupId(g);
    if (!id) continue;
    if (collapse) folds.add(id);
    else folds.delete(id);
  }
  c.saveGroupFolds?.();
}

/** O título de um grupo igual ao da tabela; clicar recolhe, e o Bases lembra. */
export function groupHeading(view: BasesView, group: BasesEntryGroup): HTMLElement {
  const heading = (view as unknown as NativeGroups).createGroupHeadingEl?.(group) ?? createDiv({ cls: "bases-group-heading", text: String(group.key) });
  // nome comprido aparece cortado
  heading.title = heading.querySelector(".bases-group-value")?.textContent ?? "";
  return heading;
}

/** Cópia do botão New da barra: ícone, texto e idioma são os do Bases. */
export function newButton(c: NativeController, parent: HTMLElement, run: () => void): void {
  const native = c.viewHeaderEl?.querySelector(".bases-toolbar-new-item-menu .text-icon-button");
  if (!(native instanceof HTMLElement)) {
    addButton(parent, run);
    return;
  }
  const b = native.cloneNode(true) as HTMLElement;
  b.removeClass("is-active", "has-active-menu");
  b.addClass("wi-bases-new");
  // não tira o foco da linha aberta: ela seria gravada e fechada antes do clique chegar
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", run);
  b.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    run();
  });
  parent.append(b);
}

/** Sem isto, a base de uma nota só não lembra a última visualização. */
export function canRememberView(c: NativeController): boolean {
  return (
    typeof c.selectView === "function" && typeof c.getQueryViewNames === "function" &&
    typeof c.events?.on === "function" && typeof c.events.off === "function" && c.viewHeaderEl instanceof HTMLElement
  );
}

/** A classe da tabela nativa, tirada de uma instância que nunca vai para a tela. */
export function nativeTableClass(factory: BasesViewFactory, controller: QueryController): NativeTableClass {
  const probe = factory(controller, createDiv()) as NativeTable;
  const missing = [...missingInTable(probe), ...missingInController(controller as NativeController)];
  if (missing.length) throw new Error(`esta versão do Obsidian mudou partes internas do Bases (${missing.join(", ")}).`);
  return probe.constructor as NativeTableClass;
}

/** Linha do Bases cujos valores vêm de `fields`, e não do frontmatter de um arquivo. */
export function makeEntry(ctx: QueryContext, app: App, file: TFile, fields: Fields, wi: RowInfo): ItemEntry {
  const Entry = BasesEntry as unknown as new (ctx: QueryContext, file: TFile) => ItemEntry;
  const entry = new Entry(ctx, file);
  const Note = entry.note.constructor as unknown as { fromFrontMatter(app: App, file: TFile, fm: Fields): object };
  entry.frontmatter = fields;
  entry.note = Note.fromFrontMatter(app, file, fields);
  entry.wi = wi;
  return entry;
}

export function basesEnabled(app: App): boolean {
  return !!basesHost(app)?.getPluginById("bases")?.enabled;
}

/** Liga o Bases como o botão das configurações faria; null se este Obsidian não o tem. */
export function enableBases(app: App): (() => Promise<void>) | null {
  const bases = basesHost(app)?.getPluginById("bases");
  if (typeof bases?.enable !== "function") return null;
  return async () => {
    await bases.enable?.(true);
    if (!bases.enabled) throw new Error("o Obsidian não permitiu.");
  };
}

/** Avisa quando o Bases é ligado ou desligado nas configurações. Devolve como parar. */
export function onBasesToggle(app: App, run: (enabled: boolean) => void): () => void {
  const host = basesHost(app);
  if (typeof host?.on !== "function" || typeof host.off !== "function") return () => {};
  let last = basesEnabled(app);
  const changed = () => {
    const now = basesEnabled(app);
    if (now !== last) run((last = now));
  };
  host.on("change", changed);
  return () => host.off?.("change", changed);
}

/** Uma aba nativa que nunca é aberta: o hub usa a tela dela (barra, seletor, busca) sem ter arquivo. */
export function borrowBaseTab(app: App, leaf: WorkspaceLeaf): NativeBaseTab {
  const { viewRegistry } = app as App & { viewRegistry?: { getViewCreatorByType?(type: string): ((leaf: WorkspaceLeaf) => View) | undefined } };
  const create = viewRegistry?.getViewCreatorByType?.("bases");
  if (!create) throw new Error("é preciso ligar o plugin nativo Bases (Obsidian 1.10 ou mais novo).");
  const tab = create(leaf) as NativeBaseTab;
  // toda view se põe na aba ao ser criada; esta sobraria embaixo da nossa
  tab.containerEl.detach();
  const missing: string[] = [];
  for (const m of ["setViewData", "saveQuery"] as const) if (typeof tab[m] !== "function") missing.push(`tab.${m}`);
  if (!(tab.contentEl instanceof HTMLElement)) missing.push("tab.contentEl");
  if (!tab.controller) missing.push("tab.controller");
  else {
    missing.push(...missingInController(tab.controller));
    for (const m of ["setQuery", "getEphemeralState", "setEphemeralState"] as const) if (typeof tab.controller[m] !== "function") missing.push(`controller.${m}`);
    if (!canRememberView(tab.controller)) missing.push("controller.selectView");
  }
  if (missing.length) throw new Error(`esta versão do Obsidian mudou partes internas do Bases (${missing.join(", ")}).`);
  tab.removeChild(tab.controller);
  return tab;
}

/** Controladores de Bases abertos (abas `.base`, hub e blocos dentro de notas). */
export function openControllers(app: App): NativeController[] {
  const out: NativeController[] = [];
  const visit = (c: Component & { _children?: Component[] }) => {
    if ("viewContainerEl" in c && "results" in c) out.push(c as unknown as NativeController);
    else for (const k of c._children ?? []) visit(k);
  };
  app.workspace.iterateAllLeaves((leaf) => visit(leaf.view));
  return out;
}
