import { Editor, Notice, Plugin, TFile, normalizePath } from "obsidian";
import { ItemBlock } from "./blocks/item-block";
import { formatDate } from "./model/dates";
import { createNote, onNoteRenamed } from "./notes/promote";
import { openNote } from "./ui/actions";
import { ItemSuggestModal, PromptModal } from "./ui/modals";
import { guard } from "./views/shared";
import { ItemsBlock } from "./blocks/items-block";
import { DEFAULT_SETTINGS, WorkItemsSettingTab, type WorkItemsSettings } from "./settings";
import { Store } from "./store/store";
import { VaultStorage } from "./vault-storage";

const POLL_MS = 5000;

export default class WorkItemsPlugin extends Plugin {
  override settings: WorkItemsSettings = { ...DEFAULT_SETTINGS };
  store!: Store;
  /** Resolve quando o store terminou de carregar. */
  ready: Promise<void> = Promise.resolve();
  /** Blocos montados (o polling de mudança externa só roda com algum montado). */
  readonly mounted = new Set<object>();
  private readonly listeners = new Set<() => void>();
  private unwireStore: (() => void) | null = null;

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.openStore();
    this.addSettingTab(new WorkItemsSettingTab(this.app, this));

    this.registerMarkdownCodeBlockProcessor("items", (source, el, ctx) => {
      ctx.addChild(new ItemsBlock(el, this, source, ctx.sourcePath, ctx.frontmatter));
    });
    this.registerMarkdownCodeBlockProcessor("item", (_source, el, ctx) => {
      ctx.addChild(new ItemBlock(el, this, ctx.sourcePath, ctx.frontmatter));
    });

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
        await this.store.reload();
        new Notice(`Work Items: ${this.store.index.size} itens carregados.`);
      },
    });
    this.addCommand({
      id: "insert-items-block",
      name: "Inserir bloco items",
      editorCallback: (editor: Editor) => {
        editor.replaceSelection("```items\nview: table\nscope: this\n```\n");
      },
    });

    // Mudança externa: foco da janela e polling enquanto houver bloco montado e aba visível.
    this.registerDomEvent(window, "focus", () => void this.store.checkExternal());
    this.registerInterval(
      window.setInterval(() => {
        if (this.mounted.size && document.visibilityState === "visible") void this.store.checkExternal();
      }, POLL_MS),
    );
  }

  override onunload(): void {
    void this.store.flush();
    this.unwireStore?.();
  }

  private openStore(): void {
    this.unwireStore?.();
    this.store = new Store(new VaultStorage(this.app.vault.adapter), {
      path: normalizePath(`${this.settings.dataFolder}/items.jsonl`),
      onWriteError: (e) => new Notice(`Work Items: falha ao gravar os dados (${String(e)}).`),
    });
    this.unwireStore = this.store.on("change", () => this.emitChange());
    this.ready = this.store.load().catch((e) => {
      new Notice(`Work Items: não foi possível ler ${this.store.path} (${String(e)}).`);
      console.error("[work-items]", e);
    });
  }

  /** Troca a pasta de dados: grava o pendente, abre o store novo e redesenha os blocos. */
  async switchDataFolder(): Promise<void> {
    await this.store.flush();
    this.openStore();
    await this.ready;
    this.emitChange();
    new Notice(`Work Items: usando ${this.store.path} (${this.store.index.size} itens).`);
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emitChange(): void {
    for (const cb of [...this.listeners]) cb();
  }

  async loadSettings(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<WorkItemsSettings> | null) };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.emitChange();
  }
}
