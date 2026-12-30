// Painel lateral: a tela inicial com os projetos (item-home.ts) ou um item para editar. Acompanha as mudanças do store.
import { ItemView, parseYaml, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { iconOf, isFixed } from "../bases/hub-offline";
import { HubScreen } from "../bases/hub-screen";
import { HubTabs, type HubTab } from "../bases/hub-tabs";
import { savedBase } from "../bases/offline";
import { FIXED, hubBase, isHubHome } from "../bases/templates";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Item } from "../model/types";
import { pickNote, unlinkNote } from "../notes/link";
import { createNote, noteFile } from "../notes/promote";
import { ITEM_VIEW, addChildButtons, openNote, openPanel } from "../ui/actions";
import { renderItemFields } from "../ui/fields";
import { renderHome, type HomeState } from "./item-home";
import { renderInsights } from "./item-insights";
import { renderSummary, type SummaryState } from "./item-summary";
import { emptyState, menuButton, orphanMark, type MenuContext } from "./shared";

class ItemPanelBlock extends LiveBlock {
  itemId: string | null = null;

  constructor(el: HTMLElement, plugin: WorkItemsPlugin) {
    super(el, plugin, "", null);
  }

  private readonly menu: MenuContext = { plugin: this.plugin, config: { new_type: "task" } };

  private readonly summary: SummaryState = { closed: false, open: new Map() };

  readonly home: HomeState = { open: new Map(), closedShown: new Set(), draft: null };

  protected draw(el: HTMLElement): void {
    const { store } = this.plugin;
    if (!this.itemId) {
      renderHome(el, this.menu, formatDate(new Date()), this.home, () => this.render());
      return;
    }
    const item = store.get(this.itemId);
    if (!item) {
      emptyState(el, "Este item não existe mais.");
      return;
    }
    renderItemFields(el, item, this.plugin, this.drawing, {
      besideTitle: (row) => {
        orphanMark(row, store.index, item);
        menuButton(row, item, this.menu);
      },
      aboveDescription: (parent) => {
        const today = formatDate(new Date());
        renderInsights(parent, item, this.plugin, today);
        renderSummary(parent, item, this.menu, today, this.summary);
      },
    });

    const actions = el.createDiv({ cls: "wi-item-actions" });
    const has = !!item.note && !!noteFile(this.plugin, item);
    const button = (icon: string, text: string, run: (cur: Item) => void) => {
      const b = actions.createEl("button", { cls: "wi-add-child-btn" });
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), icon);
      b.createSpan({ text });
      b.addEventListener("click", () => {
        const cur = store.get(item.id);
        if (cur) run(cur);
      });
    };
    if (item.note) button("file-text", "Abrir nota", (i) => void openNote(this.plugin, i));
    else {
      button("file-plus", "Criar nota", (i) => void createNote(this.plugin, i));
      if (item.type === "project") button("link", "Vincular nota…", (i) => pickNote(this.plugin, i));
    }
    if (item.type === "project" && has) button("unlink", "Desvincular nota", (i) => void unlinkNote(this.plugin, i));
    addChildButtons(actions, this.plugin, item);
  }
}

/** A aba do que já estava no painel; nenhuma visualização tem nome vazio. */
const DETAILS = "";

