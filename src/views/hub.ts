// Hub: aba própria com todos os projetos e itens, usando as mesmas views do bloco `items`.
import { ItemView, type WorkspaceLeaf } from "obsidian";
import { ItemsBlock } from "../blocks/items-block";
import { HUB_STATUS, hubConfig, type HubFilters, type HubStatus } from "../blocks/hub-config";
import { parseBlock } from "../blocks/config";
import type WorkItemsPlugin from "../main";

export const HUB_VIEW = "work-items-hub";

class HubBlock extends ItemsBlock {
  private readonly filters: HubFilters = { status: "open", category: null };

  constructor(el: HTMLElement, plugin: WorkItemsPlugin) {
    super(el, plugin, "", HUB_VIEW, null);
  }

  protected override parse(): ReturnType<typeof parseBlock> {
    return parseBlock(hubConfig(this.filters));
  }

  /** Fixa: a aba escolhida não muda quando o filtro muda. */
  protected override stateKey(): string {
    return HUB_VIEW;
  }

  protected override draw(el: HTMLElement): void {
    const bar = el.createDiv({ cls: "wi-hub-filters" });
    const select = (label: string, options: [string, string][], value: string, onPick: (v: string) => void) => {
      const box = bar.createEl("label", { text: label });
      const sel = box.createEl("select", { cls: "dropdown" });
      for (const [v, text] of options) sel.createEl("option", { value: v, text });
      sel.value = value;
      sel.addEventListener("change", () => {
        onPick(sel.value);
        this.render();
      });
    };
    select("Status", Object.entries(HUB_STATUS).map(([k, v]) => [k, v.label]), this.filters.status, (v) => (this.filters.status = v as HubStatus));
    const used = new Set(this.plugin.store.index.all().map((i) => i.category).filter((c): c is string => !!c));
    if (this.filters.category) used.add(this.filters.category);
    const cats = [...used].sort((a, b) => a.localeCompare(b, "pt"));
    select("Categoria", [["", "Todas"], ...cats.map((c): [string, string] => [c, c])], this.filters.category ?? "", (v) => (this.filters.category = v || null));
    super.draw(el);
  }
}

export class HubView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(leaf);
    this.navigation = true;
  }

  getViewType(): string {
    return HUB_VIEW;
  }
  getDisplayText(): string {
    return "Hub de projetos";
  }
  override getIcon(): string {
    return "folder-kanban";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("wi-hub");
    this.addChild(new HubBlock(this.contentEl.createDiv(), this.plugin));
  }
}

export async function openHub(plugin: WorkItemsPlugin): Promise<void> {
  const { workspace } = plugin.app;
  const open = workspace.getLeavesOfType(HUB_VIEW)[0];
  const leaf = open ?? workspace.getLeaf("tab");
  if (!open) await leaf.setViewState({ type: HUB_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}
