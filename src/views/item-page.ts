// A página de um item, com os campos e as visualizações do que há dentro. Fica no painel lateral, que sem item mostra a tela inicial (item-home.ts), ou no hub.
import { Component, parseYaml, setIcon, type WorkspaceLeaf } from "obsidian";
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
import { openNote } from "../ui/actions";
import { renderItemFields } from "../ui/fields";
import { renderHome, type HomeState } from "./item-home";
import { renderInsights } from "./item-insights";
import { foldable, renderSummary, type Fold, type SummaryState } from "./item-summary";
import { emptyState, fmtRange, menuButton, orphanMark, statusLabel, type MenuContext } from "./shared";

/** O editor da descrição, ao se medir no primeiro quadro, mexe na rolagem da página: a posição é posta de novo depois dele. */
function scrollTo(page: HTMLElement, top: number): void {
  page.scrollTop = top;
  page.win.requestAnimationFrame(() => (page.scrollTop = top));
}

class ItemBlock extends LiveBlock {
  itemId: string | null = null;

  constructor(
    el: HTMLElement,
    plugin: WorkItemsPlugin,
    private readonly inPanel: boolean,
  ) {
    super(el, plugin, "", null);
  }

  private readonly menu: MenuContext = { plugin: this.plugin, config: { new_type: "task" } };

  /** Partes recolhidas: continuam assim nos outros itens e ao reabrir o Obsidian. */
  private readonly fold = (part: string): Fold => {
    const { app } = this.plugin;
    const key = `work-items-panel-closed-${part}`;
    const fold: Fold = { closed: app.loadLocalStorage(key) === true, changed: () => app.saveLocalStorage(key, fold.closed || null) };
    return fold;
  };
  private readonly props = this.fold("props");
  private readonly insights = this.fold("insights");
  private readonly summary: SummaryState = Object.assign(this.fold("items"), { open: new Map<string, boolean>() });

  /** No hub, as três partes da primeira linha abrem e recolhem juntas. */
  private readonly row: SummaryState = Object.assign(this.fold("row"), { open: this.summary.open, together: [] });

  readonly home: HomeState = { open: new Map(), closedShown: new Set(), draft: null };

  override render(): void {
    const page = this.containerEl.parentElement;
    const top = page?.scrollTop ?? 0;
    super.render();
    if (page) scrollTo(page, top);
  }

  protected draw(el: HTMLElement): void {
    const { store } = this.plugin;
    if (!this.itemId) {
      if (!this.inPanel) return;
      renderHome(el, this.menu, formatDate(new Date()), this.home, () => this.render());
      return;
    }
    const item = store.get(this.itemId);
    if (!item) {
      emptyState(el, "Este item não existe mais.");
      return;
    }
    const { inPanel, row } = this;
    row.together = [];
    let line = el;
    /** No hub, o lugar da parte na linha; vazia, não ocupa espaço. */
    const place = (parent: HTMLElement, part: string) => (inPanel ? parent : line.createDiv({ cls: "wi-page-part", attr: { "data-wi-scroll": `${part}:${item.id}` } }));
    renderItemFields(el, item, this.plugin, this.drawing, {
      besideTitle: (row) => {
        orphanMark(row, store.index, item);
        menuButton(row, item, this.menu);
      },
      props: (parent) => {
        if (!inPanel) line = parent.createDiv({ cls: "wi-page-row" });
        const { head, body } = foldable(place(parent, "props"), "Propriedades", inPanel ? this.props : row);
        // o que mais se procura continua à vista com a parte recolhida
        head.createSpan({ cls: "tree-item-flair wi-fold-brief", text: [statusLabel(item.status), fmtRange(item)].filter(Boolean).join(" · ") });
        return body;
      },
      aboveDescription: (parent) => {
        const today = formatDate(new Date());
        const reading = () => renderInsights(place(parent, "insights"), item, this.plugin, today, inPanel ? this.insights : row, inPanel);
        if (inPanel) reading();
        renderSummary(place(parent, "items"), item, this.menu, today, inPanel ? this.summary : row);
        if (inPanel) return;
        reading();
        this.noteHead(parent, item);
      },
    });

    if (inPanel) {
      const actions = el.createDiv({ cls: "wi-item-actions" });
      this.noteActions(item, (icon, text, run) => {
        const b = actions.createEl("button", { cls: "wi-add-child-btn" });
        setIcon(b.createSpan({ cls: "wi-btn-icon" }), icon);
        b.createSpan({ text });
        b.addEventListener("click", run);
      });
    }
  }

