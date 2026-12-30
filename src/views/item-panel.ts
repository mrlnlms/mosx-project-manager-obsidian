// Painel lateral: a tela inicial com os projetos (item-home.ts) ou um item para editar. Acompanha as mudanças do store.
import { ItemView, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { LiveBlock } from "../blocks/items-block";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import type { Item } from "../model/types";
import { pickNote, unlinkNote } from "../notes/link";
import { createNote, noteFile } from "../notes/promote";
import { ITEM_VIEW, addChildButtons, openNote, openPanel } from "../ui/actions";
import { renderItemFields } from "../ui/fields";
import { renderHome, type HomeState } from "./item-home";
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

  readonly home: HomeState = { open: new Map(), closedShown: new Set(), draft: null };

  protected draw(el: HTMLElement): void {
    const { store } = this.plugin;
    if (!this.itemId) {
      renderHome(el, this.menu, formatDate(new Date()), this.home, () => this.render());
      return;
    }
    const crumbs = el.createDiv({ cls: "wi-crumbs wi-panel-path" });
    const crumb = (text: string, id: string | null) => {
      if (id) crumbs.createSpan({ cls: "wi-crumb-sep", text: "/" });
      const link = crumbs.createEl("a", { cls: "wi-crumb", text, href: "#" });
      link.addEventListener("click", (e) => {
        e.preventDefault();
        void openPanel(this.plugin, id);
      });
    };
    crumb("Projetos", null);
    const item = store.get(this.itemId);
    if (!item) {
      emptyState(el, "Este item não existe mais.");
      return;
    }
    for (const a of store.index.pathOf(item.id).ancestors) crumb(a.title, a.id);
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
    else {
      button("file-plus", "Criar nota", (i) => void createNote(this.plugin, i));
      if (item.type === "project") button("link", "Vincular nota…", (i) => pickNote(this.plugin, i));
    }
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
    return "Projetos";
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
    if (changed) this.block.home.draft = null;
    this.block.render();
    if (changed) this.contentEl.scrollTop = 0; // quem veio do fim da lista começa pelo título
    await super.setState(state, result);
  }
}
