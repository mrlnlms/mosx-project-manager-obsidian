// Põe os itens do store no lugar dos arquivos de uma base. Comum a todas as visualizações de itens.
import { TFile, type BasesPropertyId, type QueryController } from "obsidian";
import type WorkItemsPlugin from "../main";
import type { Item, ItemType } from "../model/types";
import { STATUS_LABEL, TYPE_LABEL, newViewState, type ViewState } from "../views/shared";
import { PROPERTY_LABELS } from "./templates";
import { enterScope, inProject, noCounts, scopeRoot } from "./scope";
import { FIELD_TYPES, allFields, fieldValues, type Labels } from "./fields";
import { makeEntry, missingInController, offerItemProperties, type ItemEntry, type NativeController, type QueryContext } from "./internals";

export const LABELS: Labels = { type: TYPE_LABEL, status: STATUS_LABEL };

/** Com os status criados pelo usuário: para listar, escolher ou reconhecer um. */
export const labelsOf = (plugin: WorkItemsPlugin): Labels => ({ ...LABELS, own: plugin.ownStatuses() });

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
      // a base criada antes de uma propriedade existir não tem o nome dela
      for (const [key, label] of Object.entries(PROPERTY_LABELS)) c.query?.getPropertyConfig?.(`note.${key}`).migrateDisplayName?.(label);
      this.state.filtered.fresh.clear();
      this.reload();
    };
    const properties = c.getProperties.bind(c);
    // as propriedades de arquivo não dizem nada de um item, e file.name repetiria o nome
    c.getProperties = () => {
      // o Bases passa por aqui antes de montar cada visualização; sem ordem escolhida, ele usa file.name
      const view = c.query?.views.find((v) => v.name === c.viewName);
      const order = view?.order ?? ["file.name"];
      if (view && order.includes("file.name")) view.order = [...new Set(order.map((p): BasesPropertyId => (p === "file.name" ? "note.title" : p)))];
      return properties().filter((p) => !p.startsWith("file."));
    };
    c.newItemMenu.open = async () => add();
    c.hubReload = () => this.reload();
    this.restoreProperties = offerItemProperties(c, FIELD_TYPES, (key) => fieldValues(key, plugin.store.index, labelsOf(plugin)));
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
    for (const k of ["runQuery", "getProperties", "hubReload"] as const) Reflect.deleteProperty(c, k);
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
    const { index } = this.plugin.store;
    const { state } = this;
    const scope = c.hubScope?.();
    if (scope) enterScope(state, scope);
    let inside = false;
    const counts = noCounts();
    for (const item of index.all()) {
      const fresh = state.filtered.fresh.has(item.id);
      if (scope && !fresh && !inProject(index, item, scope.project)) continue;
      const hidden = !fresh && !!scope?.hidden.has(item.type);
      inside ||= !hidden;
      const entry = this.entry(item);
      try {
        if (query.filter && !query.filter.test(entry) && !fresh) continue;
        counts[item.type]++;
        if (!hidden) c.results.set(entry.file, entry);
      } catch (e) {
        c.errors.add(`O filtro não pôde ser avaliado: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    c.hubCounts?.(counts);
    c.hubBlocked?.(inside && !c.results.size);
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

  /** Tipos que o hub esconde: não entram nem para situar os itens de dentro. */
  get hidden(): ReadonlySet<ItemType> | undefined {
    return this.controller.hubScope?.().hidden;
  }

  /** Dentro da nota de um projeto ou item (ou com ele escolhido no hub), com a base mostrando só o que é dele, o item novo nasce nele. */
  rootOf(matches: Item[]): string | null {
    const scope = this.controller.hubScope?.();
    if (scope) return scopeRoot(scope);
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