  /** O alto da descrição no hub: uma aba como as das visualizações, que ficam embaixo dela, com os botões da nota na mesma linha. */
  private noteHead(parent: HTMLElement, item: Item): void {
    const box = parent.createDiv({ cls: "wi-hub-tabs wi-note-head" });
    const tab = box.createDiv({ cls: "wi-hub-tab is-active wi-note-tab", attr: { role: "heading", "aria-level": "2" } });
    setIcon(tab.createSpan({ cls: "wi-btn-icon" }), "notebook-pen");
    tab.createSpan({ text: "Notas" });
    const bar = box.createDiv({ cls: "wi-note-actions" });
    this.noteActions(item, (icon, text, run) => {
      const b = bar.createDiv({ cls: "text-icon-button tappable", attr: { role: "button", tabindex: "0" } });
      setIcon(b.createSpan({ cls: "text-button-icon" }), icon);
      b.createSpan({ cls: "text-button-label", text });
      b.addEventListener("click", run);
      b.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        run();
      });
    });
  }

  /** O que dá para fazer com a nota do item. */
  private noteActions(item: Item, add: (icon: string, text: string, run: () => void) => void): void {
    const { plugin } = this;
    const button = (icon: string, text: string, run: (cur: Item) => void) =>
      add(icon, text, () => {
        const cur = plugin.store.get(item.id);
        if (cur) run(cur);
      });
    if (item.note) button("file-text", "Abrir nota", (i) => void openNote(plugin, i));
    else {
      button("file-plus", "Criar nota", (i) => void createNote(plugin, i));
      if (item.type === "project") button("link", "Vincular nota…", (i) => pickNote(plugin, i));
    }
    if (item.type === "project" && item.note && noteFile(plugin, item)) button("unlink", "Desvincular nota", (i) => void unlinkNote(plugin, i));
  }
}

/** Onde a página está. */
export interface PageHost {
  leaf: WorkspaceLeaf;
  /** O começo do caminho, para onde se volta sem item. */
  home: string;
  /** Estreita: uma parte embaixo da outra e, sem item, a tela inicial. No hub, as partes ficam lado a lado. */
  inPanel: boolean;
  open(id: string | null): void;
  /** Redesenhada, com ou sem um item. */
  drawn?(item: boolean): void;
}

export class ItemPage extends Component {
  private readonly path: HTMLElement;
  readonly block: ItemBlock;
  /** Embaixo dos campos: as visualizações do hub, só com o que está dentro do item. */
  private readonly tabs: HubTabs;
  private readonly screenEl: HTMLElement;
  /** Montada no primeiro item aberto e reaproveitada nos outros. */
  screen: HubScreen | null = null;
  /** Item cujo conteúdo a tela mostra. */
  private root: string | null = null;
  /** Onde a página de cada item estava ao sair dela: quem abre um item de dentro volta para o mesmo ponto. */
  private readonly left = new Map<string, number>();
  private views: { config: string; tabs: HubTab[] } | null = null;

