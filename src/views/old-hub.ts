// Hub antigo (o oficial é `bases/hub.ts`): aba própria com todos os projetos e itens, usando as mesmas views do bloco `items`.
import { ItemView, type WorkspaceLeaf } from "obsidian";
import { ItemsBlock } from "../blocks/items-block";
import {
  HUB_STATUS,
  HUB_TABS,
  HUB_TYPE,
  NO_PROJECT,
  hubConfig,
  hubDefaults,
  hubState,
  isDefault,
  type HubFilters,
  type HubState,
  type HubTab,
} from "../blocks/hub-config";
import { parseBlock } from "../blocks/config";
import type WorkItemsPlugin from "../main";
import { newViewState, type ViewState } from "./shared";

/** O valor é o de quando este era o único hub: abas abertas e filtros guardados dependem dele. */
export const OLD_HUB_VIEW = "work-items-hub";

class HubBlock extends ItemsBlock {
  private readonly filters: HubState;

  constructor(el: HTMLElement, plugin: WorkItemsPlugin) {
    super(el, plugin, "", OLD_HUB_VIEW, null);
    this.filters = hubState(plugin.hubFilters);
  }

  protected override parse(): ReturnType<typeof parseBlock> {
    for (const { key } of HUB_TABS) {
      const f = this.filters[key];
      // projeto excluído enquanto estava no filtro
      if (f.project && f.project !== NO_PROJECT && !this.plugin.store.get(f.project)) f.project = null;
    }
    const own = this.plugin.ownStatuses();
    return parseBlock(hubConfig(this.filters, own), own);
  }

  /** Fixa: a aba escolhida não muda quando um filtro muda. */
  protected override stateKey(): string {
    return OLD_HUB_VIEW;
  }

  /** Na tabela, projetos começam recolhidos (lista de projetos e itens soltos); o cronograma abre inteiro. */
  protected override initialState(active: number): ViewState {
    const projects = this.plugin.store.index.all().filter((i) => i.type === "project" && HUB_TABS[active].key === "table");
    return newViewState(projects.map((p) => p.id));
  }

  protected override drawToolbar(el: HTMLElement, active: number, state: ViewState): HTMLElement {
    const { index } = this.plugin.store;
    const tab: HubTab = HUB_TABS[active].key;
    const f = this.filters[tab];
    const bar = el.createDiv({ cls: "wi-hub-filters" });
    const apply = (patch: Partial<HubFilters>) => {
      Object.assign(f, patch);
      this.plugin.saveHubFilters(this.filters);
      this.render();
    };
    const select = (label: string, options: [string, string][], value: string, onPick: (v: string) => void) => {
      const box = bar.createEl("label", { text: label });
      const sel = box.createEl("select", { cls: "dropdown", attr: { "data-wi-filter": label } });
      for (const [v, text] of options) sel.createEl("option", { value: v, text });
      sel.value = value;
      sel.addEventListener("change", () => onPick(sel.value));
    };
    const entries = (o: Record<string, { label: string }>) => Object.entries(o).map(([k, v]): [string, string] => [k, v.label]);

    const projects = index
      .all()
      .filter((i) => i.type === "project")
      .sort((a, b) => a.title.localeCompare(b.title, "pt"));
    select(
      "Projeto",
      [["", "Todos"], [NO_PROJECT, "Sem projeto"], ...projects.map((p): [string, string] => [p.id, p.title])],
      f.project ?? "",
      (v) => {
        // o projeto escolhido abre expandido
        state.collapsed.delete(v);
        apply({ project: v || null });
      },
    );
    // no Início, tipo e status já são os cartões
    if (tab !== "dashboard") select("Tipo", entries(HUB_TYPE), f.type, (v) => apply({ type: v as HubFilters["type"] }));
    // no quadro, o status já são as colunas
    if (tab !== "kanban" && tab !== "dashboard") select("Status", entries(HUB_STATUS), f.status, (v) => apply({ status: v as HubFilters["status"] }));

    if (!isDefault(tab, f)) {
      const clear = bar.createEl("button", { cls: "wi-hub-clear", text: "Limpar filtros" });
      clear.addEventListener("click", () => apply(hubDefaults(tab)));
    }
    return bar;
  }
}

export class OldHubView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WorkItemsPlugin,
  ) {
    super(leaf);
    this.navigation = true;
  }

  getViewType(): string {
    return OLD_HUB_VIEW;
  }
  getDisplayText(): string {
    return "Hub antigo";
  }
  override getIcon(): string {
    return "history";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("wi-hub");
    this.addChild(new HubBlock(this.contentEl.createDiv(), this.plugin));
  }
}

export async function openOldHub(plugin: WorkItemsPlugin): Promise<void> {
  const { workspace } = plugin.app;
  const open = workspace.getLeavesOfType(OLD_HUB_VIEW)[0];
  const leaf = open ?? workspace.getLeaf("tab");
  if (!open) await leaf.setViewState({ type: OLD_HUB_VIEW, active: true });
  await workspace.revealLeaf(leaf);
}
