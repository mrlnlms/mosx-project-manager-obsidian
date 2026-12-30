// Hub: a tela de uma base de itens numa aba própria, sem arquivo. A configuração fica nas configurações do plugin.
import { ItemView, parseYaml, stringifyYaml, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { hubProject } from "./hub-scope";
import { HubScreen } from "./hub-screen";
import { atHubHome } from "./internals";
import type { WorkItemsSettings } from "../settings";
import { allValues, withColumn } from "./columns";
import { labelsOf } from "./source";
import { COLUMNS_TYPE, FIXED, hubBase, inHubOrder, withNewFixed, withOneBoard } from "./templates";

export const HUB_VIEW = "work-items-hub-base";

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

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(leaf);
    this.navigation = true;
    this.screen = new HubScreen(plugin, this.contentEl, {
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
    return "Hub de projetos";
  }
  override getIcon(): string {
    return "folder-kanban";
  }

  override async onOpen(): Promise<void> {
    // o estilo da aba do Bases é escolhido por este atributo
    this.containerEl.dataset.type = "bases";
    this.addChild(this.screen);
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), viewName: this.screen.viewName || undefined };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    this.screen.select((state as { viewName?: unknown } | null)?.viewName);
  }

  override getEphemeralState(): Record<string, unknown> {
    return { ...super.getEphemeralState(), ...this.screen.tab?.controller.getEphemeralState() };
  }

  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    if ((state as { focus?: boolean } | null)?.focus) this.screen.tab?.controller.view?.focus?.();
    this.screen.tab?.controller.setEphemeralState(state);
  }

  /** Chamado pelo comando nativo de busca (Cmd+F). */
  showSearch(): void {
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

export async function openHub(plugin: WorkItemsPlugin): Promise<void> {
  const { workspace } = plugin.app;
  const open = workspace.getLeavesOfType(HUB_VIEW)[0];
  const leaf = open ?? workspace.getLeaf("tab");
  if (!open) await leaf.setViewState({ type: HUB_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}
