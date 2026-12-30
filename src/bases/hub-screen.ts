// A tela do hub: as visualizações de uma base de itens, com a configuração nas configurações do plugin.
// Usada na aba do hub e no painel de um projeto, cada um com a sua configuração.
// Essa tela é do Bases, e o Obsidian não a carrega com ele desligado: aí entra `OfflineHub`, com a mesma aparência.
import { Component, Notice, TFile, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { OfflineHub, type OfflineReason } from "./hub-offline";
import { HubScopeBar } from "./hub-scope";
import { HubTabs, type HubTabsActions } from "./hub-tabs";
import { atHubHome, basesEnabled, borrowBaseTab, enableBases, extendResults, homeName, hubTabs, moveView, moveViewForm, openViewForm, pinFixedViews, skipViewList, type NativeBaseTab } from "./internals";
import { TYPES_KEY, hiddenTypes, savedTypes } from "./scope";
import { HOME_TYPE } from "./templates";

/** Onde a tela está. */
export interface HubHost {
  leaf: WorkspaceLeaf;
  /** No painel de um item: sem o botão Projeto, e as abas são as do painel. */
  inPanel: boolean;
  /** Ver `HubScope`. */
  project(): string | null;
  /** Última visualização usada ali. */
  view(): string;
  /** O conteúdo que estaria no `.base`. */
  config(): string;
  save(view: string, config?: string): void;
  /** Mudou a visualização aberta ou a lista delas. */
  changed?(): void;
}

export class HubScreen extends Component {
  /** null quando está sem o Bases. */
  tab: NativeBaseTab | null = null;
  offline: OfflineHub | null = null;
  private content: Component | null = null;
  /** null quando as visualizações estão no seletor, ou as abas são de quem a mostra. */
  private tabs: HubTabs | null = null;
  private scopeBar: HubScopeBar | null = null;

  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly el: HTMLElement,
    private readonly host: HubHost,
  ) {
    super();
  }

  override onload(): void {
    this.plugin.hubScreens.add(this);
    this.mount();
  }

  override onunload(): void {
    this.plugin.hubScreens.delete(this);
  }

  /** Monta de novo quando o Bases é ligado ou desligado com o hub aberto. */
  mount(): void {
    this.clear();
    try {
      if (basesEnabled(this.plugin.app)) this.mountBase(this.content = this.addChild(new Component()));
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
    this.el.empty();
  }

  private whyOff(): OfflineReason {
    const enable = enableBases(this.plugin.app);
    if (!enable) return { text: "Tabela, busca e filtros precisam do Bases (Obsidian 1.10 ou mais novo)." };
    return {
      text: "Tabela, busca e filtros precisam do Bases, que está desligado.",
      enable: () => void enable().catch((e) => new Notice(`Não foi possível ligar o Bases: ${e instanceof Error ? e.message : String(e)}`)),
    };
  }

  private mountOffline(reason: OfflineReason): void {
    this.content = this.offline = this.addChild(new OfflineHub(this.plugin, this.el, reason, this.host));
    this.host.changed?.();
  }

  private mountBase(content: Component): void {
    const tab = borrowBaseTab(this.plugin.app, this.host.leaf);
    const c = tab.controller;
    // só existe em memória: o Bases guarda os grupos recolhidos pelo caminho do arquivo
    const file = Object.create(TFile.prototype) as TFile;
    file.vault = this.plugin.app.vault;
    file.path = `work-items/${this.host.inPanel ? "panel" : "hub"}.base`;
    file.name = file.path.slice("work-items/".length);
    file.basename = file.name.slice(0, -".base".length);
    file.extension = "base";
    file.parent = null;
    tab.file = file;
    tab.saveQuery = (query) => {
      tab.query = query;
      c.setQuery(query);
      this.viewChanged();
      this.remember();
      for (const other of this.plugin.hubScreens) if (other !== this && other.host.inPanel === this.host.inPanel) other.reload();
    };
    pinFixedViews(c);
    this.tab = tab;
    this.el.append(...Array.from(tab.contentEl.childNodes));
    const asTabs = this.host.inPanel || this.plugin.settings.hubViews === "tabs";
    this.el.toggleClass("wi-hub-with-tabs", asTabs);
    if (asTabs) skipViewList(c);
    if (asTabs && !this.host.inPanel) this.tabs = new HubTabs(c.viewHeaderEl, { select: (name) => this.pick(name), edit: this.edit });
    const view = () => c.query?.views.find((v) => v.name === c.viewName);
    // no Início, os tipos e os status já são os cartões
    const hidden = () => (view()?.type === HOME_TYPE ? null : hiddenTypes(view()?.get(TYPES_KEY), view()?.type));
    c.hubScope = () => ({ project: this.host.project(), hidden: hidden() ?? new Set() });
    const count = c.viewHeaderEl.querySelector<HTMLElement>(".bases-toolbar-result-count");
    // os tipos ficam no popover da contagem do Bases
    const inResults = extendResults(c, (at) => this.scopeBar?.fillTypes(at), () => !!hidden()?.size);
    if (count) this.scopeBar = content.addChild(new HubScopeBar(this.plugin, (item, which) => (which === "project" && this.host.inPanel ? undefined : count.before(item)), { hidden, show: (types) => view()?.set(TYPES_KEY, savedTypes(types, view()?.type ?? "")) }, !inResults));
    c.hubBlocked = (blocked) => this.scopeBar?.warn(blocked);
    c.hubCounts = (counts) => this.scopeBar?.count(counts);
    content.addChild(c);
    this.reload();
    this.select(this.host.view());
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
    this.tab.setViewData(this.host.config(), false);
    const names = this.tab.controller.getQueryViewNames();
    // a visualização aberta aqui foi renomeada ou excluída na outra aba
    if (!names.includes(this.tab.controller.viewName)) this.select(names.find((n) => !this.host.inPanel || n !== homeName(this.tab?.controller)) ?? names[0]);
    this.viewChanged();
  }

  private viewChanged(): void {
    const c = this.tab?.controller;
    if (!c) return;
    this.scopeBar?.draw();
    const home = atHubHome(c);
    this.el.toggleClass("wi-hub-home", home);
    // a busca aberta em outra visualização continuaria valendo, sem o campo à vista
    if (home) c.searchMenu?.close();
    if (!this.tabs) return;
    this.tabs.draw(hubTabs(this.plugin.app, c), c.viewName);
    if (this.tabs.active) moveViewForm(c, this.tabs.active);
  }

  /** O recorte mudou: só esta tela refaz a lista. */
  refresh(): void {
    this.tab?.controller.hubReload?.();
    this.offline?.refresh();
  }

  /** O que as abas fazem além de trocar de visualização; ausente sem o Bases. */
  get edit(): HubTabsActions["edit"] {
    const c = this.tab?.controller;
    return c && {
      configure: (at) => openViewForm(c, at, "current"),
      add: (at) => openViewForm(c, at, "new"),
      move: (name, before) => moveView(c, name, before),
    };
  }

  /** A escolha numa aba: fecha a configuração que estiver aberta. */
  pick(name: string): void {
    if (name === this.viewName) return;
    this.tab?.controller.viewMenu.toolbarItem.menu.setOpen(false);
    this.select(name);
  }

  /** As abas de fora foram redesenhadas: a configuração aberta passa a acompanhar a nova. */
  followForm(at: HTMLElement): void {
    if (this.tab) moveViewForm(this.tab.controller, at);
  }

  get viewName(): string {
    return this.tab?.controller.viewName ?? this.offline?.viewName ?? "";
  }

  select(name: unknown): void {
    const c = this.tab?.controller;
    if (typeof name !== "string") return;
    this.offline?.select(name);
    if (c?.getQueryViewNames().includes(name)) c.selectView(name);
  }

  private remember(): void {
    const { query, controller } = this.tab ?? {};
    if (query && controller?.viewName) {
      this.host.save(controller.viewName, query.toString());
      this.host.changed?.();
    }
  }
}
