// Tabela do Bases com os itens do store: herda da tabela nativa e acrescenta hierarquia, botões e arraste.
import { type Menu, Notice, setIcon, type App, type BasesAllOptions, type BasesEntryGroup, type BasesPropertyId, type QueryController } from "obsidian";
import { parseConfig, type Column } from "../blocks/config";
import type WorkItemsPlugin from "../main";
import { formatDate, parseDate } from "../model/dates";
import { ganttSpan } from "../model/calendar";
import { isOverdue, keepOrder, rememberOrder } from "../model/query";
import { ITEM_TYPES, type Item, type ItemType, type Status } from "../model/types";
import { confirmDeleteMany, editItem, moveItem } from "../ui/actions";
import { renderDepends } from "../ui/fields";
import { undoLast } from "../ui/undo";
import { draftTitle, draftType, newDraft, saveDraft } from "../views/draft";
import { TYPE_LABEL, creatableTypes, fillItemMenu, guard, menuButton, noteButton, orphanMark, treeToggle, typeIcon,
  type Draft, type ViewContext, type ViewState,
  statusKey,
  statusLabel,
} from "../views/shared";
import { INDENT_EM, indent1, outdent, startRowDrag, toggleAll, toggleGroups, type DragRow } from "../views/table";
import { slotDays } from "../model/slots";
import { arrangeTree, foldRows, type TreeRow } from "./arrange";
import { CALCULATED, editableFields, toChange, type Fields } from "./fields";
import { foldGroups, groupCollapsed, groupProperty, newButton, type CellRenderer, type ItemEntry, type NativeTableClass, type Transaction } from "./internals";
import { tableColumnSize } from "./boards";
import { Timeline } from "./timeline";
import type { PlacedRow } from "../views/gantt";
import { ItemSource, LABELS, labelsOf, type BaseStates } from "./source";
import { newMenu } from "../ui/menu";

export const TABLE_VIEW = "work-items-table";
/** Largura da tabela no Cronograma, na configuração da visualização. */
const SPLIT_KEY = "split";
/** `false` recolhe a tabela do Cronograma. */
const TABLE_KEY = "show_table";
export const TABLE_OPTION: BasesAllOptions = { type: "toggle", key: TABLE_KEY, displayName: "Mostrar a tabela", default: true };
/** Colunas com o editor nativo do Bases. */
const NATIVE = new Set(["start", "end", "description"]);
/** O que a célula do nome tem além do texto: alça, caixa, seta, ícones e botões. */
const NAME_EXTRAS_PX = 200;
/** Com menos que isto, os botões da linha só ocupam lugar com o cursor nela: o nome precisa do espaço. */
const NARROW_NAME_PX = 380;
const COLUMN_NAMES: Partial<Record<string, Column>> = { type: "type", status: "status", depends: "depends", note: "note" };

