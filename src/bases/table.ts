// Tabela do Bases com os itens do store: herda da tabela nativa e acrescenta hierarquia, botões e arraste.
import { Menu, Notice, TFile, setIcon, type App, type BasesPropertyId, type QueryController } from "obsidian";
import { parseConfig, type Column } from "../blocks/config";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import { isOverdue } from "../model/query";
import { ITEM_TYPES, STATUSES, type Item, type ItemType, type Status } from "../model/types";
import { confirmDeleteMany, editItem, moveItem } from "../ui/actions";
import { renderDepends } from "../ui/fields";
import { addButton, draftTitle, draftType, newDraft, saveDraft } from "../views/draft";
import {
  STATUS_LABEL, TYPE_LABEL, creatableTypes, fillItemMenu, guard, menuButton, newViewState, noteButton, orphanMark, treeToggle, typeIcon,
  type Draft, type ViewContext,
} from "../views/shared";
import { INDENT_EM, indent1, outdent, startRowDrag, toggleAll, type DragRow } from "../views/table";
import { arrangeTree, foldRows, type TreeRow } from "./arrange";
import { allFields, editableFields, toChange, type Fields, type Labels } from "./fields";
import { makeEntry, type CellRenderer, type ItemEntry, type NativeController, type NativeTableClass, type QueryContext } from "./internals";

export const TABLE_VIEW = "work-items-table";
const LABELS: Labels = { type: TYPE_LABEL, status: STATUS_LABEL };
/** Colunas com o editor nativo do Bases. */
const NATIVE = new Set(["start", "end", "tags", "description"]);
/** Largura reservada no fim da linha para adicionar dentro e ⋯. */
const ACTIONS_PX = 72;
const COLUMN_NAMES: Partial<Record<string, Column>> = { type: "type", status: "status", depends: "depends", note: "note" };