  /** A aba desta página: outra aberta ao mesmo tempo pode estar em outra. */
  private tab: string | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly plugin: WorkItemsPlugin,
    private readonly host: PageHost,
  ) {
    super();
    el.addClass("wi-item-view");
    this.path = el.createDiv();
    const body = el.createDiv();
    this.block = new ItemBlock(body, plugin, host.inPanel);
    this.screenEl = el.createDiv({ cls: "wi-panel-screen" });
    const edit = () => this.screen?.edit;
    this.tabs = new HubTabs(this.screenEl, {
      select: (name) => this.openTab(name),
      get edit() {
        return edit();
      },
    });
  }

  override onload(): void {
    this.addChild(this.block);
    this.register(this.plugin.subscribe(() => this.draw()));
    void this.plugin.ready.then(() => this.draw());
  }

  get item(): string | null {
    return this.block.itemId;
  }

  show(next: string | null): void {
    const { itemId } = this.block;
    const changed = next !== itemId;
    if (changed && itemId) this.left.set(itemId, this.el.scrollTop);
    this.block.itemId = next;
    if (changed) this.block.home.draft = null;
    this.draw();
    this.block.render();
    // só quem volta de um item de dentro; os outros começam pelo título
    const back = itemId && next && this.plugin.store.index.isDescendant(itemId, next);
    if (changed) scrollTo(this.el, back ? (this.left.get(next) ?? 0) : 0);
  }

  /** As abas. O Início fica de fora: o resumo já está acima. */
  private hubViews(): HubTab[] {
    const config = this.config;
    if (this.views?.config !== config)
      this.views = {
        config,
        tabs: savedBase(parseYaml(config))
          .views.map((v) => ({ name: v.name, icon: iconOf(v), fixed: isFixed(v), plain: isHubHome(v.type, v.options[FIXED]) }))
          .filter((t) => !t.plain),
      };
    return this.views.tabs;
  }

  private get config(): string {
    return this.plugin.hub?.panelConfig ?? hubBase();
  }

  openTab(name: string): void {
    this.tab = name;
    this.plugin.saveHub({ panel: name });
    this.screen?.pick(name);
    this.draw();
  }

  /** A aba aberta; de início, a última usada em qualquer página, ou a primeira. */
  private get active(): string {
    const views = this.hubViews();
    return (views.find((t) => t.name === (this.tab ?? this.plugin.hub?.panel)) ?? views[0])?.name ?? "";
  }

  /** O caminho e as visualizações, que a tela inicial não tem. */
  private draw(): void {
    const { plugin, block } = this;
    const { store } = plugin;
    const item = block.itemId ? store.get(block.itemId) : undefined;

    this.path.empty();
    if (block.itemId) {
      const crumbs = this.path.createDiv({ cls: "wi-crumbs wi-panel-path" });
      const crumb = (text: string, id: string | null) => {
        if (id) crumbs.createSpan({ cls: "wi-crumb-sep", text: "/" });
        const link = crumbs.createEl("a", { cls: "wi-crumb", text, href: "#" });
        link.addEventListener("click", (e) => {
          e.preventDefault();
          this.host.open(id);
        });
      };
      crumb(this.host.home, null);
      if (item) for (const a of store.index.pathOf(item.id).ancestors) crumb(a.title, a.id);
    }

    this.host.drawn?.(!!item);
    this.screenEl.toggleClass("wi-hidden", !item);
    this.tabs.el.toggleClass("wi-hidden", !item);
    if (!item) return;
    this.showInside(item.id);
    this.tabs.draw(this.hubViews(), this.active);
    if (this.tabs.active) this.screen?.followForm(this.tabs.active);
  }

  private showInside(id: string): void {
    const changed = this.root !== id;
    this.root = id;
    if (this.screen) {
      if (changed) this.screen.refresh();
      return;
    }
    const { plugin } = this;
    this.screen = new HubScreen(plugin, this.screenEl, {
      leaf: this.host.leaf,
      inPanel: true,
      project: () => this.root,
      view: () => this.active,
      config: () => this.config,
      save: (view, config) => {
        this.tab = view;
        plugin.saveHub(config === undefined ? { panel: view } : { panel: view, panelConfig: config });
      },
      changed: () => this.draw(),
    });
    this.addChild(this.screen);
  }

  /** Abre a busca da visualização à vista. */
  showSearch(): void {
    if (!this.screenEl.hasClass("wi-hidden")) this.screen?.tab?.controller.searchMenu?.open();
  }
}
