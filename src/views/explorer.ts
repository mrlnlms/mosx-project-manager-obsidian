// Explorador, na barra da esquerda: projetos, atividades, reuniões e tarefas como se fossem pastas e notas, com as classes do explorador de arquivos.
// Só nomes: andamento, datas e atrasos ficam na árvore do projeto, no painel da direita. Clicar abre a página no hub.
import { ItemView, Keymap, Notice, Scope, setIcon, type Menu, type WorkspaceLeaf } from "obsidian";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Item, ItemType } from "../model/types";
import { newMenu } from "../ui/menu";
import { fillItemMenu, guard, orphanMark, typeIcon } from "./shared";

export const EXPLORER_VIEW = "work-items-explorer";
const TITLE = "Projetos e tarefas";
/** Neste aparelho: o que está aberto e se os concluídos aparecem. */
const KEY = "work-items-explorer";
const DRAG_TYPE = "application/x-work-items-explorer";
const NEW: Record<ItemType, string> = { project: "Novo projeto", activity: "Nova atividade", meeting: "Nova reunião", task: "Nova tarefa" };
const TYPES: ItemType[] = ["project", "activity", "task", "meeting"];

/** O campo aberto no lugar do nome: de um item novo ou do que está sendo renomeado. */
type Field = { title: string } & ({ type: ItemType; parent: string | null } | { id: string });

