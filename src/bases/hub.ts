// Hub: a tela de uma base de itens numa aba própria, sem arquivo. A configuração fica nas configurações do plugin.
// Essa tela é do Bases, e o Obsidian não a carrega com ele desligado: aí entra `OfflineHub`, com a mesma aparência.
import { Component, ItemView, Notice, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { OfflineHub, type OfflineReason } from "./hub-offline";
import { basesEnabled, borrowBaseTab, enableBases, type NativeBaseTab } from "./internals";
import { newBase } from "./templates";

export const HUB_VIEW = "work-items-hub-base";

/** O que o hub lembra: o conteúdo que estaria no `.base` e a última visualização usada. */
export interface HubMemory {
  config: string;
  view: string;
}

export function hubMemory(raw: unknown): HubMemory | null {
  if (!raw || typeof raw !== "object") return null;
  const { config, view } = raw as Record<string, unknown>;
  return typeof config === "string" && config.trim() ? { config, view: typeof view === "string" ? view : "" } : null;
}

export class HubView extends ItemView {
  /** null quando o hub está sem o Bases. */
  private tab: NativeBaseTab | null = null;
  private offline: OfflineHub | null = null;
  private content: Component | null = null;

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
    this.content = this.tab = this.offline = null;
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
      this.plugin.saveHub({ config: this.plugin.hub?.config ?? newBase(), view });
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
      this.remember();
      for (const leaf of this.app.workspace.getLeavesOfType(HUB_VIEW)) if (leaf.view !== this && leaf.view instanceof HubView) leaf.view.reload();
    };
    this.tab = tab;
    this.contentEl.append(...Array.from(tab.contentEl.childNodes));
    content.addChild(c);
    this.reload();
    this.select(this.plugin.hub?.view);
    const remember = () => this.remember();
    c.events.on("view-changed", remember);
    content.register(() => c.events.off("view-changed", remember));
  }

  /** Relê a configuração guardada (outra aba do hub pode tê-la mudado). */
  reload(): void {
    if (!this.tab) return;
    this.tab.setViewData(this.plugin.hub?.config ?? newBase(), false);
    const names = this.tab.controller.getQueryViewNames();
    // a visualização aberta aqui foi renomeada ou excluída na outra aba
    if (!names.includes(this.tab.controller.viewName)) this.select(names[0]);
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
    this.tab?.controller.searchMenu?.open();
  }
}

export async function openHub(plugin: WorkItemsPlugin): Promise<void> {
  const { workspace } = plugin.app;
  const open = workspace.getLeavesOfType(HUB_VIEW)[0];
  const leaf = open ?? workspace.getLeaf("tab");
  if (!open) await leaf.setViewState({ type: HUB_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}
