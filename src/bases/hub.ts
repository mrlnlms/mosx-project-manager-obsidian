// Hub: a tela de uma base de itens numa aba própria, sem arquivo. A configuração fica nas configurações do plugin.
// Essa tela é do Bases, e o Obsidian não a carrega com ele desligado: aí entra `OfflineHub`, com a mesma aparência.
import { Component, ItemView, Notice, TFile, parseYaml, stringifyYaml, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { OfflineHub, type OfflineReason } from "./hub-offline";
import { HubScopeBar, hubProject } from "./hub-scope";
import { HubTabs } from "./hub-tabs";
import { atHubHome, basesEnabled, borrowBaseTab, enableBases, extendResults, hubTabs, moveView, moveViewForm, openViewForm, pinFixedViews, skipViewList, type NativeBaseTab } from "./internals";
import type { WorkItemsSettings } from "../settings";
import { TYPES_KEY, hiddenTypes, savedTypes } from "./scope";
import { allValues, withColumn } from "./columns";
import { labelsOf } from "./source";
import { COLUMNS_TYPE, FIXED, HOME_TYPE, hubBase, inHubOrder, withNewFixed, withOneBoard } from "./templates";

export const HUB_VIEW = "work-items-hub-base";

/** O que o hub lembra: o conteúdo que estaria no `.base` e a última visualização usada. */
export interface HubMemory {
  config: string;
  view: string;
  /** Ver `HubScope`. */
  project: string | null;
}

export function hubMemory(raw: unknown): HubMemory | null {
  if (!raw || typeof raw !== "object") return null;
  const { config, view, project } = raw as Record<string, unknown>;
  return typeof config === "string" && config.trim() ? { config: reordered(config), view: view === "Quadro novo" ? "Quadro" : typeof view === "string" ? view : "", project: typeof project === "string" ? project : null } : null;
}

function reordered(config: string): string {
  const base = parseYaml(config) as { views?: Record<string, unknown>[] } | null;
  if (!Array.isArray(base?.views)) return config;
  const fresh = parseYaml(hubBase()) as { views: Record<string, unknown>[] };
  const views = inHubOrder(withNewFixed(withOneBoard(base.views), fresh.views));
  return views.length === base.views.length && views.every((v, i) => v === base.views?.[i]) ? config : stringifyYaml({ ...base, views });
}

export class HubView extends ItemView {
  /** null quando o hub está sem o Bases. */
  private tab: NativeBaseTab | null = null;
  private offline: OfflineHub | null = null;
  private content: Component | null = null;
  /** null quando as visualizações estão no seletor. */
  private tabs: HubTabs | null = null;
  private scopeBar: HubScopeBar | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(leaf);
    this.navigation = true;
  }

  getViewType(): string {
    return HUB_VIEW;
  }
  getDisplayText(): string {
    return "Hub de projetos";
  }
  override getIcon(): string {
    return "folder-kanban";
  }

  override async onOpen(): Promise<void> {
    this.mount();
  }

  /** Monta de novo quando o Bases é ligado ou desligado com o hub aberto. */
  mount(): void {
    this.clear();
    try {
      if (basesEnabled(this.app)) this.mountBase(this.content = this.addChild(new Component()));
      else this.mountOffline(this.whyOff());
    } catch (e) {
      console.error("[work-items]", e);
      this.clear();
      this.mountOffline({ text: `Tabela, busca e filtros indisponíveis: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  private clear(): void {
    if (this.content) this.removeChild(this.content);
    this.content = this.tab = this.offline = this.tabs = this.scopeBar = null;
    this.contentEl.empty();
    // o estilo da aba do Bases é escolhido por este atributo
    this.containerEl.dataset.type = "bases";
  }

  private whyOff(): OfflineReason {
    const enable = enableBases(this.app);
    if (!enable) return { text: "Tabela, busca e filtros precisam do Bases (Obsidian 1.10 ou mais novo)." };
    return {
      text: "Tabela, busca e filtros precisam do Bases, que está desligado.",
      enable: () => void enable().catch((e) => new Notice(`Não foi possível ligar o Bases: ${e instanceof Error ? e.message : String(e)}`)),
    };
  }

  private mountOffline(reason: OfflineReason): void {
    const remember = (view: string) => {
      this.plugin.saveHub({ view });
      this.app.workspace.requestSaveLayout();
    };
    this.content = this.offline = this.addChild(new OfflineHub(this.plugin, this.contentEl, reason, remember));
  }

  private mountBase(content: Component): void {
    const tab = borrowBaseTab(this.app, this.leaf);
    const c = tab.controller;
    // só existe em memória: o Bases guarda os grupos recolhidos pelo caminho do arquivo
    const file = Object.create(TFile.prototype) as TFile;
    file.vault = this.app.vault;
    file.path = "work-items/hub.base";
    file.name = "hub.base";
    file.basename = "hub";
    file.extension = "base";
    file.parent = null;
    tab.file = file;
    tab.saveQuery = (query) => {
      tab.query = query;
      c.setQuery(query);
      this.viewChanged();
      this.remember();
      for (const leaf of this.app.workspace.getLeavesOfType(HUB_VIEW)) if (leaf.view !== this && leaf.view instanceof HubView) leaf.view.reload();
    };
    pinFixedViews(c);
    this.tab = tab;
    this.contentEl.append(...Array.from(tab.contentEl.childNodes));
    const asTabs = this.plugin.settings.hubViews === "tabs";
    this.contentEl.toggleClass("wi-hub-with-tabs", asTabs);
    if (asTabs) {
      skipViewList(c);
      this.tabs = new HubTabs(c.viewHeaderEl, {
        select: (name) => {
          if (name === c.viewName) return;
          c.viewMenu.toolbarItem.menu.setOpen(false);
          c.selectView(name);
        },
        edit: {
          configure: (at) => openViewForm(c, at, "current"),
          add: (at) => openViewForm(c, at, "new"),
          move: (name, before) => moveView(c, name, before),
        },
      });
    }
    const view = () => c.query?.views.find((v) => v.name === c.viewName);
    // no Início, os tipos e os status já são os cartões
    const hidden = () => (view()?.type === HOME_TYPE ? null : hiddenTypes(view()?.get(TYPES_KEY), view()?.type));
    c.hubScope = () => ({ project: hubProject(this.plugin), hidden: hidden() ?? new Set() });
    const count = c.viewHeaderEl.querySelector<HTMLElement>(".bases-toolbar-result-count");
    // os tipos ficam no popover da contagem do Bases
    const inResults = extendResults(c, (at) => this.scopeBar?.fillTypes(at), () => !!hidden()?.size);
    if (count) this.scopeBar = content.addChild(new HubScopeBar(this.plugin, (item) => count.before(item), { hidden, show: (types) => view()?.set(TYPES_KEY, savedTypes(types, view()?.type ?? "")) }, !inResults));
    c.hubBlocked = (blocked) => this.scopeBar?.warn(blocked);
    c.hubCounts = (counts) => this.scopeBar?.count(counts);
    content.addChild(c);
    this.reload();
    this.select(this.plugin.hub?.view);
    this.viewChanged();
    let shown = "";
    const remember = () => {
      this.viewChanged();
      this.remember();
      // entre duas do mesmo tipo e com o mesmo filtro, o Bases não refaz a consulta
      const now = [...(hidden() ?? [])].join();
      if (now !== shown) this.plugin.emitChange();
      shown = now;
    };
    c.events.on("view-changed", remember);
    content.register(() => c.events.off("view-changed", remember));
  }

  /** Relê a configuração guardada (outra aba do hub pode tê-la mudado). */
  reload(): void {
    if (!this.tab) return;
    this.tab.setViewData(this.plugin.hub?.config ?? hubBase(), false);
    const names = this.tab.controller.getQueryViewNames();
    // a visualização aberta aqui foi renomeada ou excluída na outra aba
    if (!names.includes(this.tab.controller.viewName)) this.select(names[0]);
    this.viewChanged();
  }

  private viewChanged(): void {
    const c = this.tab?.controller;
    if (!c) return;
    this.scopeBar?.draw();
    const home = atHubHome(c);
    this.contentEl.toggleClass("wi-hub-home", home);
    // a busca aberta em outra visualização continuaria valendo, sem o campo à vista
    if (home) c.searchMenu?.close();
    if (!this.tabs) return;
    this.tabs.draw(hubTabs(this.app, c), c.viewName);
    if (this.tabs.active) moveViewForm(c, this.tabs.active);
  }

  private select(name: unknown): void {
    const c = this.tab?.controller;
    if (typeof name !== "string") return;
    this.offline?.select(name);
    if (c?.getQueryViewNames().includes(name)) c.selectView(name);
  }

  private remember(): void {
    const { query, controller } = this.tab ?? {};
    if (query && controller?.viewName) this.plugin.saveHub({ config: query.toString(), view: controller.viewName });
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), viewName: this.tab?.controller.viewName ?? this.offline?.viewName };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    this.select((state as { viewName?: unknown } | null)?.viewName);
  }

  override getEphemeralState(): Record<string, unknown> {
    return { ...super.getEphemeralState(), ...this.tab?.controller.getEphemeralState() };
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    if ((state as { focus?: boolean } | null)?.focus) this.tab?.controller.view?.focus?.();
    this.tab?.controller.setEphemeralState(state);
  }

  /** Chamado pelo comando nativo de busca (Cmd+F). */
  showSearch(): void {
    const c = this.tab?.controller;
    if (c && !atHubHome(c)) c.searchMenu?.open();
  }
}

/** Muda as visualizações guardadas do hub, inclusive nos que estão abertos. */
function editHub(plugin: WorkItemsPlugin, edit: (view: Record<string, unknown>) => void): void {
  const base = parseYaml(plugin.hub?.config ?? hubBase()) as { views?: Record<string, unknown>[] } | null;
  if (!Array.isArray(base?.views)) return;
  base.views.forEach(edit);
  plugin.saveHub({ config: stringifyYaml(base) });
  for (const leaf of plugin.app.workspace.getLeavesOfType(HUB_VIEW)) if (leaf.view instanceof HubView) leaf.view.reload();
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
  if (!plugin.hub?.config.includes(name)) return;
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
  for (const leaf of plugin.app.workspace.getLeavesOfType(HUB_VIEW)) if (leaf.view instanceof HubView) leaf.view.mount();
}

/** Troca as abas pelo seletor, ou o contrário. */
export async function setHubViews(plugin: WorkItemsPlugin, to: WorkItemsSettings["hubViews"]): Promise<void> {
  plugin.settings.hubViews = to;
  await plugin.saveSettings();
  remountHubs(plugin);
}

export async function openHub(plugin: WorkItemsPlugin): Promise<void> {
  const { workspace } = plugin.app;
  const open = workspace.getLeavesOfType(HUB_VIEW)[0];
  const leaf = open ?? workspace.getLeaf("tab");
  if (!open) await leaf.setViewState({ type: HUB_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}
