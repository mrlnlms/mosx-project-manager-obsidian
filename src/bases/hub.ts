// Hub: a tela de uma base de itens numa aba própria, sem arquivo. A configuração fica nas configurações do plugin.
import { ItemView, parseYaml, stringifyYaml, type Menu, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { hubProject } from "./hub-scope";
import { HubScreen } from "./hub-screen";
import { ITEM_VIEW, openSide } from "../ui/actions";
import { StatusesModal } from "../ui/statuses";
import { ItemPage } from "../views/item-page";
import { ItemPanelView } from "../views/item-panel";
import { fillItemMenu } from "../views/shared";
import { atHubHome } from "./internals";
import type { WorkItemsSettings } from "../settings";
import { allValues, withColumn } from "./columns";
import { labelsOf } from "./source";
import { COLUMNS_TYPE, FIXED, hubBase, inHubOrder, withNewFixed, withOneBoard } from "./templates";

export const HUB_VIEW = "work-items-hub-base";
const HUB_TITLE = "Hub de projetos";

/** O que o hub lembra: o conteúdo que estaria no `.base` e a última visualização usada. */
export interface HubMemory {
  config: string;
  view: string;
  /** Ver `HubScope`. */
  project: string | null;
  /** Última aba usada no painel de um projeto; vazio = a primeira. */
  panel: string;
  /** O mesmo que `config`, para o painel: uma só para todos os projetos, e independente da do hub. */
  panelConfig: string;
}

export function hubMemory(raw: unknown): HubMemory | null {
  if (!raw || typeof raw !== "object") return null;
  const { config, view, project, panel, panelConfig } = raw as Record<string, unknown>;
  return typeof config === "string" && config.trim() ? { config: reordered(config), view: view === "Quadro novo" ? "Quadro" : typeof view === "string" ? view : "", project: typeof project === "string" ? project : null, panel: typeof panel === "string" ? panel : "",
    // salvo quando era uma só para os dois: o painel começa com uma cópia
    panelConfig: reordered(typeof panelConfig === "string" && panelConfig.trim() ? panelConfig : config) } : null;
}

function reordered(config: string): string {
  const base = parseYaml(config) as { views?: Record<string, unknown>[] } | null;
  if (!Array.isArray(base?.views)) return config;
  const fresh = parseYaml(hubBase()) as { views: Record<string, unknown>[] };
  const views = inHubOrder(withNewFixed(withOneBoard(base.views), fresh.views));
  return views.length === base.views.length && views.every((v, i) => v === base.views?.[i]) ? config : stringifyYaml({ ...base, views });
}

export class HubView extends ItemView {
  readonly screen: HubScreen;
  /** O item aberto no lugar das visualizações. */
  readonly page: ItemPage;
  private readonly main: HTMLElement;
  private readonly pageEl: HTMLElement;
  /** No cabeçalho, só na página de um projeto. */
  private treeButton: HTMLElement | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(leaf);
    this.navigation = true;
    this.main = this.contentEl.createDiv({ cls: "wi-hub-main" });
    this.pageEl = this.contentEl.createDiv({ cls: "wi-hub-page wi-hidden" });
    this.page = new ItemPage(this.pageEl, plugin, { leaf, home: "Hub", inPanel: false, open: (id) => void this.openItem(id), drawn: () => this.drawHeader() });
    this.screen = new HubScreen(plugin, this.main, {
      leaf,
      inPanel: false,
      project: () => hubProject(plugin),
      view: () => plugin.hub?.view ?? "",
      config: () => plugin.hub?.config ?? hubBase(),
      save: (view, config) => {
        plugin.saveHub(config === undefined ? { view } : { view, config });
        this.app.workspace.requestSaveLayout();
      },
    });
  }

  getViewType(): string {
    return HUB_VIEW;
  }
  getDisplayText(): string {
    const id = this.page.item;
    return (id && this.plugin.store.get(id)?.title) || HUB_TITLE;
  }

  /** O caminho e os botões do item no cabeçalho da aba, com os elementos do Obsidian; escondido o cabeçalho, valem os da página (CSS). */
  private drawHeader(): void {
    const { store } = this.plugin;
    const id = this.page.item;
    const { leaf, moreButton, titleEl, titleParentEl } = this as unknown as { leaf: { updateHeader?(): void }; moreButton?: { setMenuVersion?(version: string): void }; titleEl?: HTMLElement; titleParentEl?: HTMLElement };
    this.containerEl.toggleClass("wi-hub-crumbs", !!titleParentEl);
    leaf.updateHeader?.();
    titleEl?.setText(this.getDisplayText());
    // na barra nativa do celular, o menu "⋯" só é refeito quando isto muda
    moreButton?.setMenuVersion?.(id ?? "");
    const isProject = !!id && store.get(id)?.type === "project";
    if (!isProject) {
      this.treeButton?.remove();
      this.treeButton = null;
    } else this.treeButton ??= this.addAction("list-tree", "Mostrar o projeto no painel lateral", () => void openSide(this.plugin, null, this.page.item));
    if (!titleParentEl) return;
    titleParentEl.empty();
    if (!id) return;
    const crumb = (text: string, to: string | null) => {
      const el = titleParentEl.createSpan({ cls: "view-header-breadcrumb wi-hub-crumb", text, attr: { role: "link", tabindex: "0" } });
      el.addEventListener("click", () => void this.openItem(to));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") void this.openItem(to);
      });
      titleParentEl.createSpan({ cls: "view-header-breadcrumb-separator", text: "/" });
    };
    crumb(HUB_TITLE, null);
    if (store.get(id)) for (const a of store.index.pathOf(id).ancestors) crumb(a.title, a.id);
  }

  /** O "⋯" do cabeçalho: as ações do item aberto ou, sem ele, as do hub. */
  override onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    if (source !== "more-options") return;
    const { plugin } = this;
    const item = this.page.item && plugin.store.get(this.page.item);
    if (item) return fillItemMenu(menu, item, { plugin, config: { new_type: "task" } });
    menu.addItem((m) => m.setTitle("Abrir painel de projetos").setIcon("list-tree").onClick(() => void openSide(plugin, null)));
    menu.addItem((m) => m.setTitle("Gerenciar status…").setIcon("settings-2").onClick(() => new StatusesModal(plugin).open()));
  }

  override getIcon(): string {
    return "folder-kanban";
  }

  override async onOpen(): Promise<void> {
    // o estilo da aba do Bases é escolhido por este atributo
    this.containerEl.dataset.type = "bases";
    this.addChild(this.screen);
    this.addChild(this.page);
  }

  /** null volta às visualizações. */
  async openItem(id: string | null): Promise<void> {
    await this.leaf.setViewState({ type: HUB_VIEW, active: true, state: { ...this.getState(), item: id } });
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), viewName: this.screen.viewName || undefined, item: this.page.item };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const { viewName, item } = (state ?? {}) as { viewName?: unknown; item?: unknown };
    this.screen.select(viewName);
    const next = typeof item === "string" ? item : null;
    // as setas de voltar e avançar da aba passam pelos itens
    if (next !== this.page.item) result.history = true;
    this.main.toggleClass("wi-hidden", !!next);
    this.pageEl.toggleClass("wi-hidden", !next);
    this.page.show(next);
    for (const { view } of this.app.workspace.getLeavesOfType(ITEM_VIEW)) if (view instanceof ItemPanelView) view.page.block.markOpen();
  }

  override getEphemeralState(): Record<string, unknown> {
    return { ...super.getEphemeralState(), ...this.screen.tab?.controller.getEphemeralState() };
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    if (this.page.item) return;
    if ((state as { focus?: boolean } | null)?.focus) this.screen.tab?.controller.view?.focus?.();
    this.screen.tab?.controller.setEphemeralState(state);
  }

  /** Chamado pelo comando nativo de busca (Cmd+F). */
  showSearch(): void {
    if (this.page.item) return this.page.showSearch();
    const c = this.screen.tab?.controller;
    if (c && !atHubHome(c)) c.searchMenu?.open();
  }
}

