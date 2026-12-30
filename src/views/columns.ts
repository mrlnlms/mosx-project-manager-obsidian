// Quadro do hub e das bases: colunas por qualquer propriedade, cada uma com a sua rolagem, e faixas opcionais.
import { type Menu, setIcon } from "obsidian";
import { createIn, type BoardGroup } from "../bases/columns";
import { boardOrder, canReach, doneOrder, isThere, placeOnBoard, type Target } from "../model/board";
import { isOverdue, type Row } from "../model/query";
import { PROJECT_COLORS, isBuiltIn, type Item, type ItemType } from "../model/types";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft, toolbarButton } from "./draft";
import { shortRange } from "../model/dates";
import { planOf } from "../model/plan";
import { editItem } from "../ui/actions";
import { StatusesModal } from "../ui/statuses";
import { DRAG_TYPE } from "./kanban";
import { LazyRows } from "./lazy";
import { attachContextMenu, creatableTypes, emptyState, fmtRange, guard, menuButton, noteButton, orphanMark, statusKey, typeIcon, type BoardLayout, type CardFields, type ViewContext } from "./shared";
import { newMenu } from "../ui/menu";

/** Onde dá para soltar e criar: uma coluna, ou o cruzamento dela com uma faixa. */
interface Cell {
  column: BoardGroup;
  lane?: BoardGroup;
}

/** Uma posição numa lista: `at` entre `others`, que são os cartões dela sem o arrastado. */
interface Spot {
  others: Item[];
  at: number;
  order: typeof boardOrder;
  /** É onde ele já está. */
  same: boolean;
}

export function renderColumns(el: HTMLElement, ctx: ViewContext): void {
  const { board, state } = ctx;
  if (!board) throw new Error("Este quadro só funciona no hub e nas bases de itens.");
  const view = new Board(el, ctx, board);
  const box = el.createDiv({ cls: "wi-board", attr: { "data-wi-scroll": "board" } });
  box.style.setProperty("--wi-col-w", `${board.width}px`);
  box.toggleClass("wi-board-in-lanes", !!board.lanes);
  if (!board.columns.length) {
    const none = box.createDiv({ cls: "wi-board-none" });
    emptyState(none, "Nenhuma coluna marcada.");
    if (board.showAll) none.createEl("button", { text: "Mostrar todas" }).addEventListener("click", board.showAll);
  } else if (board.lanes) view.drawLanes(box, board.lanes);
  else for (const column of board.columns) view.drawColumn(box, column);
  if (board.hidden.length && board.columns.length) view.drawHidden(box);

  // o filtro ou o agrupamento mudou e a linha aberta não tem mais lugar
  if (state.draft && !el.querySelector(".wi-draft")) state.draft = null;
  // o New da barra: a primeira coluna em que dá para criar; a vazia, que recolhe sozinha, abre
  const first = board.columns.find((column) => (!column.folded || !column.rows.length) && view.typesIn({ column }).length);
  toolbarButton(ctx, first ? () => view.open({ column: first }) : null);
  view.start();
}

class Board {
  /** O cartão que está sendo arrastado deste quadro. */
  private dragged: Item | null = null;
  /** A coluna que está sendo arrastada, e os títulos de todas, na ordem. */
  private draggedColumn: BoardGroup | null = null;
  private readonly heads: { el: HTMLElement; column: BoardGroup }[] = [];
  /** Onde o cartão vai cair; fora do quadro = nenhum lugar. */
  private readonly slot = createDiv({ cls: "wi-card-slot" });
  /** Os itens de cada lista, na ordem dos cartões. */
  private readonly lists = new Map<HTMLElement, Item[]>();
  private readonly lazies: LazyRows[] = [];
  private readonly drops: { el: HTMLElement; cell: Cell }[] = [];
  /** Onde entra a linha de "+ Adicionar" de cada lugar. */
  private readonly places = new Map<string, { cell: Cell; put: (card: HTMLElement) => void }>();

