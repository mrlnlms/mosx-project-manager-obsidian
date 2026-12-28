// Tudo o que usamos do Bases e que NÃO é API pública fica aqui. Conferido no Obsidian 1.16.2.
// Se um update mudar algo, `missingParts` acusa e a view mostra um aviso em vez de quebrar.
import { BasesEntry, type App, type BasesPropertyId, type BasesView, type BasesViewFactory, type BasesViewRegistration, type Component, type QueryController, type TFile } from "obsidian";
import type { Fields } from "./fields";
import type { Item } from "../model/types";

/** O que a nossa tabela sabe de cada linha, além do que o Bases guarda. */
export interface RowInfo {
  item: Item;
  depth: number;
  hasKids: boolean;
  /** Não passa no filtro: está ali só para situar os itens de dentro. */
  context: boolean;
  /** Linha de "+ Adicionar", ainda não gravada. */
  draft: boolean;
}

export type ItemEntry = BasesEntry & { frontmatter: Fields; note: object; wi: RowInfo };

export interface CellRenderer {
  el: HTMLElement;
  render(entry: ItemEntry): void;
  /** Só nos editores nativos de propriedade. */
  propertyEditor?: { focus(at?: string): void } | null;
}

export interface NativeRow {
  el: HTMLElement;
  entry: ItemEntry;
  cells: { el: HTMLElement; prop: BasesPropertyId; renderer: CellRenderer }[];
}

export interface QueryContext {
  filter?: { test(entry: BasesEntry): boolean } | null;
}

export interface NativeController extends QueryController {
  results: Map<TFile, BasesEntry>;
  errors: Set<string>;
  error: string | null;
  initialScan: boolean;
  queryState: string;
  queue: { stop(): void };
  view: BasesView | null;
  viewContainerEl: HTMLElement;
  newItemMenu: { open(): Promise<void> };
  requestNotifyView(): void;
  notifyView(): void;
  runQuery(ctx: QueryContext): void;
  getProperties(): BasesPropertyId[];
  getSearchQuery(): string | null;
  getCurrentFile(): TFile | null;
  clearError(): void;
  update(): void;
}

interface CellIndex {
  groupIdx: number;
  row: number;
  column: number;
}

export interface Transaction {
  changes: { file: TFile; start: Fields; end: Fields }[];
  state: unknown;
}

export interface NativeTable extends BasesView {
  queryController: NativeController;
  scrollEl: HTMLElement;
  containerEl: HTMLElement;
  theadEl: HTMLElement;
  header: { el: HTMLElement; cells: { el: HTMLElement; prop: BasesPropertyId }[] };
  columnInfo: Record<string, { getWidth(min: number, max: number): number } | undefined>;
  minColWidth: number;
  maxColWidth: number;
  groups: { tbodyEl: HTMLElement; tableEl: HTMLElement }[];
  rows: NativeRow[];
  activeCell: CellIndex | null;
  selection: { groupIdx: number; top: number; bottom: number } | null;
  undoStack: Transaction[];
  redoStack: Transaction[];
  onDataUpdated(): void;
  updateVirtualDisplay(): void;
  getRowBaseHeight(): number;
  getRowHeightMult(): number;
  getEphemeralState(): unknown;
  createRenderer(prop: BasesPropertyId, el: HTMLElement): CellRenderer;
  updateProperty(file: TFile, name: string, value: unknown): Promise<void>;
  clearSelectedCells(): Promise<void>;
  createTransaction(run: (changes: Transaction["changes"]) => Promise<void>): Promise<void>;
  onTableCellContextmenu(e: MouseEvent, cell: HTMLElement): void;
  onTableSelectionStart(e: PointerEvent, cell: HTMLElement): void;
}

export type NativeTableClass = new (controller: QueryController, el: HTMLElement) => NativeTable;

interface BasesPlugin {
  getRegistration(type: string): BasesViewRegistration | undefined;
}

export function nativeTableRegistration(app: App): BasesViewRegistration | null {
  const plugins = (app as App & { internalPlugins?: { getPluginById(id: string): { instance?: Partial<BasesPlugin> } | null } }).internalPlugins;
  return plugins?.getPluginById("bases")?.instance?.getRegistration?.("table") ?? null;
}

const TABLE_METHODS = [
  "updateVirtualDisplay", "getRowBaseHeight", "getRowHeightMult", "getEphemeralState", "createRenderer", "updateProperty",
  "clearSelectedCells", "createTransaction", "onTableCellContextmenu", "onTableSelectionStart", "onDataUpdated",
] as const;
const CONTROLLER_METHODS = ["requestNotifyView", "notifyView", "runQuery", "getProperties", "getSearchQuery", "getCurrentFile", "clearError", "update"] as const;

/** Nomes das partes internas que sumiram ou mudaram de forma. */
function missingParts(table: NativeTable, controller: NativeController): string[] {
  const out: string[] = [];
  for (const m of TABLE_METHODS) if (typeof table[m] !== "function") out.push(`table.${m}`);
  for (const m of CONTROLLER_METHODS) if (typeof controller[m] !== "function") out.push(`controller.${m}`);
  for (const k of ["groups", "rows", "undoStack", "redoStack"] as const) if (!Array.isArray(table[k])) out.push(`table.${k}`);
  if (!Array.isArray(table.header?.cells)) out.push("table.header");
  if (typeof table.columnInfo !== "object") out.push("table.columnInfo");
  for (const k of ["scrollEl", "containerEl", "theadEl"] as const) if (!(table[k] instanceof HTMLElement)) out.push(`table.${k}`);
  if (!(controller.results instanceof Map)) out.push("controller.results");
  if (!(controller.errors instanceof Set)) out.push("controller.errors");
  if (typeof controller.queue?.stop !== "function") out.push("controller.queue");
  if (typeof controller.newItemMenu?.open !== "function") out.push("controller.newItemMenu");
  if (typeof BasesEntry !== "function") out.push("BasesEntry");
  return out;
}

/** A classe da tabela nativa, tirada de uma instância que nunca vai para a tela. */
export function nativeTableClass(factory: BasesViewFactory, controller: QueryController): NativeTableClass {
  const probe = factory(controller, createDiv()) as NativeTable;
  const missing = missingParts(probe, controller as NativeController);
  if (missing.length) throw new Error(`esta versão do Obsidian mudou partes internas do Bases (${missing.join(", ")}).`);
  return probe.constructor as NativeTableClass;
}

/** Linha do Bases cujos valores vêm de `fields`, e não do frontmatter de um arquivo. */
export function makeEntry(ctx: QueryContext, app: App, file: TFile, fields: Fields, wi: RowInfo): ItemEntry {
  const Entry = BasesEntry as unknown as new (ctx: QueryContext, file: TFile) => ItemEntry;
  const entry = new Entry(ctx, file);
  const Note = entry.note.constructor as unknown as { fromFrontMatter(app: App, file: TFile, fm: Fields): object };
  entry.frontmatter = fields;
  entry.note = Note.fromFrontMatter(app, file, fields);
  entry.wi = wi;
  return entry;
}

/** Controladores de Bases abertos (abas `.base` e blocos dentro de notas). */
export function openControllers(app: App): NativeController[] {
  const out: NativeController[] = [];
  const visit = (c: Component & { _children?: Component[] }) => {
    if ("viewContainerEl" in c && "results" in c) out.push(c as unknown as NativeController);
    else for (const k of c._children ?? []) visit(k);
  };
  app.workspace.iterateAllLeaves((leaf) => visit(leaf.view));
  return out;
}
