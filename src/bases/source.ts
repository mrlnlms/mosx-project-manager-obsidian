// Põe os itens do store no lugar dos arquivos de uma base. Comum a todas as visualizações de itens.
import { TFile, type QueryController } from "obsidian";
import type WorkItemsPlugin from "../main";
import type { Item } from "../model/types";
import { STATUS_LABEL, TYPE_LABEL, newViewState, type ViewState } from "../views/shared";
import { FIELD_TYPES, allFields, fieldValues, type Labels } from "./fields";
import { makeEntry, missingInController, offerItemProperties, type ItemEntry, type NativeController, type QueryContext } from "./internals";

export const LABELS: Labels = { type: TYPE_LABEL, status: STATUS_LABEL };

/** Recolhidos, mês, marcados… de cada visualização de cada base aberta: trocar e voltar não perde nada. */
export type BaseStates = WeakMap<QueryController, Map<string, ViewState>>;

export class ItemSource {
  private readonly controller: NativeController;
  private readonly states: Map<string, ViewState>;
  private readonly files = new Map<string, TFile>();
  private readonly ids = new WeakMap<TFile, string>();
  private query: QueryContext | null = null;
  private readonly restoreProperties: () => void;

  /** `add`: o que o botão New do Bases faz. */
  constructor(
    private readonly plugin: WorkItemsPlugin,
    controller: QueryController,
    states: BaseStates,
    add: () => void,
  ) {
    const c = (this.controller = controller as NativeController);
    const missing = missingInController(c);
    if (missing.length) throw new Error(`esta versão do Obsidian mudou partes internas do Bases (${missing.join(", ")}).`);
    this.states = states.get(controller) ?? new Map<string, ViewState>();
    states.set(controller, this.states);

    // O Bases filtra, ordena, agrupa e busca sobre `results`: basta que os itens estejam lá no lugar dos arquivos.
    c.results.clear();
    c.queryState = "";
    c.runQuery = (query) => {
      c.queue.stop();
      this.query = query;
      this.state.filtered.fresh.clear();
      this.reload();
    };
    const properties = c.getProperties.bind(c);
    // as propriedades de arquivo não dizem nada de um item; file.name mostra o título
    c.getProperties = () => properties().filter((p) => !p.startsWith("file.") || p === "file.name");
    c.newItemMenu.open = async () => add();
    this.restoreProperties = offerItemProperties(c, FIELD_TYPES, (key) => fieldValues(key, plugin.store.index, LABELS));
  }

  /** Estado da visualização aberta. O Bases reaproveita a mesma view entre duas do mesmo tipo. */
  get state(): ViewState {
    const name = this.controller.viewName;
    let state = this.states.get(name);
    if (!state) this.states.set(name, (state = newViewState()));
    return state;
  }

  release(): void {
    const c = this.controller;
    for (const k of ["runQuery", "getProperties"] as const) Reflect.deleteProperty(c, k);
    Reflect.deleteProperty(c.newItemMenu, "open");
    this.restoreProperties();
    // sem isto a próxima view herdaria os itens: o Bases só refaz a consulta quando o filtro muda
    c.results.clear();
    c.queryState = "";
  }

  reload(): void {
    const { controller: c, query } = this;
    if (!query) return;
    c.results.clear();
    for (const item of this.plugin.store.index.all()) {
      const entry = this.entry(item);
      try {
        if (!query.filter || query.filter.test(entry) || this.state.filtered.fresh.has(item.id)) c.results.set(entry.file, entry);
      } catch (e) {
        c.errors.add(`O filtro não pôde ser avaliado: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    c.initialScan = false;
    c.requestNotifyView();
  }

  entry(item: Item, wi: Partial<ItemEntry["wi"]> = {}): ItemEntry {
    const fields = wi.draft ? {} : allFields(item, this.plugin.store.index, LABELS);
    return makeEntry(this.query ?? {}, this.plugin.app, this.fileOf(item), fields, { item, depth: 0, hasKids: false, context: false, draft: false, ...wi });
  }

  idOf(file: TFile): string | undefined {
    return this.ids.get(file);
  }

  /** Dentro da nota de um projeto ou item, com a base mostrando só o que é dele, o item novo nasce nele. */
  rootOf(matches: Item[]): string | null {
    const file = this.controller.getCurrentFile();
    const id: unknown = file && this.plugin.app.metadataCache.getFileCache(file)?.frontmatter?.item_id;
    const { index } = this.plugin.store;
    if (typeof id !== "string" || !index.get(id)) return null;
    return matches.every((i) => i.id === id || index.isDescendant(i.id, id)) ? id : null;
  }

  /** O Bases identifica cada linha por um arquivo. Este só existe em memória. */
  fileOf(item: Item): TFile {
    let file = this.files.get(item.id);
    if (!file) {
      file = Object.create(TFile.prototype) as TFile;
      file.vault = this.plugin.app.vault;
      file.path = `work-items/${item.id}.md`;
      file.extension = "md";
      file.parent = null;
      file.stat = { ctime: 0, mtime: 0, size: 0 };
      this.files.set(item.id, file);
      this.ids.set(file, item.id);
    }
    file.basename = item.title;
    file.name = `${item.title}.md`;
    return file;
  }
}