export async function openExplorer({ app: { workspace } }: WorkItemsPlugin): Promise<void> {
  const open = workspace.getLeavesOfType(EXPLORER_VIEW)[0];
  const leaf = open ?? workspace.getLeftLeaf(false);
  if (!leaf) return;
  if (!open) await leaf.setViewState({ type: EXPLORER_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}

export class ExplorerView extends ItemView {
  private readonly tree: ExplorerTree;

  constructor(leaf: WorkspaceLeaf, plugin: WorkItemsPlugin) {
    super(leaf);
    this.contentEl.addClass("wi-explorer");
    this.tree = new ExplorerTree(this.contentEl.createDiv(), plugin, this.containerEl);
    // F2 é atalho do Obsidian para a nota aberta: só o escopo da aba passa na frente dele
    this.scope = new Scope(this.app.scope);
    this.scope.register([], "F2", () => (this.tree.renameFocused() ? false : undefined));
  }

  getViewType(): string {
    return EXPLORER_VIEW;
  }
  getDisplayText(): string {
    return TITLE;
  }
  override getIcon(): string {
    return "folder-tree";
  }

  override async onOpen(): Promise<void> {
    this.addChild(this.tree);
  }
}

class ExplorerTree extends LiveBlock {
  private readonly open: Set<string>;
  private hideFinished: boolean;
  private field: Field | null = null;
  /** O item aberto no hub, na última vez em que ele mudou. */
  private current: string | null = null;
  private dragged: string | null = null;
  private readonly hideButton: HTMLElement;

  constructor(el: HTMLElement, plugin: WorkItemsPlugin, view: HTMLElement) {
    super(el, plugin, "", null);
    const saved = (plugin.app.loadLocalStorage(KEY) ?? {}) as { open?: string[]; hideFinished?: boolean };
    this.open = new Set(Array.isArray(saved.open) ? saved.open : []);
    this.hideFinished = saved.hideFinished === true;

    const header = createDiv({ cls: "nav-header" });
    view.prepend(header);
    const bar = header.createDiv({ cls: "nav-buttons-container" });
    const button = (icon: string, label: string, run: () => void) => {
      const b = bar.createDiv({ cls: "clickable-icon nav-action-button", attr: { "aria-label": label, role: "button", tabindex: "0" } });
      setIcon(b, icon);
      // o clique não tira o foco do campo aberto antes de chegar
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", run);
      b.addEventListener("keydown", (e) => {
        if (e.key === "Enter") run();
      });
      return b;
    };
    button("folder-plus", NEW.project, () => this.startNew("project", null));
    button("square-pen", NEW.task, () => this.startNew("task", null));
    this.hideButton = button("eye-off", "Ocultar feitos e cancelados", () => {
      this.hideFinished = !this.hideFinished;
      this.save();
      this.render();
    });
    button("chevrons-down-up", "Recolher tudo", () => {
      this.open.clear();
      this.save();
      this.render();
    });
  }

  override onload(): void {
    super.onload();
    this.register(this.plugin.followHub(() => this.reveal()));
  }

  private save(): void {
    const { store, app } = this.plugin;
    app.saveLocalStorage(KEY, { open: [...this.open].filter((id) => store.get(id)), hideFinished: this.hideFinished });
  }

  /** O item do hub fica marcado e à vista; os que o contêm só se abrem quando ele muda, para dar para recolhê-los depois. */
  private reveal(): void {
    const now = this.plugin.itemInHub();
    if (now === this.current) return;
    this.current = now;
    if (now && this.plugin.store.get(now)) {
      const above = this.plugin.store.index.pathOf(now).ancestors.filter((a) => !this.open.has(a.id));
      for (const a of above) this.open.add(a.id);
      if (above.length) {
        this.save();
        this.schedule();
        return;
      }
    }
    for (const row of this.rows()) row.toggleClass("is-active", row.dataset.id === now);
    this.showCurrent();
  }

  private showCurrent(): void {
    this.containerEl.querySelector(".tree-item-self.is-active")?.scrollIntoView({ block: "nearest" });
  }

  private rows(): HTMLElement[] {
    return [...this.containerEl.querySelectorAll<HTMLElement>(".tree-item-self[data-id]")];
  }

  // ---------- desenho ----------

  protected draw(el: HTMLElement): void {
    const { index } = this.plugin.store;
    const before = this.current;
    this.current = this.plugin.itemInHub();
    if (before !== this.current && this.current) for (const a of index.pathOf(this.current).ancestors) this.open.add(a.id);
    this.hideButton.toggleClass("is-active", this.hideFinished);
    this.hideButton.setAttr("aria-label", this.hideFinished ? "Mostrar feitos e cancelados" : "Ocultar feitos e cancelados");

    const box = el.createDiv({ cls: "nav-files-container", attr: { "data-wi-scroll": "explorer" } });
    const roots = index.roots();
    this.level(box, [...roots.filter((i) => i.type === "project"), ...roots.filter((i) => i.type !== "project")], null, 0);
    if (!roots.length && !this.field) this.welcome(box);
    else if (!box.childElementCount) box.createDiv({ cls: "pane-empty", text: "Só há itens feitos ou cancelados, que estão ocultos." });
    this.stretch(box);

    // no espaço vazio: criar e soltar fora de tudo
    box.addEventListener("contextmenu", (e) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      const menu = newMenu();
      this.newItems(menu, null);
      menu.showAtMouseEvent(e);
    });
    this.acceptDrop(box, null);
  }

  /** Sem nada ainda: os dois jeitos de começar, por extenso. */
  private welcome(box: HTMLElement): void {
    const el = box.createDiv({ cls: "wi-explorer-welcome" });
    el.createDiv({ text: "Comece por um projeto ou por uma tarefa solta." });
    for (const type of ["project", "task"] as const) {
      const b = el.createEl("button", { text: NEW[type], cls: type === "project" ? "mod-cta" : "" });
      b.addEventListener("click", () => this.startNew(type, null));
    }
  }

  private isFinished = (i: Item): boolean => this.plugin.store.index.isDone(i.status) || i.status === "cancelled";

  /** Com os concluídos escondidos, continua à vista o que ainda tem algo por fazer dentro. */
  private visible(items: Item[]): Item[] {
    if (!this.hideFinished) return items;
    const { index } = this.plugin.store;
    return items.filter((i) => !this.isFinished(i) || index.subtree(i.id).some((d) => !this.isFinished(d)));
  }

  private level(parent: HTMLElement, items: Item[], parentId: string | null, level: number): void {
    const { field } = this;
    if (field && "type" in field && field.parent === parentId) {
      const node = parent.createDiv({ cls: "tree-item nav-file" });
      const row = node.createDiv({ cls: "tree-item-self nav-file-title", attr: { "data-level": String(level) } });
      typeIcon(row, field.type);
      this.drawField(row, field);
    }
    for (const item of this.visible(items)) this.row(parent, item, level);
  }

  private row(parent: HTMLElement, item: Item, level: number): void {
    const { plugin, field } = this;
    const { index } = plugin.store;
    const inside = index.children(item.id);
    const creating = !!field && "type" in field && field.parent === item.id;
    const folder = creating || this.visible(inside).length > 0;
    const isOpen = folder && (creating || this.open.has(item.id));
    const kind = folder ? "nav-folder" : "nav-file";
    const node = parent.createDiv({ cls: `tree-item ${kind}${folder && !isOpen ? " is-collapsed" : ""}` });
    const row = node.createDiv({
      cls: `tree-item-self ${kind}-title is-clickable`,
      attr: { "data-id": item.id, "data-level": String(level), "data-wi-key": `explorer:${item.id}`, tabindex: "0", role: "treeitem" },
    });
    row.toggleClass("is-active", item.id === this.current);
    row.toggleClass("wi-explorer-finished", this.isFinished(item));
    if (folder) {
      row.addClass("mod-collapsible");
      row.setAttr("aria-expanded", String(isOpen));
      const arrow = row.createDiv({ cls: `tree-item-icon collapse-icon${isOpen ? "" : " is-collapsed"}` });
      setIcon(arrow, "right-triangle");
      arrow.addEventListener("click", (e) => {
        e.stopPropagation();
        this.fold(item.id, !isOpen);
      });
    }
    typeIcon(row, item.type);
    if (field && "id" in field && field.id === item.id) this.drawField(row, field);
    else {
      row.createDiv({ cls: `tree-item-inner ${kind}-title-content`, text: item.title });
      orphanMark(row, index, item);
      row.draggable = true;
      row.addEventListener("click", (e) => void plugin.openInHub(item.id, Keymap.isModEvent(e)));
      row.addEventListener("auxclick", (e) => {
        if (e.button === 1) void plugin.openInHub(item.id, "tab");
      });
      row.addEventListener("keydown", (e) => this.key(e, item, folder ? isOpen : null));
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        this.menu(item).showAtMouseEvent(e);
      });
      this.drag(row, item);
    }
    this.acceptDrop(node, item.id);
    if (isOpen) this.level(node.createDiv({ cls: "tree-item-children nav-folder-children" }), inside, item.id, level + 1);
  }

  /** Como no nativo, o fundo da linha vai de ponta a ponta, e só o texto recua. */
  private stretch(box: HTMLElement): void {
    const rows = [...box.querySelectorAll<HTMLElement>(".tree-item-self")];
    if (!rows.length) return;
    const left = rows[0].offsetLeft;
    const pad = parseFloat(getComputedStyle(rows[0]).paddingInlineStart) || 0;
    // cada nível recua o mesmo tanto: basta medir um de cada, antes de mudar algum
    const shifts = new Map<string, number>();
    for (const row of rows) {
      const { level = "0" } = row.dataset;
      if (!shifts.has(level)) shifts.set(level, row.offsetLeft - left);
    }
    for (const row of rows) {
      const shift = shifts.get(row.dataset.level ?? "0") ?? 0;
      if (!shift) continue;
      row.style.marginInlineStart = `${-shift}px`;
      row.style.paddingInlineStart = `${pad + shift}px`;
    }
  }

  private fold(id: string, open: boolean): void {
    if (open) this.open.add(id);
    else this.open.delete(id);
    this.save();
    this.render();
  }

  /** `open`: null em quem não tem nada dentro. */
  private key(e: KeyboardEvent, item: Item, open: boolean | null): void {
    const step = (by: number) => {
      const rows = this.rows();
      rows[rows.findIndex((r) => r.dataset.id === item.id) + by]?.focus();
    };
    if (e.key === "Enter") void this.plugin.openInHub(item.id, Keymap.isModEvent(e));
    else if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowUp") step(-1);
    else if (e.key === "ArrowRight" && open !== null) open ? step(1) : this.fold(item.id, true);
    else if (e.key === "ArrowLeft") {
      if (open) this.fold(item.id, false);
      else this.rows().find((r) => r.dataset.id === item.parent_id)?.focus();
    } else return;
    e.preventDefault();
  }

  // ---------- criar e renomear ----------

  private menu(item: Item): Menu {
    const menu = newMenu();
    this.newItems(menu, item.id);
    menu.addSeparator();
    menu.addItem((m) => m.setTitle("Abrir em nova aba").setIcon("file-plus-2").onClick(() => void this.plugin.openInHub(item.id, "tab")));
    menu.addItem((m) => m.setTitle("Renomear…").setIcon("pencil").onClick(() => this.startRename(item)));
    fillItemMenu(menu, item, { plugin: this.plugin, config: { new_type: "task" }, onScreen: ["child"] });
    return menu;
  }

  private newItems(menu: Menu, parent: string | null): void {
    const { index } = this.plugin.store;
    const icons: Record<ItemType, string> = { project: "folder-plus", activity: "layers", meeting: "calendar-plus", task: "square-pen" };
    for (const type of TYPES) if (index.canAttach(type, parent).ok) menu.addItem((m) => m.setTitle(NEW[type]).setIcon(icons[type]).onClick(() => this.startNew(type, parent)));
  }

  private startNew(type: ItemType, parent: string | null): void {
    this.start({ title: "", type, parent });
    if (parent) {
      this.open.add(parent);
      this.save();
    }
  }

  private startRename({ id, title }: Item): void {
    this.start({ title, id });
  }

  /** O item da linha em foco. */
  renameFocused(): boolean {
    const row = this.rows().find((r) => r === r.ownerDocument.activeElement);
    const item = row?.dataset.id && this.plugin.store.get(row.dataset.id);
    if (item) this.startRename(item);
    return !!item;
  }

  private start(field: Field): void {
    if (this.field) this.finish(this.field);
    this.field = field;
    this.render();
    const input = this.containerEl.querySelector<HTMLInputElement>(".wi-explorer-field");
    input?.focus();
    input?.select();
    input?.scrollIntoView({ block: "nearest" });
  }

  /** Grava o campo, se tiver nome. Devolve o item novo; false se a gravação foi recusada. */
  private finish(field: Field): Item | undefined | false {
    const { store } = this.plugin;
    const title = field.title.replace(/\s+/g, " ").trim();
    if (!title) return undefined;
    if ("id" in field) {
      if (store.get(field.id)?.title === title) return undefined;
      return guard(() => store.update(field.id, { title })) ? undefined : false;
    }
    const { type, parent } = field;
    // reunião exige horário: hoje, como ao mudar o tipo de uma tarefa
    const today = formatDate(new Date());
    return guard(() => store.create({ type, title, parent_id: parent, ...(type === "meeting" ? { start: `${today}T09:00`, end: `${today}T10:00` } : {}) })) ?? false;
  }

  private drawField(row: HTMLElement, field: Field): void {
    row.addClass("is-being-renamed");
    const label = "type" in field ? NEW[field.type] : "Nome";
    const input = row.createEl("input", { type: "text", cls: "wi-new-input wi-explorer-field", value: field.title, attr: { placeholder: label, "aria-label": label, "data-wi-key": "explorer-field" } });
    const close = () => {
      this.field = null;
      this.render();
    };
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("input", () => (field.title = input.value));
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") close();
      else if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        const made = this.finish(field);
        if (made === false) return;
        close();
        if (made) void this.plugin.openInHub(made.id);
      }
    });
    input.addEventListener("blur", () => {
      // depois do ciclo: saber se o campo não saiu por um redesenho
      window.setTimeout(() => {
        if (!input.isConnected || this.field !== field || input.ownerDocument.activeElement === input) return;
        if (this.finish(field) !== false) close();
      }, 0);
    });
  }

  // ---------- arrastar ----------

  private drag(row: HTMLElement, item: Item): void {
    row.addEventListener("dragstart", (e) => {
      if (!e.dataTransfer) return;
      e.dataTransfer.setData(DRAG_TYPE, item.id);
      e.dataTransfer.setData("text/plain", item.title);
      e.dataTransfer.effectAllowed = "move";
      this.dragged = item.id;
      row.addClass("is-being-dragged");
      this.containerEl.addClass("wi-drag-active");
    });
    row.addEventListener("dragend", () => {
      this.dragged = null;
      row.removeClass("is-being-dragged");
      this.containerEl.removeClass("wi-drag-active");
      this.unmarkDrop();
      // é no pointerup que o bloco aplica a atualização que ficou esperando
      this.containerEl.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    });
  }

  private unmarkDrop(): void {
    this.containerEl.querySelectorAll(".is-being-dragged-over").forEach((x) => x.removeClass("is-being-dragged-over"));
  }

  /** Soltar em cima de um item põe dentro dele; no espaço vazio, fora de tudo. A ordem não muda por aqui. */
  private acceptDrop(el: HTMLElement, parent: string | null): void {
    const { store } = this.plugin;
    const fits = (id: string) => {
      const item = store.get(id);
      if (!item || item.parent_id === parent) return false;
      return store.index.canMove(id, parent).ok || (item.type === "activity" && store.index.canMove(id, parent, "task").ok);
    };
    el.addEventListener("dragover", (e) => {
      if (!this.dragged) return;
      e.stopPropagation();
      this.unmarkDrop();
      if (!fits(this.dragged)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      el.addClass("is-being-dragged-over");
    });
    el.addEventListener("drop", (e) => {
      const id = this.dragged;
      if (!id) return;
      e.stopPropagation();
      if (!fits(id)) return;
      e.preventDefault();
      const moved = guard(() => store.reorder(id, parent, Infinity));
      if (!moved) return;
      if (moved.converted) new Notice(`"${moved.item.title}" virou tarefa: atividade só fica direto num projeto.`);
      if (parent) {
        this.open.add(parent);
        this.save();
      }
    });
  }
}