export class ItemPanelView extends ItemView {
  private readonly path: HTMLElement;
  private readonly block: ItemPanelBlock;
  /** Num projeto: Detalhes e as visualizações do hub, só com o que é dele. */
  private readonly tabs: HubTabs;
  private readonly screenEl: HTMLElement;
  /** Montada na primeira visualização aberta. Continua montada nos outros itens: voltar ao projeto não perde o mês nem os recolhidos. */
  private screen: HubScreen | null = null;
  /** Projeto que a tela mostra. */
  private project: string | null = null;
  private views: { config: string; tabs: HubTab[] } | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(leaf);
    this.path = this.contentEl.createDiv();
    const body = this.contentEl.createDiv();
    this.block = new ItemPanelBlock(body, plugin);
    this.screenEl = this.contentEl.createDiv({ cls: "wi-panel-screen" });
    const edit = () => (this.screenEl.hasClass("wi-hidden") ? undefined : this.screen?.edit);
    this.tabs = new HubTabs(body, {
      select: (name) => this.openTab(name),
      get edit() {
        return edit();
      },
    });
  }

  getViewType(): string {
    return ITEM_VIEW;
  }
  getDisplayText(): string {
    return "Projetos";
  }
  override getIcon(): string {
    return "square-pen";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.addClass("wi-item-view");
    this.addChild(this.block);
    this.register(this.plugin.subscribe(() => this.draw()));
    void this.plugin.ready.then(() => this.draw());
  }

  /** As abas do projeto. O Início fica de fora: Detalhes já traz o resumo. */
  private hubViews(): HubTab[] {
    const config = this.plugin.hub?.config ?? hubBase();
    if (this.views?.config !== config)
      this.views = {
        config,
        tabs: savedBase(parseYaml(config))
          .views.map((v) => ({ name: v.name, icon: iconOf(v), fixed: isFixed(v), plain: isHubHome(v.type, v.options[FIXED]) }))
          .filter((t) => !t.plain),
      };
    return this.views.tabs;
  }

  private openTab(name: string): void {
    this.plugin.saveHub({ panel: name });
    if (name !== DETAILS) this.screen?.pick(name);
    this.draw();
    if (name === DETAILS) this.block.render();
  }

  /** O caminho, as abas e qual dos dois aparece embaixo. */
  private draw(): void {
    const { plugin, block } = this;
    const { store } = plugin;
    const item = block.itemId ? store.get(block.itemId) : undefined;
    const project = item?.type === "project" ? item : null;
    const views = project ? this.hubViews() : [];
    const active = views.find((t) => t.name === plugin.hub?.panel)?.name ?? DETAILS;

    this.path.empty();
    if (block.itemId) {
      const crumbs = this.path.createDiv({ cls: "wi-crumbs wi-panel-path" });
      const crumb = (text: string, id: string | null) => {
        if (id) crumbs.createSpan({ cls: "wi-crumb-sep", text: "/" });
        const link = crumbs.createEl("a", { cls: "wi-crumb", text, href: "#" });
        link.addEventListener("click", (e) => {
          e.preventDefault();
          void openPanel(plugin, id);
        });
      };
      crumb("Projetos", null);
      if (item) for (const a of store.index.pathOf(item.id).ancestors) crumb(a.title, a.id);
      // em Detalhes, o nome é o campo logo abaixo
      if (project && active !== DETAILS) {
        crumbs.createSpan({ cls: "wi-crumb-sep", text: "/" });
        crumbs.createSpan({ cls: "wi-panel-project", text: project.title });
      }
    }

    // o estilo da aba do Bases, com a altura toda para a visualização, é escolhido por este atributo
    this.containerEl.dataset.type = active === DETAILS ? ITEM_VIEW : "bases";
    block.containerEl.toggleClass("wi-hidden", active !== DETAILS);
    this.screenEl.toggleClass("wi-hidden", active === DETAILS);
    this.tabs.el.toggleClass("wi-hidden", !project);
    if (project && active !== DETAILS) this.showProject(project.id);
    if (project) {
      this.tabs.draw([{ name: DETAILS, label: "Detalhes", icon: "square-pen", fixed: true, plain: true }, ...views], active);
      if (active !== DETAILS && this.tabs.active) this.screen?.followForm(this.tabs.active);
    }
  }

  private showProject(id: string): void {
    const changed = this.project !== id;
    this.project = id;
    if (this.screen) {
      // outro projeto: as visualizações só refazem a lista quando avisadas
      if (changed) this.plugin.emitChange();
      return;
    }
    const { plugin } = this;
    this.screen = new HubScreen(plugin, this.screenEl, {
      leaf: this.leaf,
      inPanel: true,
      project: () => this.project,
      view: () => plugin.hub?.panel ?? DETAILS,
      // escondida, a tela não decide a aba
      save: (view, config) => plugin.saveHub({ ...(plugin.hub?.panel ? { panel: view } : {}), ...(config === undefined ? {} : { config }) }),
      changed: () => this.draw(),
    });
    this.addChild(this.screen);
  }

  /** Chamado pelo comando nativo de busca (Cmd+F). */
  showSearch(): void {
    if (!this.screenEl.hasClass("wi-hidden")) this.screen?.tab?.controller.searchMenu?.open();
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), item: this.block.itemId };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const id = (state as { item?: unknown } | null)?.item;
    const next = typeof id === "string" ? id : null;
    const changed = next !== this.block.itemId;
    this.block.itemId = next;
    if (changed) this.block.home.draft = null;
    this.draw();
    this.block.render();
    if (changed) this.contentEl.scrollTop = 0; // quem veio do fim da lista começa pelo título
    await super.setState(state, result);
  }
}
