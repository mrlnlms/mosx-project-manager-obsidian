import { Editor, MarkdownView, Notice, Plugin, TFile, normalizePath, type PaneType } from "obsidian";
import { registerBases } from "./bases";
import { HUB_VIEW, HubView, addColumnToHub, dropColumnFromHub, hubMemory, itemInHub, openHub, openInHub, renameInHub, setHubViews, type HubMemory } from "./bases/hub";
import type { HubScreen } from "./bases/hub-screen";
import { hubBase } from "./bases/templates";
import { ItemBlock } from "./blocks/item-block";
import { formatDate } from "./model/dates";
import { createNote, onNoteRenamed } from "./notes/promote";
import { ITEM_VIEW, editItem, openNote, openSide } from "./ui/actions";
import { ItemSuggestModal, PromptModal } from "./ui/modals";
import { PanelWidth } from "./ui/panel-width";
import { bindUndoKeys } from "./ui/undo";
import { guard } from "./views/shared";
import { ItemsBlock } from "./blocks/items-block";
import { startManaging } from "./notes/link";
import { VaultProjectNotes, linkedItem, migrateProjects, scanNotes, syncNote } from "./notes/project-notes";
import { DEFAULT_SETTINGS, WorkItemsSettingTab, type StatusLook, type WorkItemsSettings } from "./settings";
import { Store } from "./store/store";
import { PROJECT_COLORS, allStatuses, isBuiltIn, type Status } from "./model/types";
import { fold } from "./ui/modals";
import { statusLabel } from "./views/shared";
import type { HubState } from "./blocks/hub-config";
import { isEmptyLayout, parseLayout, type TableLayout } from "./blocks/table-layout";
import { EXPLORER_VIEW, ExplorerView, openExplorer } from "./views/explorer";
import { OLD_HUB_VIEW, OldHubView, openOldHub } from "./views/old-hub";
import { ItemPanelView } from "./views/item-panel";
import { VaultStorage } from "./vault-storage";

const POLL_MS = 5000;
/** Blocos com aba ou tabela lembrada. */
const MAX_REMEMBERED = 300;

/** Guarda como o mais recente e esquece os mais antigos. */
function remember<T>(map: Record<string, T>, key: string, value: T): void {
  delete map[key];
  map[key] = value;
  const keys = Object.keys(map);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_REMEMBERED))) delete map[k];
}

const cleanName = (typed: string) => typed.trim().replace(/\s+/g, " ");

export default class WorkItemsPlugin extends Plugin {
  override settings: WorkItemsSettings = { ...DEFAULT_SETTINGS };
  store!: Store;
  /** Pasta do items.jsonl: a do próprio plugin, fora da vista do usuário. Só o smoke e o stress apontam para outra. */
  dataFolder = "";
  /** Pasta do vault onde os dados ficavam antes. */
  private oldDataFolder = "_data";
  /** Resolve quando o store terminou de carregar. */
  ready: Promise<void> = Promise.resolve();
  /** Blocos montados (o polling de mudança externa só roda com algum montado). */
  readonly mounted = new Set<object>();
  private readonly listeners = new Set<() => void>();
  /** Aba escolhida por bloco (nota + hash do bloco), gravada junto das configurações. */
  private tabs: Record<string, number> = {};
  /** Ordem, filtros e larguras de cada tabela (nota + hash do bloco + aba), gravados junto das configurações. */
  private tables: Record<string, unknown> = {};
  /** Configuração do hub; null enquanto for a de fábrica. Gravada junto das configurações. */
  hub: HubMemory | null = null;
  /** Telas do hub montadas: abas dele e painéis de projeto. */
  readonly hubScreens = new Set<HubScreen>();
  /** Largura própria do painel lateral. */
  readonly panelWidth = new PanelWidth(this);
  /** Filtros de cada visualização do hub antigo, gravados junto das configurações. */
  hubFilters: unknown = null;
  private tabSaveTimer: number | null = null;
  private unwireStore: (() => void) | null = null;
  /** Botão no cabeçalho de cada nota: "Editar projeto" ou, em nota sem item, "Gerenciar como projeto". */
  private readonly headerActions = new Map<MarkdownView, { el: HTMLElement; kind: "edit" | "manage" }>();
  /** Notas com item_id repetido já avisadas nesta sessão. */
  readonly duplicatesWarned = new Set<string>();

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.dataFolder = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    // se falhar, o plugin não abre: seguir com um arquivo vazio esconderia os dados antigos
    await this.importOldData();
    this.openStore();
    this.addSettingTab(new WorkItemsSettingTab(this.app, this));

