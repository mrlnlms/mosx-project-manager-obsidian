// Painel lateral de edição: abre pela seta na tabela ou pelo clique no calendário e no Gantt e acompanha as mudanças do store.
import { ItemView, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Item } from "../model/types";
import { pickNote, unlinkNote } from "../notes/link";
import { createNote, noteFile } from "../notes/promote";
import { ITEM_VIEW, addChildButtons, editItem, openNote } from "../ui/actions";
import { renderItemFields } from "../ui/fields";
import { renderInsights } from "./item-insights";
import { renderSummary, type SummaryState } from "./item-summary";
import { emptyState, menuButton, orphanMark, type MenuContext } from "./shared";

class ItemPanelBlock extends LiveBlock {
  itemId: string | null = null;

  constructor(el: HTMLElement, plugin: WorkItemsPlugin) {
    super(el, plugin, "", null);
  }

  private readonly menu: MenuContext = { plugin: this.plugin, config: { new_type: "task" } };

  private readonly summary: SummaryState = { closed: false, open: new Map() };

  protected draw(el: HTMLElement): void {
    const { store } = this.plugin;
    const item = this.itemId ? store.get(this.itemId) : undefined;
    if (!item) {
      emptyState(el, this.itemId ? "Este item não existe mais." : "Clique na seta ao lado do nome de um item para editar aqui.");
      return;
    }
    const { ancestors } = store.index.pathOf(item.id);
    if (ancestors.length) {
      const crumbs = el.createDiv({ cls: "wi-crumbs wi-panel-path" });
      ancestors.forEach((a, i) => {
        if (i) crumbs.createSpan({ cls: "wi-crumb-sep", text: "/" });
        const link = crumbs.createEl("a", { cls: "wi-crumb", text: a.title, href: "#" });
        link.addEventListener("click", (e) => {
          e.preventDefault();
          void editItem(this.plugin, a);
        });
      });
    }
    renderItemFields(el, item, this.plugin, this.drawing, {
      besideTitle: (row) => {
        orphanMark(row, store.index, item);
        menuButton(row, item, this.menu);
      },
      aboveDescription: (parent) => {
        const today = formatDate(new Date());
        renderInsights(parent, item, this.plugin, today);
        renderSummary(parent, item, this.menu, today, this.summary);
      },
    });

    const actions = el.createDiv({ cls: "wi-item-actions" });
    const has = !!item.note && !!noteFile(this.plugin, item);
    const button = (icon: string, text: string, run: (cur: Item) => void) => {
      const b = actions.createEl("button", { cls: "wi-add-child-btn" });
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), icon);
      b.createSpan({ text });
      b.addEventListener("click", () => {
        const cur = store.get(item.id);
        if (cur) run(cur);
      });
    };
    if (item.note) button("file-text", "Abrir nota", (i) => void openNote(this.plugin, i));
    else if (item.type === "project") button("link", "Vincular nota…", (i) => pickNote(this.plugin, i));
    else button("file-plus", "Criar nota", (i) => void createNote(this.plugin, i));
    if (item.type === "project" && has) button("unlink", "Desvincular nota", (i) => void unlinkNote(this.plugin, i));
    addChildButtons(actions, this.plugin, item);
  }
}

export class ItemPanelView extends ItemView {
  private readonly block: ItemPanelBlock;

  constructor(leaf: WorkspaceLeaf, plugin: WorkItemsPlugin) {
    super(leaf);
    this.block = new ItemPanelBlock(this.contentEl.createDiv(), plugin);
  }

  getViewType(): string {
    return ITEM_VIEW;
  }
  getDisplayText(): string {
    return "Editar item";
  }
  override getIcon(): string {
    return "square-pen";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.addClass("wi-item-view");
    this.addChild(this.block);
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), item: this.block.itemId };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const id = (state as { item?: unknown } | null)?.item;
    const next = typeof id === "string" ? id : null;
    const changed = next !== this.block.itemId;
    this.block.itemId = next;
    this.block.render();
    if (changed) this.contentEl.scrollTop = 0; // quem veio do fim da lista começa pelo título
    await super.setState(state, result);
  }
}