/** Muda as visualizações guardadas do hub e do painel, inclusive nos que estão abertos. */
function editHub(plugin: WorkItemsPlugin, edit: (view: Record<string, unknown>) => void): void {
  const edited = (config = hubBase()) => {
    const base = parseYaml(config) as { views?: Record<string, unknown>[] } | null;
    if (!Array.isArray(base?.views)) return config;
    base.views.forEach(edit);
    return stringifyYaml(base);
  };
  plugin.saveHub({ config: edited(plugin.hub?.config), panelConfig: edited(plugin.hub?.panelConfig) });
  for (const screen of plugin.hubScreens) screen.reload();
}

/** Status novo: coluna do Quadro fixo, no lugar de sempre. */
export function addColumnToHub(plugin: WorkItemsPlugin, name: string): void {
  const known = allValues("status", labelsOf(plugin));
  editHub(plugin, (v) => {
    const by = (v.groupBy as { property?: unknown } | null | undefined)?.property;
    if (v[FIXED] === true && v.type === COLUMNS_TYPE && /^(note\.)?status$/.test(String(by)) && Array.isArray(v.groupOrder)) v.groupOrder = withColumn(v.groupOrder.map(String), name, known);
  });
}

/** Status excluído: sai das colunas guardadas, para não voltar em dobro se for criado de novo. */
export function dropColumnFromHub(plugin: WorkItemsPlugin, name: string): void {
  if (![plugin.hub?.config, plugin.hub?.panelConfig].some((c) => c?.includes(name))) return;
  editHub(plugin, (v) => {
    if (Array.isArray(v.groupOrder)) v.groupOrder = v.groupOrder.filter((s: unknown) => s !== name);
  });
}