export function itemsTableClass(Native: NativeTableClass, plugin: WorkItemsPlugin): NativeTableClass {
  return class ItemsTable extends Native {
    override type = TABLE_VIEW;
    private readonly state = newViewState();
    /** Com busca ativa a árvore começa aberta: o que foi achado poderia estar recolhido. */
    private search = { query: "", collapsed: new Set<string>() };
    private readonly files = new Map<string, TFile>();
    private readonly ids = new WeakMap<TFile, string>();
    private query: QueryContext | null = null;
    private ctx: ViewContext;
    /** Todas as linhas à vista, na ordem da tela (sem a de "+ Adicionar"). */
    private shown: ItemEntry[] = [];
    /** As mesmas e mais o que está dentro de itens recolhidos: a seleção vale para todas. */
    private all: TreeRow[] = [];
    private grouped = false;
    /** Campos da linha nova: um em cada coluna, os mesmos enquanto ela estiver aberta. */
    private draftUi: { draft: Draft; field: HTMLInputElement; type: HTMLSelectElement; } | null = null;
    private readonly rowActions = new WeakMap<HTMLElement, { box: HTMLElement; key: string; item: Item }>();
    private readonly headBox = createDiv({ cls: "wi-bases-lead" });
    private lastChecked: string | null = null;
    private dragging = false;
    private overlay: HTMLElement | null = null;
    private readonly foot = createDiv({ cls: "wi-bases-foot" });
    private readonly bulk = createDiv({ cls: "wi-bulk" });

    constructor(controller: QueryController, el: HTMLElement) {
      super(controller, el);
      this.app = this.itemsApp();
      this.ctx = this.makeContext([], null, false);
      this.takeController();
      // o clique é dos botões; sem isto o cabeçalho também ordenaria
      this.headBox.addEventListener("click", (e) => e.stopPropagation());
      this.foot.append(this.bulk);
      addButton(this.foot, () => this.openDraft(undefined));
      el.after(this.foot);
    }

    override onload(): void {
      super.onload();
      plugin.mounted.add(this);
      this.register(() => plugin.mounted.delete(this));
      this.register(plugin.subscribe(() => this.reload()));
      this.registerDomEvent(this.containerEl, "keydown", (e) => this.onKey(e), { capture: true });
      // soltar um arquivo aqui faria o Bases escrever propriedades na nota solta
      for (const type of ["dragover", "drop"] as const)
        this.registerDomEvent(this.scrollEl, type, (e) => e.stopPropagation(), { capture: true });
      void plugin.ready.then(() => this.reload());
    }

    override onunload(): void {
      super.onunload();
      this.foot.remove();
      this.overlay?.remove();
      const c = this.queryController;
      for (const k of ["runQuery", "getProperties"] as const) Reflect.deleteProperty(c, k);
      Reflect.deleteProperty(c.newItemMenu, "open");
      // sem isto a próxima view herdaria os itens: o Bases só refaz a consulta quando o filtro muda
      c.results.clear();
      c.queryState = "";
    }

    // ---------- dados ----------

    /** O Bases filtra, ordena, agrupa e busca sobre `results`: basta que os itens estejam lá no lugar dos arquivos. */
    private takeController(): void {
      const c = this.queryController;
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
      c.newItemMenu.open = async () => this.openDraft("first");
    }

    private reload(): void {
      const c: NativeController = this.queryController;
      const { query } = this;
      if (!query) return;
      const { index } = plugin.store;
      c.results.clear();
      for (const item of index.all()) {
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

    private entry(item: Item, wi: Partial<ItemEntry["wi"]> = {}): ItemEntry {
      const fields = wi.draft ? {} : allFields(item, plugin.store.index, LABELS);
      return makeEntry(this.query ?? {}, plugin.app, this.fileOf(item), fields, { item, depth: 0, hasKids: false, context: false, draft: false, ...wi });
    }

    /** O Bases identifica cada linha por um arquivo. Este só existe em memória. */
    private fileOf(item: Item): TFile {
      let file = this.files.get(item.id);
      if (!file) {
        file = Object.create(TFile.prototype) as TFile;
        file.vault = plugin.app.vault;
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

    /** Toda gravação da tabela nativa (célula, colar, limpar, desfazer) passa por aqui e vai para o store. */
    private itemsApp(): App {
      const { app } = plugin;
      const fileManager = Object.create(app.fileManager) as App["fileManager"];
      fileManager.processFrontMatter = async (file, fn) => {
        const id = this.ids.get(file);
        if (id === undefined) return app.fileManager.processFrontMatter(file, fn);
        const item = plugin.store.get(id);
        if (!item) {
          new Notice("Este item não existe mais.");
          return;
        }
        const before = editableFields(item, LABELS);
        const after: Fields = editableFields(item, LABELS);
        fn(after);
        const saved = guard(() => {
          const { patch, type } = toChange(item, before, after, LABELS);
          const cur = type && type !== item.type ? this.changeType(item, type) : item;
          return Object.keys(patch).length ? plugin.store.update(cur.id, patch) : cur;
        });
        // o Bases guarda este objeto para desfazer: tem de ser o que ficou gravado
        for (const k of Object.keys(after)) delete after[k];
        Object.assign(after, saved ? editableFields(saved, LABELS) : before);
        // recusado: a célula volta ao valor do item
        if (!saved) this.reload();
      };
      return Object.create(app, { fileManager: { value: fileManager } }) as App;
    }

    private changeType(item: Item, type: ItemType): Item {
      if (!plugin.store.index.typeChoices(item.id).includes(type)) throw new Error(`"${item.title}" não pode virar ${TYPE_LABEL[type].toLowerCase()} onde está.`);
      return plugin.store.changeType(item.id, type);
    }

    // ---------- desenho ----------

    override onDataUpdated(): void {
      if (this.dragging) return; // aplicado ao soltar
      const active = this.containerEl.ownerDocument.activeElement;
      const key = active instanceof HTMLElement && this.containerEl.contains(active) ? active.getAttribute("data-wi-key") : null;
      const { scrollTop } = this.scrollEl;
      const first = !this.rows.length;
      this.arrange();
      super.onDataUpdated();
      // o Bases guarda a rolagem como fração da altura, e ela pularia ao recolher ou criar
      if (!first) this.scrollEl.scrollTop = scrollTop;
      if (key) this.focusKey(key);
    }

    private arrange(): void {
      const { index } = plugin.store;
      const groups = this.data.groupedData;
      const matches = this.data.data as ItemEntry[];
      this.grouped = groups.length > 1 || !!groups[0]?.hasKey();
      const sorted = this.config.getSort().length > 0;
      const root = this.rootOf(matches);
      const collapsed = this.collapsed();
      const visible: ItemEntry[] = [];
      this.all = [];

      for (const g of groups) {
        const byId = new Map((g.entries as ItemEntry[]).map((e) => [e.wi.item.id, e]));
        const rows = arrangeTree(index, [...byId.keys()], { sorted, context: !this.grouped });
        this.all.push(...rows);
        // lista nova: a original é a que o Bases usa para contar e resumir
        g.entries = foldRows(rows, collapsed).map((r) => {
          const entry = byId.get(r.item.id) ?? this.entry(r.item);
          entry.wi = { ...r, draft: false };
          return entry;
        });
        visible.push(...(g.entries as ItemEntry[]));
      }
      this.shown = visible;
      this.ctx = this.makeContext(visible, root, sorted);
      const present = new Set(this.all.map((r) => r.item.id));
      for (const id of this.state.selected) if (!present.has(id)) this.state.selected.delete(id);
      this.placeDraft();
      this.drawBulk();
      this.drawHead();
    }

    /** No cabeçalho do nome, alinhados com os das linhas: selecionar tudo e recolher tudo. */
    private drawHead(): void {
      const box = this.headBox;
      box.empty();
      box.createSpan({ cls: "wi-drag-handle" }); // só o espaço da alça das linhas
      const check = box.createEl("input", { type: "checkbox", cls: "wi-check wi-check-all", attr: { "aria-label": "Selecionar tudo" } });
      check.addEventListener("click", () => {
        this.state.selected.clear();
        if (check.checked) for (const r of this.all) if (!r.context) this.state.selected.add(r.item.id);
        this.markSelection();
        this.drawBulk();
      });
      toggleAll(box, this.all.filter((r) => r.hasKids).map((r) => r.item.id), { collapsed: this.collapsed() }, () => this.redraw());
    }

    /** Dentro da nota de um projeto ou item, com a base mostrando só o que é dele, o item novo nasce nele. */
    private rootOf(matches: ItemEntry[]): string | null {
      const file = this.queryController.getCurrentFile();
      const id: unknown = file && plugin.app.metadataCache.getFileCache(file)?.frontmatter?.item_id;
      const { index } = plugin.store;
      if (typeof id !== "string" || !index.get(id)) return null;
      return matches.every((e) => e.wi.item.id === id || index.isDescendant(e.wi.item.id, id)) ? id : null;
    }

    private makeContext(rows: ItemEntry[], rootId: string | null, sorted: boolean): ViewContext {
      const columns = (this.config?.getOrder() ?? []).map((p) => COLUMN_NAMES[p.replace(/^note\./, "")]).filter((c): c is Column => !!c);
      return {
        plugin,
        config: { ...parseConfig(null), scope: rootId ?? "all", columns: ["title", ...columns] },
        rows: rows.map((e) => ({ item: e.wi.item, depth: e.wi.depth })),
        rootId,
        sourcePath: this.queryController.getCurrentFile()?.path ?? "",
        today: formatDate(new Date()),
        toolbar: null,
        state: this.state,
        // ordem e filtros são do Bases; aqui só importa saber se há ordem escolhida
        layout: { get: () => ({ sort: sorted ? { column: "title", desc: false } : null, filters: {}, widths: {} }), set: () => {} },
      };
    }

    private collapsed(): Set<string> {
      const query = this.queryController.getSearchQuery()?.trim() ?? "";
      if (query !== this.search.query) this.search = { query, collapsed: new Set() };
      return query ? this.search.collapsed : this.state.collapsed;
    }

    /** Redesenha já, sem reler os itens. */
    private redraw(): void {
      this.queryController.notifyView();
    }

    override updateVirtualDisplay(): void {
      super.updateVirtualDisplay();
      if (!this.data) return;
      for (const { el, entry } of this.rows) {
        const { item, context, draft } = entry.wi;
        const cls = draft ? "wi-draft-row" : [`wi-status-${item.status}`, context && "wi-context", isOverdue(item, this.ctx.today) && "wi-overdue"].filter(Boolean).join(" ");
        if (el.dataset.wiCls !== cls) {
          if (el.dataset.wiCls) el.removeClass(...el.dataset.wiCls.split(" "));
          el.addClass(...cls.split(" "));
          el.dataset.wiCls = cls;
        }
        el.dataset.id = draft ? "" : item.id;
        if (draft) this.rowActions.get(el)?.box.remove();
        else this.placeActions(el, item);
      }
      this.reserveActions();
      const name = this.header.cells.find((c) => c.prop === "note.title" || c.prop === "file.name")?.el.querySelector(".bases-table-header");
      if (name && this.headBox.parentElement !== name) name.prepend(this.headBox);
      this.markSelection();
      // a tabela nativa refaz a lista de filhos do painel a cada rolagem
      if (this.overlay && !this.overlay.isConnected) this.scrollEl.append(this.overlay);
    }

    /** Adicionar dentro e ⋯ no fim da linha. A tabela nativa só repõe as células, então eles voltam a cada desenho. */
    private placeActions(row: HTMLElement, item: Item): void {
      const key = String(this.ctx.rootId);
      let cur = this.rowActions.get(row);
      if (!cur || cur.item !== item || cur.key !== key) {
        cur?.box.remove();
        const box = createDiv({ cls: "wi-bases-actions" });
        // não tira o foco da linha aberta: ela seria gravada e fechada antes do clique chegar
        box.addEventListener("mousedown", (e) => e.preventDefault());
        this.drawActions(box, item);
        this.rowActions.set(row, (cur = { box, key, item }));
      }
      if (cur.box.parentElement !== row) row.append(cur.box);
    }

    /**
     * Garante espaço para os botões depois da última coluna, para não ficarem por cima dela.
     * min-width: a tabela nativa regrava `width` a cada rolagem, e encolher por um instante já puxa a rolagem de volta.
     */
    private reserveActions(): void {
      let columns = 0;
      for (const p of this.data.properties) columns += this.columnInfo[p]?.getWidth(this.minColWidth, this.maxColWidth) ?? 0;
      const width = `${Math.max(columns + ACTIONS_PX, this.scrollEl.clientWidth - 1)}px`;
      for (const el of [this.containerEl, this.theadEl, ...this.groups.map((g) => g.tableEl), ...this.rows.map((r) => r.el)]) el.style.minWidth = width;
    }

    override createRenderer(prop: BasesPropertyId, el: HTMLElement): CellRenderer {
      if (prop === "note.title" || prop === "file.name") return this.titleRenderer(el);
      if (!prop.startsWith("note.")) return this.hideOnDraft(super.createRenderer(prop, el), el);
      const name = prop.slice("note.".length);
      if (NATIVE.has(name)) return this.hideOnDraft(super.createRenderer(prop, el), el);
      return this.itemRenderer(name, el);
    }

    private hideOnDraft(cell: CellRenderer, el: HTMLElement): CellRenderer {
      const draw = cell.render.bind(cell);
      cell.render = (entry) => {
        el.toggleClass("wi-bases-off", entry.wi.draft);
        draw(entry);
      };
      return cell;
    }

    /** O editor de texto nativo, com alça, seta e ícones em volta. */
    private titleRenderer(el: HTMLElement): CellRenderer {
      el.addClass("wi-bases-title");
      const before = el.createDiv({ cls: "wi-bases-lead" });
      const cell = super.createRenderer("note.title", el.createDiv());
      const after = el.createDiv({ cls: "wi-bases-icons" });
      after.addEventListener("mousedown", (e) => e.preventDefault());
      const draftBox = el.createDiv({ cls: "wi-bases-draft" });
      const draw = cell.render.bind(cell);
      let last = "";
      let lastItem: Item | null = null;
      cell.render = (entry) => {
        const { item, depth, hasKids, draft } = entry.wi;
        draftBox.toggle(draft);
        cell.el.toggle(!draft);
        after.toggle(!draft);
        if (draft) {
          before.empty();
          last = "";
          draftBox.style.paddingInlineStart = `${depth * INDENT_EM + 3}em`;
          const ui = this.draftFields();
          if (ui && ui.field.parentElement !== draftBox) draftBox.append(ui.field);
          // sem a coluna Tipo, a escolha fica ao lado do nome
          if (ui && !this.data.properties.includes("note.type") && ui.type.parentElement !== draftBox) draftBox.append(ui.type);
          return;
        }
        draw(entry);
        cell.el.querySelector("[contenteditable]")?.setAttribute("data-wi-key", `title:${item.id}`);
        const folded = hasKids && this.collapsed().has(item.id);
        const { orphan, cycle } = plugin.store.index.pathOf(item.id);
        const key = [depth, hasKids, folded, this.canDrag(), orphan, cycle, this.ctx.rootId].join();
        // os botões guardam o item: valem enquanto ele for o mesmo objeto
        if (key === last && item === lastItem) return;
        last = key;
        lastItem = item;
        before.empty();
        after.empty();
        this.drawLead(before, entry, folded);
        noteButton(after, item, this.ctx);
        this.iconButton(after, "arrow-up-right", "Abrir no painel", () => void editItem(plugin, item));
      };
      return cell;
    }

    private drawLead(box: HTMLElement, entry: ItemEntry, folded: boolean): void {
      const { item, depth, hasKids } = entry.wi;
      const handle = box.createSpan({ cls: "wi-drag-handle" });
      setIcon(handle, "grip-vertical");
      handle.toggleClass("wi-off", !this.canDrag());
      handle.addEventListener("pointerdown", (e) => {
        if (this.canDrag()) this.startDrag(e, item);
        else new Notice(`Para arrastar, tire ${this.grouped ? "o agrupamento" : "a ordenação"} desta visualização.`);
      });
      const check = box.createEl("input", { type: "checkbox", cls: "wi-check", attr: { "aria-label": `Selecionar ${item.title}`, tabindex: "-1" } });
      check.addEventListener("click", (e) => this.toggleSelected(item.id, check.checked, e.shiftKey));
      box.createSpan().style.width = `${depth * INDENT_EM}em`;
      treeToggle(box, hasKids ? folded : null, () => {
        const set = this.collapsed();
        if (!set.delete(item.id)) set.add(item.id);
        this.redraw();
      });
      typeIcon(box, item.type);
      orphanMark(box, plugin.store.index, item);
    }

    private iconButton(box: HTMLElement, icon: string, label: string, run: () => void): HTMLElement {
      const b = box.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label } });
      setIcon(b, icon);
      b.addEventListener("click", run);
      return b;
    }

    private drawActions(box: HTMLElement, item: Item): void {
      if (creatableTypes(this.ctx, item.id).length) {
        this.iconButton(box, "list-end", "Adicionar dentro, no fim", () => this.openDraft("last", item.id)).addClass("wi-add-inside");
        this.iconButton(box, "list-start", "Adicionar dentro, no início", () => this.openDraft("first", item.id)).addClass("wi-add-inside");
      }
      menuButton(box, item, this.ctx);
    }

    /** Colunas que não têm editor nativo adequado: escolha por menu, dependências e texto só de leitura. */
    private itemRenderer(name: string, el: HTMLElement): CellRenderer {
      const box = el.createDiv({ cls: "wi-bases-text" });
      let entry: ItemEntry | null = null;
      const choose = name === "status" || name === "type" ? () => entry && !entry.wi.draft && this.chooseMenu(name, entry, box) : null;
      if (choose) {
        box.addClass("mod-choice");
        el.addEventListener("click", choose);
      }
      return {
        el: box,
        propertyEditor: choose ? { focus: choose } : null,
        render: (next) => {
          entry = next;
          const ui = next.wi.draft && name === "type" ? this.draftFields() : null;
          el.toggleClass("wi-bases-off", next.wi.draft && !ui);
          if (ui && ui.type.parentElement === box) return;
          box.empty();
          if (ui) box.append(ui.type);
          if (next.wi.draft) return;
          if (name === "depends") renderDepends(box, next.wi.item, plugin);
          else {
            const v = next.frontmatter[name];
            box.setText(v === null || v === undefined ? "" : String(v));
            box.title = choose ? "" : box.getText();
          }
        },
      };
    }

    private chooseMenu(name: "status" | "type", entry: ItemEntry, el: HTMLElement): void {
      const { item } = entry.wi;
      const options: [Status | ItemType, string][] =
        name === "status"
          ? STATUSES.map((s) => [s, STATUS_LABEL[s]])
          : ITEM_TYPES.filter((t) => plugin.store.index.typeChoices(item.id).includes(t)).map((t) => [t, TYPE_LABEL[t]]);
      const menu = new Menu();
      for (const [value, label] of options)
        menu.addItem((m) =>
          m
            .setTitle(label)
            .setChecked(item[name] === value)
            // pelo caminho nativo, para entrar no desfazer da tabela
            .onClick(() => void this.updateProperty(entry.file, name, label)),
        );
      const r = el.getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom }, el.ownerDocument);
    }

    private focusKey(key: string): void {
      const el = this.containerEl.querySelector<HTMLElement>(`[data-wi-key="${CSS.escape(key)}"]`);
      if (el && el !== el.ownerDocument.activeElement) el.focus({ preventScroll: true });
    }

    // ---------- "+ Adicionar" ----------

    private openDraft(place: Draft["place"], parent?: string): void {
      const cur = this.state.draft;
      if (!cur || cur.parent !== parent || cur.place !== place) {
        if (cur) saveDraft(this.ctx, cur);
        const inside = parent ?? this.ctx.rootId;
        const types = creatableTypes(this.ctx, inside);
        if (!types.length) return;
        if (inside) this.collapsed().delete(inside);
        this.state.draft = newDraft(this.ctx, types, { parent, place });
        this.redraw();
      }
      this.revealDraft();
    }

    private placeDraft(): void {
      const { draft } = this.state;
      const groups = this.data.groupedData;
      const last = groups[groups.length - 1];
      if (!draft) return;
      if (!last) {
        this.state.draft = null;
        return;
      }
      let entries = (draft.place === "first" && !draft.parent ? groups[0] : last).entries as ItemEntry[];
      let at = draft.place === "first" ? 0 : entries.length;
      let depth = 0;
      if (draft.parent) {
        const group = groups.find((g) => (g.entries as ItemEntry[]).some((e) => e.wi.item.id === draft.parent));
        if (!group) {
          this.state.draft = null; // o item em que ela estava saiu da tela
          return;
        }
        entries = group.entries as ItemEntry[];
        const i = entries.findIndex((e) => e.wi.item.id === draft.parent);
        depth = entries[i].wi.depth + 1;
        at = i + 1;
        if (draft.place !== "first") while (at < entries.length && entries[at].wi.depth >= depth) at++;
      }
      const item: Item = {
        id: "wi-draft", type: draft.type, parent_id: null, title: "", status: "todo", start: null, end: null, tags: [], note: null, event_id: null,
        created: "", updated: "", deleted: false, depends_on: [], order: null, description: null, category: null,
      };
      entries.splice(at, 0, this.entry(item, { depth, draft: true }));
    }

    private draftFields(): { field: HTMLInputElement; type: HTMLSelectElement } | null {
      const { draft } = this.state;
      if (!draft) return null;
      if (this.draftUi?.draft !== draft) {
        const box = createDiv();
        const field = draftTitle(box, draft);
        const type = draftType(box, draft, creatableTypes(this.ctx, draft.parent ?? this.ctx.rootId));
        type.removeClass("wi-cell-input"); // fica só o `dropdown` do Obsidian
        this.draftUi = { draft, field, type };
        this.bindDraftFields(draft, field, type);
      }
      return this.draftUi;
    }

    /**
     * Mesmo comportamento de `bindDraft`: Enter grava e continua, sair grava o que tem nome, Esc descarta.
     * Não dá para usá-lo: ele fecha pelo elemento que contém os dois campos, e aqui esse elemento é uma linha que o Bases recicla.
     */
    private bindDraftFields(draft: Draft, field: HTMLInputElement, type: HTMLSelectElement): void {
      const close = () => {
        this.state.draft = null;
        this.draftUi = null;
        this.redraw();
      };
      field.addEventListener("input", () => (draft.title = field.value));
      type.addEventListener("change", () => {
        draft.type = ITEM_TYPES.find((t) => t === type.value) ?? draft.type;
        field.focus();
      });
      const fields: HTMLElement[] = [field, type];
      for (const el of fields) {
        el.addEventListener("keydown", (e) => {
          // Tab vai do nome ao tipo; a tabela nativa o usaria para trocar de célula
          e.stopPropagation();
          if (e.key === "Escape") close();
          else if (e.key === "Enter" && !e.isComposing && el === field) {
            e.preventDefault();
            if (saveDraft(this.ctx, draft)) field.value = "";
          }
        });
        el.addEventListener("focusout", () => {
          window.setTimeout(() => {
            const { activeElement } = el.ownerDocument;
            if (this.state.draft !== draft || !field.isConnected || activeElement === field || activeElement === type) return;
            if (draft.title.trim() && !saveDraft(this.ctx, draft)) return; // recusado: continua aberta com o texto
            close();
          }, 0);
        });
      }
    }

    private revealDraft(): void {
      const groupIdx = this.data.groupedData.findIndex((g) => (g.entries as ItemEntry[]).some((e) => e.wi.draft));
      if (groupIdx < 0) return;
      const row = (this.data.groupedData[groupIdx].entries as ItemEntry[]).findIndex((e) => e.wi.draft);
      const mark = this.groups[groupIdx].tbodyEl.createDiv();
      const h = this.rowHeight();
      mark.setCssStyles({ position: "absolute", top: `${row * h}px`, height: `${h}px`, width: "1px" });
      mark.scrollIntoView({ block: "nearest" });
      mark.remove();
      this.updateVirtualDisplay();
      this.focusKey("draft");
    }

    // ---------- seleção ----------

    private toggleSelected(id: string, on: boolean, range: boolean): void {
      const ids = this.shown.filter((e) => !e.wi.context || e.wi.item.id === id).map((e) => e.wi.item.id);
      const to = ids.indexOf(id);
      const from = range && this.lastChecked ? ids.indexOf(this.lastChecked) : to;
      for (const x of ids.slice(Math.min(from < 0 ? to : from, to), Math.max(from, to) + 1)) {
        if (on) this.state.selected.add(x);
        else this.state.selected.delete(x);
      }
      this.lastChecked = id;
      this.markSelection();
      this.drawBulk();
    }

    private markSelection(): void {
      for (const { el, entry } of this.rows) {
        const on = !entry.wi.draft && this.state.selected.has(entry.wi.item.id);
        el.toggleClass("wi-selected", on);
        const box = el.querySelector<HTMLInputElement>(".wi-check");
        if (box) box.checked = on;
      }
      const { selected } = this.state;
      const matches = this.all.filter((r) => !r.context);
      const head = this.headBox.querySelector<HTMLInputElement>(".wi-check-all");
      if (head) {
        head.checked = matches.length > 0 && matches.every((r) => selected.has(r.item.id));
        head.indeterminate = selected.size > 0 && !head.checked;
      }
      this.scrollEl.toggleClass("wi-has-selection", selected.size > 0);
    }

    private selectedItems(): Item[] {
      return this.all.map((r) => r.item).filter((i) => this.state.selected.has(i.id));
    }

    private setStatus(items: Item[], status: Status): Promise<void> {
      // uma transação só: um desfazer volta todos
      return this.createTransaction(async (changes) => {
        for (const item of items) {
          const file = this.fileOf(item);
          await this.app.fileManager.processFrontMatter(file, (fm: Fields) => {
            changes.push({ file, start: { ...fm }, end: fm });
            fm.status = STATUS_LABEL[status];
          });
        }
      });
    }

    private bulkMenu(menu: Menu, items: Item[]): void {
      const top = () => plugin.store.index.topmost(items.map((i) => i.id));
      for (const s of STATUSES) menu.addItem((m) => m.setSection("status").setTitle(STATUS_LABEL[s]).onClick(() => void this.setStatus(items, s)));
      menu.addItem((m) => m.setSection("action").setTitle("Mover para…").setIcon("folder-input").onClick(() => moveItem(plugin, ...top())));
      menu.addItem((m) => m.setSection("danger").setTitle("Excluir").setIcon("trash-2").setWarning(true).onClick(() => confirmDeleteMany(plugin, top())));
    }

    private drawBulk(): void {
      const n = this.selectedItems().length;
      this.bulk.empty();
      if (!n) return;
      this.bulk.createSpan({ cls: "wi-bulk-count", text: n === 1 ? "1 selecionado" : `${n} selecionados` });
      const status = this.bulk.createEl("select", { cls: "dropdown", attr: { "aria-label": "Mudar status" } });
      status.createEl("option", { value: "", text: "Status…" });
      for (const x of STATUSES) status.createEl("option", { value: x, text: STATUS_LABEL[x] });
      status.addEventListener("change", () => {
        const next = STATUSES.find((x) => x === status.value);
        if (next) void this.setStatus(this.selectedItems(), next);
      });
      const button = (icon: string, text: string, run: (items: Item[]) => void) => {
        const b = this.bulk.createEl("button", { cls: "wi-add-child-btn" });
        setIcon(b.createSpan({ cls: "wi-btn-icon" }), icon);
        b.createSpan({ text });
        b.addEventListener("click", () => run(plugin.store.index.topmost(this.selectedItems().map((i) => i.id))));
        return b;
      };
      button("folder-input", "Mover para…", (items) => moveItem(plugin, ...items));
      button("trash-2", "Excluir", (items) => confirmDeleteMany(plugin, items)).addClass("mod-warning");
      const clear = this.bulk.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Limpar seleção" } });
      setIcon(clear, "x");
      clear.addEventListener("click", () => {
        this.state.selected.clear();
        this.markSelection();
        this.drawBulk();
      });
    }

    // ---------- teclado, menu e arraste ----------

    private onKey(e: KeyboardEvent): void {
      if (e.isComposing) return;
      const target = e.target as HTMLElement;
      const key = target.getAttribute("data-wi-key");
      if (e.key === "Tab" && key?.startsWith("title:")) {
        const item = plugin.store.get(key.slice("title:".length));
        if (!item) return;
        e.preventDefault();
        e.stopPropagation();
        // o editor nativo grava ao perder o foco; o recuo vem depois, com o nome novo
        target.blur();
        window.setTimeout(() => {
          const cur = plugin.store.get(item.id);
          if (!cur) return;
          (e.shiftKey ? outdent : indent1)(cur, this.ctx);
          window.setTimeout(() => this.focusKey(key), 120);
        }, 0);
      } else if (e.key === "Enter" && target === this.containerEl && this.activeCell && !this.selection) {
        // status e tipo: o Enter nativo só conhece os editores dele
        const entry = this.data.groupedData[this.activeCell.groupIdx]?.entries[this.activeCell.row];
        const cell = this.rows.find((r) => r.entry === entry)?.cells[this.activeCell.column];
        if (cell?.prop !== "note.status" && cell?.prop !== "note.type") return;
        e.preventDefault();
        e.stopPropagation();
        cell.renderer.propertyEditor?.focus();
      }
    }

    override onTableSelectionStart(e: PointerEvent, cell: HTMLElement): void {
      if ((e.target as HTMLElement).closest("button, input, select, .wi-drag-handle, .wi-tree-toggle")) return;
      super.onTableSelectionStart(e, cell);
    }

    override onTableCellContextmenu(e: MouseEvent, cell: HTMLElement): void {
      const entry = this.rows.find((r) => r.el.contains(cell))?.entry;
      if (!entry || entry.wi.draft || (e.target as HTMLElement).closest(":focus")) return;
      e.preventDefault();
      e.stopPropagation();
      const menu = new Menu();
      const sel = this.selection;
      const block = sel ? (this.data.groupedData[sel.groupIdx].entries.slice(sel.top, sel.bottom + 1) as ItemEntry[]).filter((x) => !x.wi.draft) : [];
      if (sel && block.includes(entry)) {
        this.bulkMenu(menu, block.map((x) => x.wi.item));
        menu.addItem((m) => m.setSection("action").setTitle("Limpar células").setIcon("eraser").onClick(() => void this.clearSelectedCells()));
      } else if (this.state.selected.has(entry.wi.item.id) && this.state.selected.size > 1) this.bulkMenu(menu, this.selectedItems());
      else fillItemMenu(menu, entry.wi.item, this.ctx);
      menu.showAtMouseEvent(e);
    }

    private rowHeight(): number {
      return this.getRowBaseHeight() * this.getRowHeightMult();
    }

    /** Agrupada ou ordenada por uma coluna, a posição na tela não é a posição manual. */
    private canDrag(): boolean {
      return !this.grouped && !this.ctx.layout.get().sort;
    }

    private startDrag(e: PointerEvent, item: Item): void {
      const body = this.groups[0]?.tbodyEl;
      if (e.button !== 0 || !body || this.dragging) return;
      const handle = e.currentTarget as HTMLElement;
      const doc = handle.ownerDocument;
      const h = this.rowHeight();
      const box = body.getBoundingClientRect();
      const panel = this.scrollEl.getBoundingClientRect();
      const overlay = this.scrollEl.createDiv({ cls: "wi-bases-drag" });
      overlay.setCssStyles({
        top: `${box.top - panel.top + this.scrollEl.scrollTop - this.scrollEl.clientTop}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        fontSize: getComputedStyle(handle).fontSize,
      });
      if (getComputedStyle(this.scrollEl).position === "static") this.scrollEl.style.position = "relative";
      const toggle = handle.parentElement?.querySelector(".wi-tree-toggle")?.getBoundingClientRect();
      const rows: DragRow[] = this.shown.map(({ wi }, i) => {
        const tr = overlay.createDiv({ cls: "wi-bases-band" });
        tr.setCssStyles({ top: `${i * h}px`, height: `${h}px` });
        if (wi.item.id === item.id && toggle) {
          const mark = tr.createSpan({ cls: "wi-tree-toggle" });
          mark.setCssStyles({ position: "absolute", insetInlineStart: `${toggle.left - box.left}px` });
        }
        return { item: wi.item, depth: wi.depth, tr };
      });
      this.overlay = overlay;
      this.dragging = true;
      startRowDrag(e, item, rows, overlay, this.ctx, 0, undefined, true);
      const end = (up: PointerEvent) => {
        if (up.pointerId !== e.pointerId) return;
        doc.removeEventListener("pointerup", end);
        doc.removeEventListener("pointercancel", end);
        overlay.remove();
        this.overlay = null;
        this.dragging = false;
        this.reload();
      };
      doc.addEventListener("pointerup", end);
      doc.addEventListener("pointercancel", end);
    }
  };
}