export function itemsTableClass(Native: NativeTableClass, plugin: WorkItemsPlugin, states: BaseStates, type: string, timeline: boolean): NativeTableClass {
  return class ItemsTable extends Native {
    override type = type;
    /** As datas ao lado, no Cronograma. */
    private readonly dates: Timeline | null;
    /** Conta as mudanças nos itens, para as datas saberem quando refazer tudo. */
    private version = 0;
    /** Itens sem data que o Cronograma escondeu. */
    private undated = 0;
    /** Uma atualização chegou durante o arraste de uma barra. */
    private missed = false;
    private orderKey = "";
    private readonly source: ItemSource;
    /** Com busca ativa a árvore começa aberta: o que foi achado poderia estar recolhido. */
    private search = { query: "", collapsed: new Set<string>() };
    private ctx: ViewContext;
    /** Todas as linhas à vista, na ordem da tela (sem a de "+ Adicionar"). */
    private shown: ItemEntry[] = [];
    /** As mesmas e mais o que está dentro de itens recolhidos: a seleção vale para todas. */
    private all: TreeRow[] = [];
    private grouped = false;
    /** Campos da linha nova: um em cada coluna, os mesmos enquanto ela estiver aberta. */
    private draftUi: { draft: Draft; field: HTMLInputElement; type: HTMLSelectElement; } | null = null;
    /** Largura automática do nome, já com os extras. */
    private nameWidth = 0;
    private readonly headBox = createDiv({ cls: "wi-bases-lead" });
    private lastChecked: string | null = null;
    private dragging = false;
    private overlay: HTMLElement | null = null;
    /** Cronograma: o que as colunas deixam livre no painel da tabela, e fica com o nome. */
    private spare = 0;
    /** As colunas cuja largura já passa por `fitColumns`. */
    private readonly fitted = new WeakSet<object>();
    private readonly foot = createDiv({ cls: "wi-bases-foot" });
    private readonly bulk = createDiv({ cls: "wi-bulk" });
    private readonly undatedNote = createSpan({ cls: "wi-muted wi-gantt-note" });

    constructor(controller: QueryController, el: HTMLElement) {
      const dates = timeline
        ? new Timeline(el, {
            resize: () => this.updateVirtualDisplay(),
            save: (width) => this.config.set(SPLIT_KEY, width),
            idle: () => {
              if (this.missed) this.source.reload();
              this.missed = false;
            },
          })
        : null;
      super(controller, dates?.table ?? el);
      this.dates = dates;
      this.containerEl.addClass("wi-bases-table");
      this.source = new ItemSource(plugin, controller, states, () => this.openDraft("first"));
      this.app = this.itemsApp();
      this.ctx = this.makeContext([], null, false);
      // o clique é dos botões; sem isto o cabeçalho também ordenaria
      this.headBox.addEventListener("click", (e) => e.stopPropagation());
      newButton(this.queryController, this.foot, () => this.openDraft(undefined));
      this.foot.append(this.bulk);
      if (timeline) this.foot.append(this.undatedNote);
      el.after(this.foot);
    }

    private get state(): ViewState {
      return this.source.state;
    }

    /** Cronograma com a tabela recolhida. */
    private get rail(): boolean {
      return !!this.dates && this.config?.get(TABLE_KEY) === false && this.data.properties.includes("note.title");
    }

    override onload(): void {
      super.onload();
      plugin.mounted.add(this);
      this.register(() => plugin.mounted.delete(this));
      this.register(plugin.subscribe(() => this.source.reload()));
      this.registerDomEvent(this.containerEl, "keydown", (e) => this.onKey(e), { capture: true });
      // soltar um arquivo aqui faria o Bases escrever propriedades na nota solta
      for (const type of ["dragover", "drop"] as const)
        this.registerDomEvent(this.scrollEl, type, (e) => e.stopPropagation(), { capture: true });
      void plugin.ready.then(() => this.source.reload());
    }

    override onunload(): void {
      super.onunload();
      this.scrollEl.removeClass("wi-has-selection", "wi-narrow-name"); // o contêiner fica para a próxima view
      this.foot.remove();
      this.dates?.remove();
      this.overlay?.remove();
      this.source.release();
    }

    // ---------- dados ----------

    /** Toda gravação da tabela nativa (célula, colar, limpar, desfazer) passa por aqui e vai para o store. */
    private itemsApp(): App {
      const { app } = plugin;
      const fileManager = Object.create(app.fileManager) as App["fileManager"];
      fileManager.processFrontMatter = async (file, fn) => {
        const id = this.source.idOf(file);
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
          const { patch, type } = toChange(item, before, after, labelsOf(plugin));
          const cur = type && type !== item.type ? this.changeType(item, type) : item;
          return Object.keys(patch).length ? plugin.store.update(cur.id, patch) : cur;
        });
        // o Bases guarda este objeto para desfazer: tem de ser o que ficou gravado
        for (const k of Object.keys(after)) delete after[k];
        Object.assign(after, saved ? editableFields(saved, LABELS) : before);
        // recusado: a célula volta ao valor do item
        if (!saved) this.source.reload();
      };
      // o do controlador já traz os tipos das propriedades dos itens: é deles o ícone de cada coluna
      return Object.create(this.queryController.app, { fileManager: { value: fileManager } }) as App;
    }

    /** Colar, limpar e mudar em lote: um desfazer só. */
    override createTransaction(run: (changes: Transaction["changes"]) => Promise<void>): Promise<void> {
      return plugin.store.together(() => super.createTransaction(run));
    }

    // o histórico é o do store, que tem também o que não é célula: criar, mover, excluir, arrastar datas
    override async undoTransaction(): Promise<void> {
      undoLast(plugin);
    }

    override async redoTransaction(): Promise<void> {
      undoLast(plugin, true);
    }

    private changeType(item: Item, type: ItemType): Item {
      if (!plugin.store.index.typeChoices(item.id).includes(type)) throw new Error(`"${item.title}" não pode virar ${TYPE_LABEL[type].toLowerCase()} onde está.`);
      return plugin.store.changeType(item.id, type);
    }

    // ---------- desenho ----------

    override onDataUpdated(): void {
      if (this.dragging) return; // aplicado ao soltar
      if (this.dates?.busy) {
        this.missed = true;
        return;
      }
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
      const root = this.source.rootOf(matches.map((e) => e.wi.item));
      const collapsed = this.collapsed();
      const visible: ItemEntry[] = [];
      this.all = [];
      this.undated = 0;
      this.version++;
      const undatedOff = !!this.dates && this.config.get("show_undated") === false;
      if (this.dates) {
        const c = this.queryController;
        const orderKey = JSON.stringify([c.viewName, this.config.getSort(), c.getSearchQuery(), groupProperty(this)]);
        if (orderKey !== this.orderKey) this.state.ganttOrder.clear();
        this.orderKey = orderKey;
      }

      for (const g of groups) {
        const byId = new Map((g.entries as ItemEntry[]).map((e) => [e.wi.item.id, e]));
        let ids = [...byId.keys()];
        if (undatedOff) {
          // o recém-criado nasce sem data, e sumiria ao ser gravado
          ids = ids.filter((id) => this.state.filtered.fresh.has(id) || ganttSpan((byId.get(id) as ItemEntry).wi.item).shape !== "none" || slotDays((byId.get(id) as ItemEntry).wi.item).length > 0);
          this.undated += byId.size - ids.length;
        }
        let rows = arrangeTree(index, ids, { sorted, context: !this.grouped && !undatedOff, hidden: this.source.hidden });
        if (this.dates) rows = keepOrder(rows, this.state.ganttOrder);
        this.all.push(...rows);
        // lista nova: a original é a que o Bases usa para contar e resumir
        g.entries = foldRows(rows, collapsed).map((r) => {
          const entry = byId.get(r.item.id) ?? this.source.entry(r.item);
          entry.wi = { ...r, draft: false };
          return entry;
        });
        visible.push(...(g.entries as ItemEntry[]));
      }
      this.shown = visible;
      if (this.dates) rememberOrder(this.all, this.state.ganttOrder);
      this.undatedNote.setText(this.undated ? `${this.undated} sem data (ocultos)` : "");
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
      const place = box.createSpan({ cls: "wi-drag-handle" }); // só o espaço da alça das linhas
      const { rail } = this;
      // no Cronograma não há caixa de seleção, e o canto é do botão que esconde a tabela
      if (this.dates)
        this.iconButton(place, rail ? "panel-left-open" : "panel-left-close", rail ? "Mostrar a tabela" : "Esconder a tabela", () => this.config.set(TABLE_KEY, rail)).addClass("wi-rail-toggle");
      if (this.grouped)
        toggleGroups(this.dates ? box : place, this.data.groupedData.some((g) => groupCollapsed(this, g)), (collapse) => {
          foldGroups(this, collapse);
          this.redraw();
        });
      if (!this.dates) {
        const check = box.createEl("input", { type: "checkbox", cls: "wi-check wi-check-all", attr: { "aria-label": "Selecionar tudo" } });
        check.addEventListener("click", () => {
          this.state.selected.clear();
          if (check.checked) for (const r of this.all) if (!r.context) this.state.selected.add(r.item.id);
          this.markSelection();
          this.drawBulk();
        });
      }
      toggleAll(box, this.all.filter((r) => r.hasKids).map((r) => r.item.id), { collapsed: this.collapsed() }, () => this.redraw());
    }

    private makeContext(rows: ItemEntry[], rootId: string | null, sorted: boolean): ViewContext {
      const columns = (this.config?.getOrder() ?? []).map((p) => COLUMN_NAMES[p.replace(/^note\./, "")]).filter((c): c is Column => !!c);
      return {
        plugin,
        owner: this,
        saveMode: () => {},
        config: { ...parseConfig(null), scope: rootId ?? "all", columns: ["title", ...columns] },
        rows: rows.map((e) => ({ item: e.wi.item, depth: e.wi.depth })),
        rootId,
        sourcePath: this.queryController.getCurrentFile()?.path ?? "",
        today: formatDate(new Date()),
        toolbar: null,
        onScreen: ["note", "child", ...(columns.includes("depends") ? (["depends"] as const) : [])],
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

    override onGroupCollapsedChange(group: BasesEntryGroup): void {
      super.onGroupCollapsedChange(group);
      this.drawHead();
    }

    override updateVirtualDisplay(): void {
      super.updateVirtualDisplay();
      if (!this.data) return;
      if (this.fitName()) super.updateVirtualDisplay();
      for (const { el, entry } of this.rows) {
        const { item, context, draft } = entry.wi;
        const cls = draft ? "wi-draft-row" : [`wi-status-${statusKey(plugin, item.status)}`, context && "wi-context", isOverdue(plugin.store.index, item, this.ctx.today) && "wi-overdue"].filter(Boolean).join(" ");
        if (el.dataset.wiCls !== cls) {
          if (el.dataset.wiCls) el.removeClass(...el.dataset.wiCls.split(" "));
          el.addClass(...cls.split(" "));
          el.dataset.wiCls = cls;
        }
        el.dataset.id = draft ? "" : item.id;
      }
      // o ícone das fórmulas do Bases: estas colunas são contas, não campos para preencher
      for (const { prop, el } of this.header.cells) {
        const calculated = CALCULATED.has(prop.replace(/^note\./, ""));
        const icon = el.querySelector<HTMLElement>(".bases-table-header-icon");
        if (calculated && icon) setIcon(icon, "lucide-square-function");
        el.title = calculated ? "Calculado sozinho pelo que está dentro do item" : "";
      }
      const title = this.header.cells.find((c) => c.prop === "note.title")?.el;
      // pela largura na tela: ela pode esticar até a borda
      this.scrollEl.toggleClass("wi-narrow-name", !!title && title.offsetWidth < NARROW_NAME_PX);
      const name = this.dates && this.rail ? this.dates.corner : title?.querySelector(".bases-table-header");
      if (name && this.headBox.parentElement !== name) name.prepend(this.headBox);
      this.markSelection();
      // a tabela nativa refaz a lista de filhos do painel a cada rolagem
      if (this.overlay && !this.overlay.isConnected) this.scrollEl.append(this.overlay);
      this.drawDates();
    }

    /** Largura da coluna do nome e, no Cronograma, a da tabela. Devolve se algo mudou. */
    private fitName(): boolean {
      const name = this.columnInfo["note.title"];
      const { dates, rail } = this;
      if (dates) this.fitColumns();
      if (!name) return dates?.fit(this.columnsWidth(), this.config.get(SPLIT_KEY), false) ?? false;
      const before = name.getWidth(this.minColWidth, this.maxColWidth);
      this.spare = 0;
      if (!name.customWidth) {
        if (dates) name.customWidth = tableColumnSize(this.queryController.query?.views.find((v) => v.type === TABLE_VIEW)?.get("columnSize"));
        // a tabela nativa só mede o texto
        else if (name.contentWidth && name.contentWidth !== this.nameWidth) this.nameWidth = name.contentWidth += NAME_EXTRAS_PX;
      }
      const moved = dates?.fit(this.columnsWidth(), this.config.get(SPLIT_KEY), rail) ?? false;
      // o pixel a menos é o mesmo que a tabela nativa deixa ao esticar a última coluna
      if (dates && !rail) this.spare = Math.max(0, dates.table.clientWidth - 1 - this.columnsWidth());
      return name.getWidth(this.minColWidth, this.maxColWidth) !== before || moved;
    }

    /** Cronograma: a coluna do nome fica com a sobra. */
    private fitColumns(): void {
      for (const p of this.data.properties) {
        const info = this.columnInfo[p];
        if (!info || this.fitted.has(info)) continue;
        this.fitted.add(info);
        const own = info.getWidth.bind(info);
        const isName = p === "note.title";
        info.getWidth = (min, max) => own(min, max) + (isName ? this.spare : 0);
      }
    }

    // ---------- datas (Cronograma) ----------

    private drawDates(): void {
      if (!this.dates || !this.containerEl.isShown()) return;
      const h = this.rowHeight();
      const { top: origin, height } = this.containerEl.getBoundingClientRect();
      const rows: (PlacedRow & { folded: boolean | null })[] = [];
      const collapsed = this.collapsed();
      const bands: { top: number; height: number }[] = [];
      const groups: { top: number; height: number; name: string; folded: boolean; toggle: () => void }[] = [];
      this.data.groupedData.forEach((g, i) => {
        const heading = this.groups[i].tableEl.querySelector(".bases-group-heading");
        if (heading) {
          const box = heading.getBoundingClientRect();
          groups.push({
            top: Math.round(box.top - origin),
            height: box.height,
            name: heading.querySelector(".bases-group-value")?.textContent ?? "",
            folded: groupCollapsed(this, g),
            toggle: () => this.groups[i]?.tableEl.querySelector<HTMLElement>(".bases-group-heading")?.click(),
          });
        }
        if (groupCollapsed(this, g)) return;
        const top = Math.round(this.groups[i].tbodyEl.getBoundingClientRect().top - origin);
        const entries = g.entries as ItemEntry[];
        bands.push({ top, height: entries.length * h });
        entries.forEach(({ wi }, n) => {
          if (!wi.draft) rows.push({ item: wi.item, span: ganttSpan(wi.item), y: top + (n + 0.5) * h, folded: wi.hasKids ? collapsed.has(wi.item.id) : null });
        });
      });
      const { zoom, color_by } = parseConfig({ view: "gantt", zoom: this.config.get("zoom") ?? undefined, color_by: this.config.get("color_by") ?? undefined });
      this.ctx.config.color_by = color_by;
      this.ctx.dragRow = (e, item) => this.dragOrExplain(e, item, true);
      this.dates.draw({
        version: this.version,
        view: this.queryController.viewName,
        rows,
        visible: new Set(this.rows.map((r) => r.entry.wi.item)),
        bands,
        names: this.rail,
        groups,
        toggle: (item) => this.toggleItem(item),
        items: this.all.map((r) => r.item),
        rowHeight: h,
        // cresce menos que a linha: 16, 24, 32 e 40 px nas quatro alturas
        barHeight: 16 + 8 * Math.log2(this.getRowHeightMult()),
        height,
        zoom,
        ctx: this.ctx,
      });
    }

    private columnsWidth(): number {
      return this.data.properties.reduce((sum, p) => sum + (this.columnInfo[p]?.getWidth(this.minColWidth, this.maxColWidth) ?? 0), 0);
    }

    override createRenderer(prop: BasesPropertyId, el: HTMLElement): CellRenderer {
      if (prop === "note.title") return this.titleRenderer(el);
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
      const actions = el.createDiv({ cls: "wi-bases-actions" });
      // não tira o foco da linha aberta: ela seria gravada e fechada antes do clique chegar
      actions.addEventListener("mousedown", (e) => e.preventDefault());
      const draftBox = el.createDiv({ cls: "wi-bases-draft" });
      const draw = cell.render.bind(cell);
      let last = "";
      let lastItem: Item | null = null;
      cell.render = (entry) => {
        const { item, depth, hasKids, draft } = entry.wi;
        draftBox.toggle(draft);
        cell.el.toggle(!draft);
        after.toggle(!draft);
        actions.toggle(!draft);
        if (draft) {
          before.empty();
          last = "";
          draftBox.style.paddingInlineStart = `${depth * INDENT_EM + 3}em`;
          const ui = this.draftFields();
          if (ui && ui.field.parentElement !== draftBox) draftBox.append(ui.field);
          // sem a coluna Tipo, a escolha fica ao lado do nome
          if (ui && !this.showsType() && ui.type.parentElement !== draftBox) draftBox.append(ui.type);
          return;
        }
        draw(entry);
        cell.el.querySelector("[contenteditable]")?.setAttribute("data-wi-key", `title:${item.id}`);
        const folded = hasKids && this.collapsed().has(item.id);
        const { orphan, cycle } = plugin.store.index.pathOf(item.id);
        const key = [depth, hasKids, folded, this.showsType(), this.canDrag(), orphan, cycle, this.ctx.rootId].join();
        // os botões guardam o item: valem enquanto ele for o mesmo objeto
        if (key === last && item === lastItem) return;
        last = key;
        lastItem = item;
        before.empty();
        after.empty();
        actions.empty();
        this.iconButton(after, "arrow-up-right", "Abrir", () => void editItem(plugin, item));
        this.drawActions(actions, item);
        this.drawLead(before, entry, folded);
      };
      return cell;
    }

    /** Com a coluna Tipo, o ícone fica nela; sem ela, ao lado do nome. */
    private showsType(): boolean {
      return this.data.properties.includes("note.type");
    }

    private drawLead(box: HTMLElement, entry: ItemEntry, folded: boolean): void {
      const { item, depth, hasKids } = entry.wi;
      const handle = box.createSpan({ cls: "wi-drag-handle" });
      setIcon(handle, "grip-vertical");
      handle.toggleClass("wi-off", !this.canDrag());
      handle.addEventListener("pointerdown", (e) => this.dragOrExplain(e, item, false));
      if (!this.dates) {
        const check = box.createEl("input", { type: "checkbox", cls: "wi-check", attr: { "aria-label": `Selecionar ${item.title}`, tabindex: "-1" } });
        check.addEventListener("click", (e) => this.toggleSelected(item.id, check.checked, e.shiftKey));
      }
      box.createSpan({ cls: "wi-indent" }).style.width = `${depth * INDENT_EM}em`;
      treeToggle(box, hasKids ? folded : null, () => this.toggleItem(item));
      if (!this.showsType()) typeIcon(box, item.type);
      orphanMark(box, plugin.store.index, item);
    }

    private toggleItem(item: Item): void {
      const set = this.collapsed();
      if (!set.delete(item.id)) set.add(item.id);
      this.redraw();
    }

    private iconButton(box: HTMLElement, icon: string, label: string, run: () => void): HTMLElement {
      const b = box.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label } });
      setIcon(b, icon);
      b.addEventListener("click", run);
      return b;
    }

    private drawActions(box: HTMLElement, item: Item): void {
      noteButton(box, item, this.ctx);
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
      let drawn: string | null = null;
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
          // A tabela nativa redesenha as células ao apertar o botão do mouse: refeito ali, o que está sob o cursor perderia o clique.
          const value = next.frontmatter[name];
          const key = next.wi.draft ? null : name === "depends" ? this.dependsKey(next.wi.item) : name === "slack" ? JSON.stringify([value, next.frontmatter.undated]) : name === "progress" ? JSON.stringify(plugin.store.index.inside(next.wi.item.id)) : name === "status" ? statusKey(plugin, next.wi.item.status) + String(value) : String(value ?? "");
          if (key !== null && key === drawn) return;
          drawn = key;
          box.empty();
          if (ui) box.append(ui.type);
          if (next.wi.draft) return;
          const { item } = next.wi;
          if (name === "depends") renderDepends(box, item, plugin);
          else if (name === "status") box.createSpan({ cls: `wi-status-chip wi-chip-${statusKey(plugin, item.status)}`, text: statusLabel(item.status) });
          else if (name === "slack") {
            if (typeof value === "number") box.createSpan({ cls: value < 0 ? "wi-slack-over" : value ? "" : "wi-muted", text: `${String(value).replace("-", "−")} ${Math.abs(value) === 1 ? "dia" : "dias"}` });
            const { undated } = next.frontmatter;
            // com itens sem data, a folga pode ser menor do que parece
            if (typeof value === "number" && undated) box.createSpan({ cls: "wi-muted", text: ` · ${String(undated)} sem data` });
            box.title = box.getText();
          } else if (name === "progress") {
            if (typeof value !== "number") return;
            const { done, total } = plugin.store.index.inside(item.id);
            box.createSpan({ text: `${value}%` });
            box.createSpan({ cls: "wi-muted", text: ` · ${done} de ${total}` });
          } else if (name === "planned_start" || name === "planned_end") box.setText(value ? parseDate(String(value)).toLocaleDateString() : ""); // como as datas nativas ao lado
          else if (name === "type") {
            const label = box.createSpan({ cls: "wi-type-label" });
            typeIcon(label, item.type);
            label.appendText(TYPE_LABEL[item.type]);
          } else {
            box.setText(key ?? "");
            box.toggleClass("wi-muted", value === 0);
            box.title = choose ? "" : box.getText();
          }
        },
      };
    }

    /** Tudo o que aparece em "Depende de". */
    private dependsKey(item: Item): string {
      const { index } = plugin.store;
      return JSON.stringify([item.id, item.start, item.end, index.dependencies(item.id).map((d) => [d.id, d.status, d.start, d.end, index.pathOf(d.id).text])]);
    }

    private chooseMenu(name: "status" | "type", entry: ItemEntry, el: HTMLElement): void {
      const { item } = entry.wi;
      const options: [Status | ItemType, string][] =
        name === "status"
          ? plugin.statuses().map((s) => [s, statusLabel(s)])
          : ITEM_TYPES.filter((t) => plugin.store.index.typeChoices(item.id).includes(t)).map((t) => [t, TYPE_LABEL[t]]);
      const menu = newMenu();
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
        // a linha nova é escrita na tabela
        if (this.rail) this.config.set(TABLE_KEY, true);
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
        id: "wi-draft", type: draft.type, parent_id: null, title: "", status: "todo", start: null, end: null, note: null, event_id: null, board_order: null, done_at: null,
        created: "", updated: "", deleted: false, depends_on: [], order: null, description: null, category: null, color: null, slots: [],
      };
      entries.splice(at, 0, this.source.entry(item, { depth, draft: true }));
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
      this.dates?.select(selected);
    }

    private selectedItems(): Item[] {
      return this.all.map((r) => r.item).filter((i) => this.state.selected.has(i.id));
    }

    private setStatus(items: Item[], status: Status): Promise<void> {
      // uma transação só: um desfazer volta todos
      return this.createTransaction(async (changes) => {
        for (const item of items) {
          const file = this.source.fileOf(item);
          await this.app.fileManager.processFrontMatter(file, (fm: Fields) => {
            changes.push({ file, start: { ...fm }, end: fm });
            fm.status = statusLabel(status);
          });
        }
      });
    }

    private bulkMenu(menu: Menu, items: Item[]): void {
      const top = () => plugin.store.index.topmost(items.map((i) => i.id));
      for (const s of plugin.statuses()) menu.addItem((m) => m.setSection("status").setTitle(statusLabel(s)).onClick(() => void this.setStatus(items, s)));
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
      for (const x of plugin.statuses()) status.createEl("option", { value: x, text: statusLabel(x) });
      status.addEventListener("change", () => {
        const next = plugin.statuses().find((x) => x === status.value);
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
      const menu = newMenu();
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

    /** `inDates`: puxada pela barra, no painel de datas. */
    private dragOrExplain(e: PointerEvent, item: Item, inDates: boolean): void {
      if (this.canDrag()) this.startDrag(e, item, inDates);
      else new Notice(`Para arrastar, tire ${this.grouped ? "o agrupamento" : "a ordenação"} desta visualização.`);
    }

    private startDrag(e: PointerEvent, item: Item, inDates: boolean): void {
      const body = this.groups[0]?.tbodyEl;
      if (e.button !== 0 || !body || this.dragging) return;
      const doc = body.ownerDocument;
      const h = this.rowHeight();
      const box = body.getBoundingClientRect();
      const panel = this.scrollEl.getBoundingClientRect();
      const lead = this.rows.find((r) => r.entry.wi.item.id === item.id)?.el.querySelector(".wi-bases-lead .wi-tree-toggle");
      const layer = inDates ? this.dates?.dragLayer(item) : null;
      const overlay = layer?.el ?? this.scrollEl.createDiv({ cls: "wi-bases-drag" });
      const top = layer ? box.top - this.containerEl.getBoundingClientRect().top : box.top - panel.top + this.scrollEl.scrollTop - this.scrollEl.clientTop;
      overlay.setCssStyles({ top: `${top}px`, height: `${box.height}px`, fontSize: getComputedStyle(lead ?? this.containerEl).fontSize });
      if (!layer) overlay.style.width = `${box.width}px`;
      if (getComputedStyle(this.scrollEl).position === "static") this.scrollEl.style.position = "relative";
      const start = layer ? layer.start : lead ? lead.getBoundingClientRect().left - box.left : null;
      const rows: DragRow[] = this.shown.map(({ wi }, i) => {
        const tr = overlay.createDiv({ cls: "wi-bases-band" });
        tr.setCssStyles({ top: `${i * h}px`, height: `${h}px` });
        if (wi.item.id === item.id && start !== null) {
          const mark = tr.createSpan({ cls: "wi-tree-toggle" });
          mark.setCssStyles({ position: "absolute", insetInlineStart: `${start}px` });
        }
        return { item: wi.item, depth: wi.depth, tr };
      });
      this.overlay = overlay;
      this.dragging = true;
      startRowDrag(e, item, rows, overlay, this.ctx, 0, this.dates ? this.state.ganttOrder : undefined, true, inDates);
      const end = (up: PointerEvent) => {
        if (up.pointerId !== e.pointerId) return;
        doc.removeEventListener("pointerup", end);
        doc.removeEventListener("pointercancel", end);
        overlay.remove();
        this.overlay = null;
        this.dragging = false;
        this.source.reload();
      };
      doc.addEventListener("pointerup", end);
      doc.addEventListener("pointercancel", end);
    }
  };
}