/** Status com outro nome: colunas, recolhidos e filtros das visualizações do hub. */
export function renameInHub(plugin: WorkItemsPlugin, from: string, to: string): void {
  const inFilter = (f: unknown): unknown =>
    typeof f === "string" ? f.split(JSON.stringify(from)).join(JSON.stringify(to)) : Array.isArray(f) ? f.map(inFilter) : f && typeof f === "object" ? Object.fromEntries(Object.entries(f).map(([k, x]) => [k, inFilter(x)])) : f;
  editHub(plugin, (v) => {
    if (Array.isArray(v.groupOrder)) v.groupOrder = v.groupOrder.map((s: unknown) => (s === from ? to : s));
    if (Array.isArray(v.folded)) v.folded = v.folded.map((s: unknown) => (s === `status=${from}` ? `status=${to}` : s));
    if (v.filters) v.filters = inFilter(v.filters);
  });
}

/** Refaz os hubs abertos: o Bases foi ligado ou desligado, ou as visualizações mudaram de lugar. */
export function remountHubs(plugin: WorkItemsPlugin): void {
  for (const screen of plugin.hubScreens) screen.mount();
}

/** Troca as abas pelo seletor, ou o contrário. */
export async function setHubViews(plugin: WorkItemsPlugin, to: WorkItemsSettings["hubViews"]): Promise<void> {
  plugin.settings.hubViews = to;
  await plugin.saveSettings();
  remountHubs(plugin);
}

/** O hub usado por último. */
function hubLeaf({ app: { workspace } }: WorkItemsPlugin): WorkspaceLeaf | undefined {
  const leaves = workspace.getLeavesOfType(HUB_VIEW);
  return leaves.find((l) => l === workspace.getMostRecentLeaf()) ?? leaves[0];
}

/** O item aberto no hub usado por último. */
export function itemInHub(plugin: WorkItemsPlugin): string | null {
  const id = hubLeaf(plugin)?.getViewState().state?.item;
  return typeof id === "string" ? id : null;
}

/** Abre a página do item no hub, de onde quer que se esteja. */
export async function openInHub(plugin: WorkItemsPlugin, item: string): Promise<void> {
  const { workspace } = plugin.app;
  const open = hubLeaf(plugin);
  const leaf = open ?? workspace.getLeaf("tab");
  await leaf.setViewState({ type: HUB_VIEW, active: true, state: { ...open?.getViewState().state, item } });
  await workspace.revealLeaf(leaf);
}

export async function openHub(plugin: WorkItemsPlugin): Promise<void> {
  const { workspace } = plugin.app;
  const open = workspace.getLeavesOfType(HUB_VIEW)[0];
  const leaf = open ?? workspace.getLeaf("tab");
  if (!open) await leaf.setViewState({ type: HUB_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}