  constructor(
    private readonly el: HTMLElement,
    private readonly ctx: ViewContext,
    private readonly board: BoardLayout,
  ) {}

  /** Depois de tudo na página: só então as medidas valem. */
  start(): void {
    for (const lazy of this.lazies) lazy.start();
    const { draft } = this.ctx.state;
    if (!draft?.focus) return;
    draft.focus = false;
    focusDraft(this.el);
  }

  // ---------- desenho ----------

  drawColumn(box: HTMLElement, column: BoardGroup): void {
    const cell = { column };
    const col = box.createDiv({ cls: "wi-board-col", attr: { "data-column": column.key ?? "" } });
    this.dragColumn(col, column);
    this.acceptDrops(col, cell);
    if (column.folded) {
      this.drawFolded(col, column);
      return;
    }
    this.drawHead(col, column);
    const list = col.createDiv({ cls: "wi-board-list", attr: { "data-wi-scroll": `col:${encodeURIComponent(column.id)}` } });
    this.place(cell, (card) => list.prepend(card));
    const lazy = new LazyRows(list, this.ctx.state.heights);
    this.lazies.push(lazy);
    this.drawCards(list, column.rows, lazy, cell);
  }

  drawLanes(box: HTMLElement, lanes: BoardGroup[]): void {
    const { columns } = this.board;
    const main = box.createDiv({ cls: "wi-board-lanes" });
    const heads = main.createDiv({ cls: "wi-board-row wi-board-heads" });
    for (const column of columns) {
      const head = heads.createDiv({ cls: "wi-board-col", attr: { "data-column": column.key ?? "" } });
      this.dragColumn(head, column);
      if (column.folded) this.drawFolded(head, column);
      else {
        this.drawHead(head, column);
        this.place({ column }, (card) => head.append(card));
      }
    }
    const lazy = new LazyRows(main, this.ctx.state.heights);
    this.lazies.push(lazy);
    for (const lane of lanes) {
      const ids = new Set(lane.rows.map((r) => r.item.id));
      const inLane = columns.map((column) => column.rows.filter((r) => ids.has(r.item.id)));
      const count = new Set(inLane.flat().map((r) => r.item.id)).size;
      // tudo o que há nela está em colunas ocultas
      if (!count) continue;
      const title = main.createDiv({ cls: "wi-board-lane" }).createEl("button", { cls: "wi-board-lane-head", attr: { "aria-expanded": String(!lane.folded) } });
      setIcon(title.createSpan({ cls: "wi-board-chevron" }), lane.folded ? "chevron-right" : "chevron-down");
      title.createSpan({ cls: "wi-board-name", text: lane.label });
      title.createSpan({ cls: "wi-board-count", text: String(count) });
      title.addEventListener("click", () => this.board.fold(lane, !lane.folded));
      if (lane.folded) continue;
      const row = main.createDiv({ cls: "wi-board-row", attr: { "data-lane": lane.key ?? "" } });
      columns.forEach((column, i) => {
        const cell = { column, lane };
        const col = row.createDiv({ cls: "wi-board-col", attr: { "data-column": column.key ?? "" } });
        this.acceptDrops(col, cell);
        if (column.folded) {
          col.addClass("wi-board-folded");
          if (inLane[i].length) col.createSpan({ cls: "wi-board-count", text: String(inLane[i].length) });
          return;
        }
        const list = col.createDiv({ cls: "wi-board-list" });
        this.drawCards(list, inLane[i], lazy, cell);
        this.place(cell, (card) => list.append(card));
        if (this.typesIn(cell).length) addButton(col.createDiv({ cls: "wi-kanban-new" }), () => this.open(cell));
      });
    }
  }

