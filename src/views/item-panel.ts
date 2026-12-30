// Painel lateral: a tela inicial, com os projetos, a árvore de um deles ou a página de um item.
import { ItemView, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { ITEM_VIEW, openSide } from "../ui/actions";
import { ItemPage } from "./item-page";

export class ItemPanelView extends ItemView {
  readonly page: ItemPage;

  constructor(leaf: WorkspaceLeaf, plugin: WorkItemsPlugin) {
    super(leaf);
    this.page = new ItemPage(this.contentEl, plugin, {
      leaf,
      home: "Projetos",
      inPanel: true,
      open: (id) => void openSide(plugin, id),
      // o estilo da aba do Bases, com que as visualizações contam, é escolhido por este atributo
      drawn: (item) => (this.containerEl.dataset.type = item ? "bases" : ITEM_VIEW),
    });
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
    this.addChild(this.page);
  }

  /** Chamado pelo comando nativo de busca (Cmd+F). */
  showSearch(): void {
    this.page.showSearch();
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), item: this.page.item, project: this.page.project };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const { item, project } = (state ?? {}) as { item?: unknown; project?: unknown };
    this.page.show(typeof item === "string" ? item : null, typeof project === "string" ? project : null);
    await super.setState(state, result);
  }
}
