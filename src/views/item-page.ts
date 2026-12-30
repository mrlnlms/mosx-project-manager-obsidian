// A página de um item, com os campos e as visualizações do que há dentro. Fica no painel lateral, que sem item mostra a tela inicial (item-home.ts), ou no hub.
import { Component, parseYaml, setIcon, type App, type EventRef, type WorkspaceLeaf } from "obsidian";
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
import { noticesProperty, renderInsights } from "./item-insights";
import { renderSummary, type Fold, type SummaryState } from "./item-summary";
import { emptyState, fmtRange, menuButton, orphanMark, statusLabel, type MenuContext } from "./shared";

/** O editor da descrição, ao se medir no primeiro quadro, mexe na rolagem da página: a posição é posta de novo depois dele. */
function scrollTo(page: HTMLElement, top: number): void {
  page.scrollTop = top;
  page.win.requestAnimationFrame(() => (page.scrollTop = top));
}

/** Partes recolhidas: continuam assim nos outros itens e ao reabrir o Obsidian. */
function savedFold(app: App, part: string): Fold {
  const key = `work-items-panel-closed-${part}`;
  const fold: Fold = { closed: app.loadLocalStorage(key) === true, changed: () => app.saveLocalStorage(key, fold.closed || null) };
  return fold;
}

/** Clique, Enter ou espaço em `head` recolhe ou abre; `show` é chamado a cada mudança. */
function folds(head: HTMLElement, arrow: HTMLElement, state: Fold, show: (closed: boolean) => void): void {
  const draw = () => {
    for (const el of [head, arrow]) el.toggleClass("is-collapsed", state.closed);
    head.setAttr("aria-expanded", String(!state.closed));
  };
  const toggle = () => {
    state.closed = !state.closed;
    state.changed?.();
    draw();
    show(state.closed);
  };
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    toggle();
  });
  draw();
}