    this.registerMarkdownCodeBlockProcessor("items", (source, el, ctx) => {
      ctx.addChild(new ItemsBlock(el, this, source, ctx.sourcePath, ctx.frontmatter));
    });
    this.registerMarkdownCodeBlockProcessor("item", (_source, el, ctx) => {
      ctx.addChild(new ItemBlock(el, this, ctx.sourcePath, ctx.frontmatter));
    });

    registerBases(this);
    bindUndoKeys(this);

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile) void this.ready.then(() => onNoteRenamed(this, file, oldPath));
      }),
    );

    this.addCommand({
      id: "new-project",
      name: "Novo projeto",
      callback: () =>
        new PromptModal(this.app, "Novo projeto", "Título do projeto", (title) => {
          const item = guard(() => this.store.create({ type: "project", title, start: formatDate(new Date()) }));
          if (item) void createNote(this, item);
        }).open(),
    });
    this.registerView(HUB_VIEW, (leaf) => new HubView(leaf, this));
    this.registerView(OLD_HUB_VIEW, (leaf) => new OldHubView(leaf, this));
    this.registerView(ITEM_VIEW, (leaf) => new ItemPanelView(leaf, this));
    this.registerView(EXPLORER_VIEW, (leaf) => new ExplorerView(leaf, this));
    // de um hub para outro; dentro do mesmo, é ele quem avisa
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.hubMoved()));
    this.addChild(this.panelWidth);
    this.addRibbonIcon("folder-kanban", "Hub de projetos", () => void openHub(this));
    this.addRibbonIcon("history", "Hub antigo", () => void openOldHub(this));
    this.addCommand({ id: "open-hub", name: "Abrir hub de projetos", callback: () => void openHub(this) });
    this.addCommand({ id: "open-explorer", name: "Abrir explorador de projetos", callback: () => void openExplorer(this) });
    this.addCommand({ id: "open-panel", name: "Abrir painel de projetos", callback: () => void openSide(this, null) });
    this.addCommand({
      id: "toggle-hub-tabs",
      name: "Hub: alternar entre abas e seletor",
      callback: () => void setHubViews(this, this.settings.hubViews === "tabs" ? "menu" : "tabs"),
    });
    this.addCommand({
      id: "toggle-item-pages",
      name: "Hub: alternar entre abrir os itens nele e no painel lateral",
      callback: () => {
        this.settings.itemPages = this.settings.itemPages === "hub" ? "panel" : "hub";
        void this.saveSettings();
        new Notice(this.settings.itemPages === "hub" ? "Os itens clicados no hub abrem nele." : "Os itens clicados no hub abrem no painel lateral.");
      },
    });
    this.addCommand({ id: "open-old-hub", name: "Abrir hub antigo", callback: () => void openOldHub(this) });
    this.addCommand({
      id: "manage-note",
      name: "Gerenciar esta nota como projeto",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (linkedItem(this, file)) return false;
        if (!checking) void startManaging(this, file, false);
        return true;
      },
    });
    this.addCommand({
      id: "migrate-projects",
      name: "Passar para as notas os dados dos projetos que têm nota",
      callback: () => void migrateProjects(this),
    });
    this.addCommand({
      id: "create-note-for-item",
      name: "Criar nota para o item…",
      callback: () =>
        new ItemSuggestModal(
          this.app,
          () => this.store.index.all().filter((i) => !i.note).map((i) => ({ item: i, label: this.store.index.pathOf(i.id).text })),
          "Item sem nota…",
          (c) => c.item && void createNote(this, c.item),
        ).open(),
    });
    this.addCommand({
      id: "go-to-item",
      name: "Ir para item…",
      callback: () =>
        new ItemSuggestModal(
          this.app,
          () => this.store.index.all().map((i) => ({ item: i, label: this.store.index.pathOf(i.id).text })),
          "Buscar item por caminho ou título…",
          (c) => c.item && void openNote(this, c.item),
        ).open(),
    });

    this.addCommand({
      id: "reload-data",
      name: "Recarregar dados",
      callback: async () => {
        try {
          await this.store.reload();
          scanNotes(this);
          new Notice(`Work Items: ${this.store.index.size} itens carregados.`);
        } catch (e) {
          new Notice(`Work Items: não foi possível recarregar: ${e instanceof Error ? e.message : String(e)}`);
        }
      },
    });
    this.addCommand({
      id: "insert-items-block",
      name: "Inserir bloco items",
      editorCallback: (editor: Editor) => {
        editor.replaceSelection("```items\nview: table\nscope: this\n```\n");
      },
    });

    // Nota de projeto não traz o bloco `item`: os campos abrem por um botão no cabeçalho da aba.
    const sync = () => this.syncHeaderActions();
    this.registerEvent(this.app.workspace.on("layout-change", sync));
    this.registerEvent(this.app.workspace.on("file-open", sync));
    this.registerEvent(
      this.app.metadataCache.on("changed", (file, data, cache) => {
        // YAML quebrado no meio de uma edição: mantém o último estado lido em vez de soltar o projeto
        if (!cache.frontmatter && /^---\r?\n/.test(data)) return;
        void this.ready.then(() => {
          syncNote(this, file, cache.frontmatter ?? {});
          sync();
        });
      }),
    );
    this.registerEvent(
      this.app.metadataCache.on("deleted", (file) => {
        void this.ready.then(() => {
          this.store.projectNoteDeleted(file.path);
          // uma cópia que estava ignorada pode assumir o lugar da original
          scanNotes(this);
        });
      }),
    );
    this.register(this.subscribe(sync));
    this.app.workspace.onLayoutReady(() => void this.ready.then(sync));

    // Mudança externa: foco da janela e polling enquanto houver bloco montado e aba visível.
    const check = () => void this.store.checkExternal().catch((e) => console.error("[work-items]", e));
    this.registerDomEvent(window, "focus", check);
    this.registerInterval(
      window.setInterval(() => {
        if (this.mounted.size && document.visibilityState === "visible") check();
      }, POLL_MS),
    );
  }

  override onunload(): void {
    void this.store.flush();
    if (this.tabSaveTimer !== null) {
      window.clearTimeout(this.tabSaveTimer);
      void this.persist();
    }
    this.unwireStore?.();
    for (const { el } of this.headerActions.values()) el.remove();
    this.headerActions.clear();
  }

  private syncHeaderActions(): void {
    const keep = new Set<MarkdownView>();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.file) continue;
      const linked = linkedItem(this, view.file);
      const kind = linked === null ? "manage" : linked.type === "project" ? "edit" : null;
      if (!kind) continue;
      keep.add(view);
      const cur = this.headerActions.get(view);
      if (cur?.kind === kind) continue;
      cur?.el.remove();
      const el =
        kind === "edit"
          ? view.addAction("folder-kanban", "Editar projeto", () => {
              const item = view.file && linkedItem(this, view.file);
              if (item) void editItem(this, item);
            })
          : view.addAction("folder-plus", "Gerenciar como projeto", () => {
              if (view.file) void startManaging(this, view.file, true);
            });
      this.headerActions.set(view, { el, kind });
    }
    for (const [view, { el }] of this.headerActions)
      if (!keep.has(view)) {
        el.remove();
        this.headerActions.delete(view);
      }
  }

  private openStore(): void {
    this.unwireStore?.();
    this.store = new Store(new VaultStorage(this.app.vault.adapter), {
      path: normalizePath(`${this.dataFolder}/items.jsonl`),
      finished: () => new Set(Object.keys(this.settings.statusLooks).filter((s) => this.statusLook(s).done)),
      projects: new VaultProjectNotes(this),
      onProjectError: (e, item) => {
        console.error("[work-items]", e);
        new Notice(`Work Items: a nota de "${item.title}" não foi gravada: ${e instanceof Error ? e.message : String(e)}`);
      },
      onWriteError: (e) => new Notice(`Work Items: falha ao gravar os dados (${String(e)}).`),
    });
    this.unwireStore = this.store.on("change", () => this.emitChange());
    const layout = new Promise<void>((resolve) => this.app.workspace.onLayoutReady(resolve));
    // os projetos vêm do cache de metadados, que só está pronto junto com o layout
    this.ready = Promise.all([
      this.store.load().catch((e) => {
        new Notice(`Work Items: não foi possível ler ${this.store.path} (${String(e)}).`);
        console.error("[work-items]", e);
      }),
      layout,
    ]).then(() => scanNotes(this));
  }

  /** Traz para a pasta do plugin os dados que ficavam numa pasta do vault. O arquivo antigo não é apagado. */
  private async importOldData(): Promise<void> {
    const { adapter } = this.app.vault;
    const from = normalizePath(`${this.oldDataFolder}/items.jsonl`);
    const to = normalizePath(`${this.dataFolder}/items.jsonl`);
    if ((await adapter.exists(to)) || !(await adapter.exists(from))) return;
    await adapter.copy(from, to);
    new Notice(`Work Items: os dados agora ficam dentro do plugin. O arquivo ${from} não é mais usado e pode ser apagado.`, 10000);
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Status criados pelo usuário. Os que só aparecem num item (outro aparelho) também contam. */
  ownStatuses(): string[] {
    return [...new Set([...this.settings.statuses, ...this.store.index.ownStatuses])];
  }

  /** Todos os status que um item pode ter. */
  statuses(): Status[] {
    return allStatuses(this.ownStatuses());
  }

  /** Cor e situação de um status criado pelo usuário. */
  statusLook(name: Status): StatusLook {
    const { color, done } = this.settings.statusLooks[name] ?? {};
    return { color: PROJECT_COLORS.find((c) => c === color) ?? "purple", done: done === true };
  }

  setStatusLook(name: Status, change: Partial<StatusLook>): void {
    this.settings.statusLooks = { ...this.settings.statusLooks, [name]: { ...this.statusLook(name), ...change } };
    void this.persist();
    // o que conta como feito está no índice
    this.store.refresh();
  }

  /** O status com este nome, sem diferenciar maiúsculas nem acentos. */
  private sameStatus(name: string): Status | undefined {
    return this.statuses().find((s) => [s, statusLabel(s)].some((n) => fold(n) === fold(name)));
  }

  /**
   * Cria um status e devolve o nome dele na tela; se já existe um igual, devolve esse. null = sem nome.
   * `column`: entra também nas colunas do Quadro do hub (pelo menu Group, o Bases já faz isso).
   */
  addStatus(typed: string, column = false): string | null {
    const name = cleanName(typed);
    if (!name) return null;
    const same = this.sameStatus(name);
    if (same) return statusLabel(same);
    this.settings.statuses = [...this.settings.statuses, name];
    if (column) addColumnToHub(this, name);
    void this.saveSettings();
    // uma nota de projeto pode já ter este valor
    scanNotes(this);
    return name;
  }

  /** Troca o nome em todos os itens e no hub. Falso se o nome não serve. */
  renameStatus(from: Status, typed: string): boolean {
    const to = cleanName(typed);
    if (!to || to === from) return false;
    const same = this.sameStatus(to);
    if (same && same !== from) {
      new Notice(`Já existe o status "${statusLabel(same)}".`);
      return false;
    }
    const { statuses, statusLooks } = this.settings;
    this.settings.statuses = statuses.includes(from) ? statuses.map((s) => (s === from ? to : s)) : [...statuses, to];
    // o do nome antigo fica: desfazer nos itens traz esse nome de volta
    this.settings.statusLooks = { ...statusLooks, [to]: this.statusLook(from) };
    renameInHub(this, from, to);
    void this.persist();
    this.store.renameStatus(from, to);
    return true;
  }

  /** Só sai se nenhum item o usa: status de item não muda sem pedido. */
  removeStatus(name: Status): boolean {
    const used = this.store.index.all().filter((i) => i.status === name).length;
    if (used) {
      new Notice(`Não dá para excluir "${name}": ${used === 1 ? "1 item ainda está nele" : `${used} itens ainda estão nele`}. Mude o status deles antes.`);
      return false;
    }
    this.settings.statuses = this.settings.statuses.filter((s) => s !== name);
    const { [name]: _, ...looks } = this.settings.statusLooks;
    this.settings.statusLooks = looks;
    dropColumnFromHub(this, name);
    void this.saveSettings();
    return true;
  }

  /** O hub em uso, se os itens abrem nele. */
  activeHub(): HubView | null {
    return this.settings.itemPages === "hub" ? this.app.workspace.getActiveViewOfType(HubView) : null;
  }

  /** `pane`: outra aba, com Cmd/Ctrl ou o botão do meio. */
  openInHub(id: string, pane: PaneType | boolean = false): Promise<void> {
    return openInHub(this, id, pane);
  }

  private readonly hubFollowers = new Set<() => void>();

  /** Avisa quando o item aberto no hub muda. Devolve o que desliga o aviso. */
  followHub(changed: () => void): () => void {
    this.hubFollowers.add(changed);
    return () => this.hubFollowers.delete(changed);
  }

  hubMoved(): void {
    for (const changed of [...this.hubFollowers]) changed();
  }

  itemInHub(): string | null {
    return itemInHub(this);
  }

  emitChange(): void {
    for (const cb of [...this.listeners]) cb();
  }

  getTab(key: string): number {
    return this.tabs[key] ?? 0;
  }

  setTab(key: string, index: number): void {
    remember(this.tabs, key, index);
    this.persistSoon();
  }

  getTableLayout(key: string): TableLayout {
    return parseLayout(this.tables[key]);
  }

  setTableLayout(key: string, layout: TableLayout): void {
    if (isEmptyLayout(layout)) delete this.tables[key];
    else remember(this.tables, key, layout);
    this.persistSoon();
    this.emitChange();
  }

  saveHub(patch: Partial<HubMemory>): void {
    const { config = hubBase(), view = "", project = null, panel = "", panelConfig = hubBase() } = this.hub ?? {};
    const next = { config, view, project, panel, panelConfig, ...patch };
    if (this.hub && next.config === config && next.view === view && next.project === project && next.panel === panel && next.panelConfig === panelConfig) return;
    this.hub = next;
    this.persistSoon();
  }

  saveHubFilters(filters: HubState): void {
    this.hubFilters = filters;
    this.persistSoon();
  }

  private persistSoon(): void {
    if (this.tabSaveTimer !== null) window.clearTimeout(this.tabSaveTimer);
    this.tabSaveTimer = window.setTimeout(() => {
      this.tabSaveTimer = null;
      void this.persist();
    }, 1000);
  }

  async loadSettings(): Promise<void> {
    const data = ((await this.loadData()) ?? {}) as Partial<WorkItemsSettings> & { dataFolder?: unknown; tabs?: Record<string, number>; hub?: unknown; hubBase?: unknown; tables?: Record<string, unknown> };
    const { dataFolder, tabs, hub, hubBase: savedHub, tables, ...settings } = data;
    if (typeof dataFolder === "string" && dataFolder) this.oldDataFolder = dataFolder;
    this.hubFilters = hub ?? null;
    this.hub = hubMemory(savedHub);
    this.tabs = tabs && typeof tabs === "object" ? tabs : {};
    this.tables = tables && typeof tables === "object" ? tables : {};
    const { statuses, statusLooks } = settings;
    this.settings = { ...DEFAULT_SETTINGS, ...settings, statuses: Array.isArray(statuses) ? statuses.filter((s) => typeof s === "string" && !!s.trim() && !isBuiltIn(s)) : [], statusLooks: statusLooks && typeof statusLooks === "object" ? statusLooks : {} };
  }

  async saveSettings(): Promise<void> {
    await this.persist();
    this.emitChange();
  }

  private persist(): Promise<void> {
    return this.saveData({ ...this.settings, tabs: this.tabs, hub: this.hubFilters, hubBase: this.hub ?? undefined, tables: this.tables });
  }
}