  private drawHead(col: HTMLElement, column: BoardGroup): void {
    const head = col.createDiv({ cls: "wi-board-head", attr: { draggable: String(!!this.board.moveColumn) } });
    this.drawName(head, column);
    const button = (icon: string, label: string, run: (e: MouseEvent) => void) => {
      const b = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(b, icon);
      b.addEventListener("mousedown", (e) => e.preventDefault()); // a linha aberta não fecha antes do clique
      b.addEventListener("click", run);
    };
    button("more-horizontal", "Opções da coluna", (e) => this.columnMenu(column).showAtMouseEvent(e));
    if (this.typesIn({ column }).length) button("plus", `Adicionar em ${column.label}`, () => this.open({ column }));
    head.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.columnMenu(column).showAtMouseEvent(e);
    });
  }

  private drawName(box: HTMLElement, column: BoardGroup): void {
    if (column.status) box.createSpan({ cls: `wi-board-dot wi-badge-${statusKey(this.ctx.plugin, column.status)}` });
    box.createSpan({ cls: "wi-board-name", text: column.label, title: column.label });
    box.createSpan({ cls: "wi-board-count", text: String(column.rows.length) });
  }

  private drawFolded(col: HTMLElement, column: BoardGroup): void {
    col.addClass("wi-board-folded");
    const b = col.createEl("button", { cls: "wi-board-unfold", attr: { draggable: String(!!this.board.moveColumn), "aria-label": `Expandir ${column.label}` } });
    this.drawName(b, column);
    b.addEventListener("click", () => this.board.fold(column, false));
  }

  /** As desmarcadas, no fim: dá para soltar nelas sem trazê-las de volta. */
  drawHidden(box: HTMLElement): void {
    const { hidden, toggle } = this.board;
    const list = box.createDiv({ cls: "wi-board-hidden" });
    list.createDiv({ cls: "wi-board-hidden-title", text: "Colunas ocultas" });
    for (const { column, count } of hidden) {
      const row = list.createDiv({ cls: "wi-board-hidden-col", attr: { "data-column": column.key ?? "" } });
      if (column.status) row.createSpan({ cls: `wi-board-dot wi-badge-${statusKey(this.ctx.plugin, column.status)}` });
      row.createSpan({ cls: "wi-board-name", text: column.label, title: column.label });
      row.createSpan({ cls: "wi-board-count", text: String(count) });
      if (toggle) {
        const b = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Mostrar ${column.label}` } });
        setIcon(b, "eye");
        b.addEventListener("click", () => toggle(column, true));
      }
      this.acceptDrops(row, { column });
    }
  }

  private columnMenu(column: BoardGroup): Menu {
    const { fold, toggle, edit, removeStatus } = this.board;
    const menu = newMenu();
    menu.addItem((m) => m.setTitle("Recolher coluna").setIcon("chevrons-left-right-ellipsis").onClick(() => fold(column, true)));
    if (toggle) menu.addItem((m) => m.setTitle("Ocultar coluna").setIcon("eye-off").onClick(() => toggle(column, false)));
    const { columns, moveColumn, lanes, foldLanes } = this.board;
    const at = columns.indexOf(column);
    if (moveColumn && at > 0) menu.addItem((m) => m.setTitle("Mover para a esquerda").setIcon("arrow-left").onClick(() => moveColumn(column, at - 1)));
    if (moveColumn && at < columns.length - 1) menu.addItem((m) => m.setTitle("Mover para a direita").setIcon("arrow-right").onClick(() => moveColumn(column, at + 1)));
    const placed = this.ctx.keepOrder ? [] : column.rows.map((r) => r.item).filter((i) => i.board_order !== null);
    if (placed.length)
      menu.addItem((m) => m.setTitle("Voltar à ordem por data").setIcon("calendar-arrow-down").onClick(() => guard(() => this.ctx.plugin.store.setBoardOrder(new Map(placed.map((i) => [i.id, null]))))));
    if (lanes?.some((l) => !l.folded)) menu.addItem((m) => m.setTitle("Recolher todas as faixas").setIcon("chevrons-down-up").onClick(() => foldLanes(true)));
    if (lanes?.some((l) => l.folded)) menu.addItem((m) => m.setTitle("Abrir todas as faixas").setIcon("chevrons-up-down").onClick(() => foldLanes(false)));
    if (edit) menu.addItem((m) => m.setTitle("Colunas e faixas…").setIcon("list-checks").onClick(edit));
    if (column.status) menu.addItem((m) => m.setTitle("Gerenciar status…").setIcon("settings-2").onClick(() => new StatusesModal(this.ctx.plugin).open()));
    if (removeStatus && column.status && !isBuiltIn(column.status))
      menu.addItem((m) => m.setSection("danger").setTitle("Excluir status").setIcon("trash-2").setWarning(true).onClick(() => removeStatus(column)));
    return menu;
  }

  private drawCards(list: HTMLElement, rows: Row[], lazy: LazyRows, cell: Cell): void {
    const { ctx } = this;
    const items = rows.map((r) => r.item);
    if (!ctx.keepOrder) items.sort(this.orderOf(cell));
    this.lists.set(list, items);
    for (const item of items) {
      const card = list.createDiv({ cls: `wi-card wi-status-${statusKey(this.ctx.plugin, item.status)}`, attr: { draggable: "true", "data-id": item.id } });
      if (isOverdue(this.ctx.plugin.store.index, item, ctx.today)) card.addClass("wi-overdue");
      const menu = (m: Menu) => this.cardMenu(m, item, list, cell);
      const color = this.colorOf(item);
      if (color) card.addClass("wi-card-strip", ...color.split(" "));
      card.tabIndex = 0;
      card.setAttr("data-wi-key", `card:${item.id}`);
      card.addEventListener("click", () => void editItem(ctx.plugin, item));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target === card) void editItem(ctx.plugin, item);
      });
      lazy.add(card, item.id, () => this.fillCard(card, item, menu));
      attachContextMenu(card, item, ctx, menu);
      this.drag(card, item);
    }
  }

  /** Classe da cor da borda; null = sem cor, ou é o status e ele já está nas colunas ou faixas. */
  private colorOf(item: Item): string | null {
    const { axes, colorBy } = this.board;
    if (colorBy === "status") return axes.includes("status") ? null : `wi-bar-${statusKey(this.ctx.plugin, item.status)}`;
    const color = PROJECT_COLORS.find((c) => c === this.ctx.plugin.store.index.projectOf(item.id)?.color);
    return color ? `wi-bar-${color}` : null;
  }

  private fillCard(card: HTMLElement, item: Item, menu: (m: Menu) => void): void {
    const { ctx } = this;
    const { index } = ctx.plugin.store;
    const show: Partial<CardFields> = ctx.card ?? { path: true, start: true, end: true };

    const top = card.createDiv({ cls: "wi-card-top" });
    typeIcon(top, item.type);
    top.createSpan({ cls: "wi-card-title", text: item.title });
    orphanMark(top, index, item);
    const actions = top.createDiv({ cls: "wi-card-actions" });
    if (!item.note) noteButton(actions, item, ctx);
    menuButton(actions, item, ctx, menu);

    // o projeto já é a coluna ou a faixa
    const { ancestors } = index.pathOf(item.id);
    // com um item aberto, só o que há entre ele e o cartão
    const above = ancestors.slice(ancestors.findIndex((a) => a.id === this.ctx.rootId) + 1).filter((a) => a.type !== "project" || !this.board.axes.includes("project"));
    const path = show.path && above.slice(-2).map((a) => a.title).join(" / ");
    if (path) card.createDiv({ cls: "wi-card-path", text: path, title: index.pathOf(item.id).text });
    for (const { label, text } of show.others?.(item) ?? []) card.createDiv({ cls: "wi-card-field", text: `${label}: ${text}` });

    const foot = card.createDiv({ cls: "wi-card-foot" });
    const dates = shortRange(show.start ? item.start : null, show.end ? item.end : null, ctx.today);
    if (dates) {
      const late = isOverdue(this.ctx.plugin.store.index, item, ctx.today);
      foot.createSpan({ cls: `wi-card-dates${late ? " wi-late" : ""}`, text: dates, title: `${late ? "Atrasado: " : ""}${fmtRange(item)}` });
    }
    const plan = item.type === "project" || item.type === "activity" ? planOf(index, item) : null;
    if (plan) {
      const box = foot.createSpan({ cls: "wi-card-progress", title: `${plan.done} de ${plan.total} feitos` });
      box.createSpan({ cls: "wi-card-meter" }).createSpan().style.width = `${(plan.done / plan.total) * 100}%`;
      box.createSpan({ text: `${plan.done}/${plan.total}` });
    }
    const waiting = index.isOpen(item.status) ? index.dependencies(item.id).filter((d) => !index.isDone(d.status) && d.status !== "cancelled") : [];
    if (waiting.length) {
      const box = foot.createSpan({ cls: "wi-card-waiting", title: `Depende de: ${waiting.map((d) => d.title).join(", ")}` });
      setIcon(box, "link");
      box.createSpan({ text: String(waiting.length) });
    }
    if (item.note) noteButton(foot, item, ctx);
  }

  /** Mudar de coluna sem arrastar. Entre projetos já existe "Mover para…". */
  private cardMenu(menu: Menu, item: Item, list: HTMLElement, cell: Cell): void {
    const { index } = this.ctx.plugin.store;
    const others = this.others(list, item);
    if (!this.ctx.keepOrder && this.lists.get(list)?.[0] !== item)
      menu.addItem((m) => m.setTitle("Levar ao alto da coluna").setIcon("arrow-up-to-line").onClick(() => this.apply(item, [], { others, at: 0, same: false, order: this.orderOf(cell) })));
    for (const column of [...this.board.columns, ...this.board.hidden.map((h) => h.column)]) {
      const { target } = column;
      if (!target || "parent" in target || isThere(index, item, target) || !canReach(index, item, target).ok) continue;
      menu.addItem((m) => m.setTitle(`Mover para coluna: ${column.label}`).setIcon("columns-3").onClick(() => this.apply(item, [target], null, column)));
    }
    menu.addSeparator();
  }

  // ---------- arrastar ----------

  /** Pelo título, para mudar a ordem das colunas. `el`: a coluna inteira ou, com faixas, o título dela. */
  private dragColumn(el: HTMLElement, column: BoardGroup): void {
    const { moveColumn } = this.board;
    this.heads.push({ el, column });
    if (!moveColumn) return;
    const clear = () => {
      for (const h of this.heads) h.el.removeClass("wi-col-before", "wi-col-after");
    };
    /** Antes ou depois desta, pela metade em que o ponteiro está. */
    const isAfter = (e: DragEvent) => {
      const r = el.getBoundingClientRect();
      return e.clientX > r.left + r.width / 2 !== (getComputedStyle(el).direction === "rtl");
    };
    el.addEventListener("dragstart", (e) => {
      if (!e.dataTransfer || !(e.target instanceof HTMLElement) || !e.target.matches(".wi-board-head, .wi-board-unfold")) return;
      e.dataTransfer.setData("text/plain", column.label);
      e.dataTransfer.effectAllowed = "move";
      this.draggedColumn = column;
      this.el.addClass("wi-drag-active");
      el.addClass("wi-dragging");
    });
    el.addEventListener("dragend", () => {
      if (!this.draggedColumn) return;
      this.draggedColumn = null;
      clear();
      el.removeClass("wi-dragging");
      this.endDrag();
    });
    el.addEventListener("dragover", (e) => {
      if (!this.draggedColumn) return;
      e.preventDefault();
      clear();
      if (this.draggedColumn !== column) el.addClass(isAfter(e) ? "wi-col-after" : "wi-col-before");
    });
    el.addEventListener("dragleave", (e) => {
      if (this.draggedColumn && !el.contains(e.relatedTarget as Node | null)) clear();
    });
    el.addEventListener("drop", (e) => {
      const moved = this.draggedColumn;
      if (!moved) return;
      e.preventDefault();
      if (moved === column) return;
      const others = this.board.columns.filter((c) => c !== moved);
      moveColumn(moved, others.indexOf(column) + (isAfter(e) ? 1 : 0));
    });
  }

  /** O arraste nativo não termina em pointerup, e é nele que o bloco aplica a atualização que ficou esperando. */
  private endDrag(): void {
    this.el.removeClass("wi-drag-active");
    this.el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  }

  private drag(card: HTMLElement, item: Item): void {
    card.addEventListener("dragstart", (e) => {
      if (!e.dataTransfer) return;
      e.dataTransfer.setData(DRAG_TYPE, item.id);
      e.dataTransfer.setData("text/plain", item.title);
      e.dataTransfer.effectAllowed = "move";
      this.dragged = item;
      this.el.addClass("wi-drag-active");
      card.addClass("wi-dragging");
      this.slot.style.height = `${card.offsetHeight}px`;
      for (const { el, cell } of this.drops) el.toggleClass("wi-no-drop", !this.targetsFor(item, cell));
      // depois que o navegador copiou a imagem do cartão
      if (!this.ctx.keepOrder)
        card.win.requestAnimationFrame(() => {
          if (this.dragged !== item) return;
          card.addClass("wi-card-lifted");
          if (!this.slot.isConnected) card.after(this.slot);
        });
    });
    card.addEventListener("dragend", () => {
      this.dragged = null;
      card.removeClass("wi-dragging", "wi-card-lifted");
      this.slot.remove();
      for (const { el } of this.drops) el.removeClass("wi-no-drop", "wi-drop-target");
      this.endDrag();
    });
  }

  /** O que muda ao soltar `item` ali; null = não dá. */
  private targetsFor(item: Item, { column, lane }: Cell): Target[] | null {
    const { index } = this.ctx.plugin.store;
    const targets: Target[] = [];
    for (const group of lane ? [column, lane] : [column]) {
      if (group.rows.some((r) => r.item.id === item.id)) continue;
      if (!group.target || !canReach(index, item, group.target).ok) return null;
      targets.push(group.target);
    }
    return targets;
  }

  private acceptDrops(el: HTMLElement, cell: Cell): void {
    this.drops.push({ el, cell });
    el.addEventListener("dragover", (e) => {
      const targets = this.dragged && this.targetsFor(this.dragged, cell);
      if (!targets) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      el.toggleClass("wi-drop-target", targets.length > 0);
      const spot = this.dragged && this.spotAt(el, cell, this.dragged, e.clientY);
      if (spot) spot.list.insertBefore(this.slot, spot.before);
      else this.slot.remove();
    });
    el.addEventListener("dragleave", (e) => {
      if (!el.contains(e.relatedTarget as Node | null)) el.removeClass("wi-drop-target");
    });
    el.addEventListener("drop", (e) => {
      const item = this.dragged && this.ctx.plugin.store.get(this.dragged.id);
      const targets = item && this.targetsFor(item, cell);
      if (!targets) return;
      e.preventDefault();
      this.apply(item, targets, this.spotAt(el, cell, item, e.clientY), cell.column);
    });
  }

  private orderOf({ column, lane }: Cell): typeof boardOrder {
    const { index } = this.ctx.plugin.store;
    return [column, lane].some((g) => g?.status && index.isDone(g.status)) ? doneOrder : boardOrder;
  }

  private others(list: HTMLElement, { id }: Item): Item[] {
    return (this.lists.get(list) ?? []).filter((i) => i.id !== id);
  }

  /** Entre quais cartões `y` está; null = o lugar não tem posição (ordem escolhida na barra, coluna oculta ou recolhida). */
  private spotAt(el: HTMLElement, cell: Cell, item: Item, y: number): (Spot & { list: HTMLElement; before: Element | null }) | null {
    const list = el.querySelector<HTMLElement>(":scope > .wi-board-list");
    if (this.ctx.keepOrder || !list) return null;
    const cards = [...list.querySelectorAll<HTMLElement>(":scope > .wi-card[data-id]")].filter((c) => c.dataset.id !== item.id);
    const found = cards.findIndex((c) => {
      const r = c.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    const at = found < 0 ? cards.length : found;
    const same = this.lists.get(list)?.findIndex((i) => i.id === item.id) === at;
    return { list, before: cards[at] ?? null, others: this.others(list, item), at, same, order: this.orderOf(cell) };
  }

  /** Num passo só do desfazer: tudo muda no mesmo instante. A coluna que recebe o item abre, mesmo recolhida à mão. */
  private apply(item: Item, targets: Target[], spot: Spot | null = null, to?: BoardGroup): void {
    const { store } = this.ctx.plugin;
    let { id } = item;
    // solto onde já estava
    if (!targets.length && (!spot || spot.same)) return;
    guard(() => {
      for (const t of targets) {
        if ("status" in t) store.update(id, { status: t.status });
        else if ("parent" in t) store.move(id, t.parent);
      }
      // por último: virar ou deixar de ser projeto troca o id
      for (const t of targets) if ("type" in t) ({ id } = store.changeType(id, t.type));
      if (to?.folded && this.board.columns.includes(to)) this.board.fold(to, false);
      if (this.ctx.keepOrder) return;
      const now = store.get(id);
      if (now) store.setBoardOrder(spot ? placeOnBoard(spot.others, now, spot.at, spot.order) : new Map([[id, null]]), [id]);
    });
  }

  // ---------- criar ----------

  private where({ column, lane }: Cell): ReturnType<typeof createIn> {
    return createIn(lane ? [column.target, lane.target] : [column.target]);
  }

  typesIn(cell: Cell): ItemType[] {
    const at = this.where(cell);
    if (!at) return [];
    const outside = [cell.column, cell.lane].some((g) => g?.target && "parent" in g.target && g.target.parent === null);
    // projeto novo iria para a coluna dele, e não para "Sem projeto"
    return creatableTypes(this.ctx, at.parent ?? this.ctx.rootId).filter((t) => (!at.type || t === at.type) && !(outside && t === "project"));
  }

  private keyOf({ column, lane }: Cell): string {
    return JSON.stringify([column.id, lane?.id]);
  }

  private isOpenIn({ column, lane }: Cell): boolean {
    const { draft } = this.ctx.state;
    return !!draft && draft.column === column.id && draft.lane === lane?.id;
  }

  /** Registra onde a linha nova entra; se já estava aberta ali, ela volta. */
  private place(cell: Cell, put: (card: HTMLElement) => void): void {
    this.places.set(this.keyOf(cell), { cell, put });
    const { draft } = this.ctx.state;
    if (draft && this.isOpenIn(cell) && this.typesIn(cell).includes(draft.type)) this.drawDraft(cell);
  }

  open(cell: Cell): void {
    const { ctx, el } = this;
    const { state } = ctx;
    if (!this.isOpenIn(cell) || !el.querySelector(".wi-draft")) {
      // linha com nome em outra coluna não se perde
      if (state.draft) saveDraft(ctx, state.draft);
      const at = this.where(cell);
      if (!at) return;
      const old = el.querySelector(".wi-draft");
      state.draft = newDraft(ctx, this.typesIn(cell), { status: at.status, parent: at.parent, column: cell.column.id, lane: cell.lane?.id });
      old?.remove();
      if (!this.places.has(this.keyOf(cell))) {
        state.draft.focus = true;
        this.board.fold(cell.column, false);
        return;
      }
      this.drawDraft(cell);
    }
    focusDraft(el);
  }

  private drawDraft(cell: Cell): void {
    const { ctx } = this;
    const { draft } = ctx.state;
    if (!draft) return;
    const card = createDiv({ cls: "wi-card wi-draft" });
    const field = draftTitle(card, draft);
    const type = draftType(card, draft, this.typesIn(cell));
    this.places.get(this.keyOf(cell))?.put(card);
    bindDraft(card, field, type, ctx);
  }
}