/** Título de uma parte da página, como o das propriedades de uma nota. `brief` só fica à vista com ela recolhida. */
function foldHead(parent: HTMLElement, title: string, state: Fold, show: (closed: boolean) => void): { head: HTMLElement; brief: HTMLElement } {
  const head = parent.createDiv({ cls: "metadata-properties-heading", attr: { role: "button", tabindex: "0", "data-wi-key": `fold:${title}` } });
  const arrow = head.createDiv({ cls: "collapse-indicator collapse-icon" });
  setIcon(arrow, "right-triangle");
  head.createDiv({ cls: "metadata-properties-title", text: title });
  const brief = head.createSpan({ cls: "wi-props-brief" });
  folds(head, arrow, state, show);
  return { head, brief };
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

  private readonly fold = (part: string): Fold => savedFold(this.plugin.app, part);
  private readonly props = this.fold(this.inPanel ? "props" : "row");
  private readonly insights = this.fold("insights");
  private readonly notes = this.fold("notes");
  private readonly summary: SummaryState = Object.assign(this.fold("items"), { open: new Map<string, boolean>() });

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
    const { inPanel } = this;
    const notices = inPanel ? null : noticesProperty(item, this.plugin, formatDate(new Date()));
    renderItemFields(el, item, this.plugin, this.drawing, {
      besideTitle: (row) => {
        if (!inPanel) row.querySelector(".wi-item-title")?.addClass("inline-title");
        orphanMark(row, store.index, item);
        menuButton(row, item, this.menu);
      },
      props: (parent) => {
        return this.propsBox(parent, [statusLabel(item.status), fmtRange(item)].filter(Boolean).join(" · "), notices?.brief);
      },
      notices: notices?.fill,
      aboveDescription: (parent) => {
        if (inPanel) {
          const today = formatDate(new Date());
          renderInsights(parent, item, this.plugin, today, this.insights);
          renderSummary(parent, item, this.menu, today, this.summary);
          return;
        }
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

  /** A caixa das propriedades de uma nota, com o título que recolhe; `brief` e `more` ficam à vista com ela recolhida. */
  private propsBox(parent: HTMLElement, brief: string, more?: (parent: HTMLElement) => void): HTMLElement {
    const box = parent.createDiv({ cls: "metadata-container wi-note-props" });
    const { head, brief: short } = foldHead(box, "Propriedades", this.props, (closed) => {
      box.toggleClass("is-collapsed", closed);
      body.toggleClass("wi-hidden", closed);
    });
    short.createSpan({ text: brief });
    more?.(short);
    const body = box.createDiv({ cls: "metadata-content" });
    box.toggleClass("is-collapsed", this.props.closed);
    body.toggleClass("wi-hidden", this.props.closed);
    head.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" || this.props.closed) return;
      e.preventDefault();
      body.querySelector<HTMLElement>(".metadata-property")?.focus();
    });
    return body;
  }

  /** O alto da descrição no hub: uma aba como as das visualizações, que recolhe o texto, com os botões da nota na mesma linha. */
  private noteHead(parent: HTMLElement, item: Item): void {
    const box = parent.createDiv({ cls: "wi-hub-tabs wi-note-head" });
    const tab = box.createDiv({ cls: "wi-hub-tab wi-note-tab", attr: { role: "button", tabindex: "0", "data-wi-key": "fold:Notas" } });
    const arrow = tab.createDiv({ cls: "collapse-indicator collapse-icon" });
    setIcon(arrow, "right-triangle");
    setIcon(tab.createSpan({ cls: "wi-btn-icon" }), "notebook-pen");
    tab.createSpan({ text: "Notas" });
    const show = (closed: boolean) => {
      tab.toggleClass("is-active", !closed);
      this.containerEl.toggleClass("wi-notes-closed", closed);
    };
    folds(tab, arrow, this.notes, show);
    show(this.notes.closed);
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

/** A aba Visão geral: a árvore do que está dentro do item. */
class OverviewBlock extends LiveBlock {
  itemId: string | null = null;
  private readonly menu: MenuContext = { plugin: this.plugin, config: { new_type: "task" } };
  private readonly items: SummaryState = { closed: false, open: new Map() };

  constructor(el: HTMLElement, plugin: WorkItemsPlugin) {
    super(el, plugin, "", null);
  }

  protected draw(el: HTMLElement): void {
    const item = this.itemId && this.plugin.store.get(this.itemId);
    if (!item) return;
    const box = el.createDiv({ cls: "wi-overview" });
    renderSummary(box, item, this.menu, formatDate(new Date()), this.items, true);
    if (!box.querySelector(".wi-summary")) emptyState(el, "Nada dentro deste item ainda. Para criar, use o New das outras abas.");
  }
}

const OVERVIEW = "Visão geral";
const countInside = (n: number) => (n === 1 ? "1 item" : `${n || "nenhum"} ${n ? "itens" : "item"}`);
/** Neste aparelho: os itens em que o usuário mostrou (true) ou escondeu (false) as visualizações. */
const VIEWS_KEY = "work-items-page-views";

/** Onde a página está. */
export interface PageHost {
  leaf: WorkspaceLeaf;
  /** O começo do caminho, para onde se volta sem item. */
  home: string;
  /** Estreita: sem item, a tela inicial; com um, o que está dentro dele e a leitura do cronograma entre os campos. No hub, um fica na aba Visão geral e a outra é uma propriedade. */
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
  /** Só no hub: o título que recolhe as visualizações. */
  private readonly viewsHead: { el: HTMLElement; brief: HTMLElement } | null = null;
  private readonly fold: Fold;
  private readonly screenEl: HTMLElement;
  /** Montada no primeiro item aberto e reaproveitada nos outros. */
  screen: HubScreen | null = null;
  /** Item cujo conteúdo a tela mostra. */
  private root: string | null = null;
  /** Onde a página de cada item estava ao sair dela: quem abre um item de dentro volta para o mesmo ponto. */
  private readonly left = new Map<string, number>();
  private views: { config: string; tabs: HubTab[] } | null = null;
  /** Só no hub. */
  private readonly overview: OverviewBlock | null = null;
  /** A visualização que a tela mostra, ou mostrava antes da Visão geral. */
  private view = "";

  /** Só no hub: no fim das notas, mostra as visualizações escondidas. */
  private readonly more: HTMLElement | null = null;
  /** Já à vista nesta visita: excluir o último item de dentro não as tira da frente de quem as usa. */
  private seen = false;
  /** Num item sem nada dentro, a Visão geral não teria o que mostrar: abre nesta, sem mudar a última usada. */
  private instead: string | null = null;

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
    this.fold = host.inPanel ? { closed: false } : savedFold(plugin.app, "views");
    const body = el.createDiv();
    this.block = new ItemBlock(body, plugin, host.inPanel);
    if (!host.inPanel) {
      this.more = el.createDiv({ cls: "wi-note-more" });
      const box = el.createDiv({ cls: "wi-views-head" });
      this.viewsHead = { el: box, brief: foldHead(box, "Visualizações", this.fold, () => this.unfolded()).brief };
      this.overview = new OverviewBlock(el.createDiv({ cls: "wi-panel-overview" }), plugin);
    }
    this.screenEl = el.createDiv({ cls: "wi-panel-screen" });
    const edit = () => this.screen?.edit;
    this.tabs = new HubTabs(this.overview?.containerEl ?? this.screenEl, {
      select: (name) => this.openTab(name),
      get edit() {
        return edit();
      },
      ...(host.inPanel ? {} : { close: () => this.showViews(false) }),
    });
  }

  override onload(): void {
    this.addChild(this.block);
    if (this.overview) this.addChild(this.overview);
    this.register(this.plugin.subscribe(() => this.draw()));
    if (!this.host.inPanel) this.followLineWidth();
    void this.plugin.ready.then(() => this.draw());
  }

  /** A opção "Readable line length" das notas vale para os campos e a descrição. Interna: sem ela, a largura toda. */
  private followLineWidth(): void {
    const vault = this.plugin.app.vault as unknown as { getConfig?(key: string): unknown; on(name: "config-changed", run: () => void): EventRef };
    const follow = () => this.el.toggleClass("wi-readable", vault.getConfig?.("readableLineLength") === true);
    follow();
    this.registerEvent(vault.on("config-changed", follow));
  }

  get item(): string | null {
    return this.block.itemId;
  }

  show(next: string | null): void {
    const { itemId } = this.block;
    const changed = next !== itemId;
    if (changed && itemId) this.left.set(itemId, this.el.scrollTop);
    this.block.itemId = next;
    if (changed) {
      this.block.home.draft = null;
      this.seen = false;
      this.start();
    }
    this.draw();
    if (changed) this.followTab();
    this.block.render();
    if (this.overview && changed) {
      this.overview.itemId = next;
      this.overview.render();
    }
    // só quem volta de um item de dentro; os outros começam pelo título
    const back = itemId && next && this.plugin.store.index.isDescendant(itemId, next);
    if (changed) scrollTo(this.el, back ? (this.left.get(next) ?? 0) : 0);
  }

  private get choices(): Record<string, boolean> {
    return (this.plugin.app.loadLocalStorage(VIEWS_KEY) as Record<string, boolean> | null) ?? {};
  }

  /** O que o usuário escolheu naquele item ou, sem escolha, se há algo dentro dele. No painel, sempre. */
  private get viewsShown(): boolean {
    const id = this.block.itemId;
    if (this.host.inPanel || !id) return true;
    return this.choices[id] ?? (this.seen || this.hasInside(id));
  }

  private hasInside(id: string): boolean {
    return this.plugin.store.children(id).length > 0;
  }

  private showViews(on: boolean): void {
    const id = this.block.itemId;
    if (!id) return;
    // igual ao que a página já faria sozinha não é escolha: num item vazio, esconder volta ao automático
    const { [id]: _, ...others } = this.choices;
    this.plugin.app.saveLocalStorage(VIEWS_KEY, on === this.hasInside(id) ? others : { ...others, [id]: on });
    this.seen = on;
    if (on && this.fold.closed) this.viewsHead?.el.querySelector<HTMLElement>("[role=button]")?.click();
    this.start();
    this.draw();
    this.followTab();
    const next = on ? this.tabs.active?.querySelector<HTMLElement>("button") : this.more?.querySelector<HTMLElement>("[role=button]");
    next?.focus({ preventScroll: true });
  }

  /** Recolhidas ou abertas pelo título. */
  private unfolded(): void {
    this.draw();
    this.followTab();
  }

  private start(): void {
    const id = this.block.itemId;
    this.instead = null;
    if (id && this.atOverview && !this.hasInside(id)) this.instead = this.hubViews()[1]?.name ?? null;
  }

  /** A tela, que é a mesma para todos os itens, passa para a aba aberta. */
  private followTab(): void {
    if (this.block.itemId && this.viewsShown && !this.fold.closed && !this.atOverview) this.screen?.pick(this.active);
  }

  /** As abas. O Início fica de fora: o resumo é a Visão geral ou, no painel, já está acima. */
  private hubViews(): HubTab[] {
    const config = this.config;
    if (this.views?.config !== config) {
      const tabs = savedBase(parseYaml(config))
        .views.map((v) => ({ name: v.name, icon: iconOf(v), fixed: isFixed(v), plain: isHubHome(v.type, v.options[FIXED]) }))
        .filter((t) => !t.plain);
      if (this.overview) tabs.unshift({ name: OVERVIEW, icon: "list-tree", fixed: true, plain: true });
      this.views = { config, tabs };
    }
    return this.views.tabs;
  }

  private get config(): string {
    return this.plugin.hub?.panelConfig ?? hubBase();
  }

  openTab(name: string): void {
    this.instead = null;
    this.tab = name;
    this.plugin.saveHub({ panel: name });
    if (!this.atOverview) this.screen?.pick(name);
    this.draw();
  }

  /** A aba aberta; de início, a última usada em qualquer página, ou a primeira. */
  private get active(): string {
    const views = this.hubViews();
    return (views.find((t) => t.name === (this.instead ?? this.tab ?? this.plugin.hub?.panel)) ?? views[0])?.name ?? "";
  }

  private get atOverview(): boolean {
    return !!this.overview && this.active === OVERVIEW;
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
    const shown = !!item && this.viewsShown;
    this.seen = shown;
    const open = shown && !this.fold.closed;
    this.viewsHead?.el.toggleClass("wi-hidden", !shown);
    this.screenEl.toggleClass("wi-hidden", !open || this.atOverview);
    this.overview?.containerEl.toggleClass("wi-hidden", !open || !this.atOverview);
    this.tabs.el.toggleClass("wi-hidden", !open);
    this.more?.toggleClass("wi-hidden", !item || shown);
    if (item && !shown) this.drawMore(item);
    if (!item || !shown) return;
    this.viewsHead?.brief.setText(countInside(store.index.subtree(item.id).length));
    if (!open) return;
    this.showInside(item.id);
    this.tabs.draw(this.hubViews(), this.active);
    if (this.tabs.active && !this.atOverview) this.screen?.followForm(this.tabs.active);
  }

  private drawMore(item: Item): void {
    const { more } = this;
    if (!more) return;
    const inside = this.plugin.store.index.subtree(item.id).length;
    const text = !inside ? "Mostrar visualizações" : `Mostrar ${countInside(inside)}`;
    // o botão continua o mesmo: sair da descrição para clicar nele grava e redesenha
    let label = more.querySelector(".text-button-label");
    if (!label) {
      const b = more.createDiv({ cls: "text-icon-button tappable", attr: { role: "button", tabindex: "0" } });
      setIcon(b.createSpan({ cls: "text-button-icon" }), "layout-list");
      label = b.createSpan({ cls: "text-button-label" });
      const run = () => this.showViews(true);
      b.addEventListener("click", run);
      b.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        run();
      });
    }
    label.setText(text);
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
      view: () => (this.atOverview ? (this.hubViews()[1]?.name ?? "") : this.active),
      config: () => this.config,
      save: (view, config) => {
        // com a Visão geral aberta, a tela por baixo só a tira da frente ao abrir outra visualização: uma recém-criada
        const stay = (this.atOverview && view === this.view) || view === this.instead;
        this.view = view;
        if (!stay) {
          this.instead = null;
          this.tab = view;
        }
        plugin.saveHub({ ...(stay ? {} : { panel: view }), ...(config === undefined ? {} : { panelConfig: config }) });
      },
      changed: () => this.draw(),
    });
    this.addChild(this.screen);
    this.view = this.screen.viewName;
  }

  /** Abre a busca da visualização à vista. */
  showSearch(): void {
    if (!this.screenEl.hasClass("wi-hidden")) this.screen?.tab?.controller.searchMenu?.open();
  }
}
