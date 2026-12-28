// Hub: aba própria com todos os projetos e itens, usando as mesmas views do bloco `items`.
import { ItemView, type WorkspaceLeaf } from "obsidian";
import { ItemsBlock } from "../blocks/items-block";
import {
  HUB_ARCHIVED,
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
import { newLooseTask } from "../ui/actions";
import type { ViewState } from "./shared";

export const HUB_VIEW = "work-items-hub";

class HubBlock extends ItemsBlock {
  private readonly filters: HubState;

  constructor(el: HTMLElement, plugin: WorkItemsPlugin) {
    super(el, plugin, "", HUB_VIEW, null);
    this.filters = hubState(plugin.hubFilters);
  }

  protected override parse(): ReturnType<typeof parseBlock> {
    for (const { key } of HUB_TABS) {
      const f = this.filters[key];
      // projeto excluído enquanto estava no filtro
      if (f.project && f.project !== NO_PROJECT && !this.plugin.store.get(f.project)) f.project = null;
    }
    return parseBlock(hubConfig(this.filters));
  }

  /** Fixa: a aba escolhida não muda quando um filtro muda. */
  protected override stateKey(): string {
    return HUB_VIEW;
  }

  /** Projetos começam recolhidos: a tabela geral abre como lista de projetos e itens soltos. */
  protected override initialState(): ViewState {
    const projects = this.plugin.store.index.all().filter((i) => i.type === "project");
    return { collapsed: new Set(projects.map((p) => p.id)), month: null };
  }

  protected override drawToolbar(el: HTMLElement, active: number, state: ViewState): void {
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

    const wanted = HUB_ARCHIVED[f.archived].value;
    const projects = index
      .all()
      .filter((i) => i.type === "project" && (wanted === "all" || i.archived === wanted || i.id === f.project))
      .sort((a, b) => a.title.localeCompare(b.title, "pt"));
    select(
      "Projeto",
      [["", "Todos"], [NO_PROJECT, "Sem projeto"], ...projects.map((p): [string, string] => [p.id, p.title])],
      f.project ?? "",
      (v) => {
        // o projeto escolhido abre expandido
        state.collapsed.delete(v);
        apply({ project: v || null, ...(v === NO_PROJECT ? { category: null } : {}) });
      },
    );
    select("Tipo", entries(HUB_TYPE), f.type, (v) => apply({ type: v as HubFilters["type"] }));
    // no quadro, o status já são as colunas
    if (tab !== "kanban") select("Status", entries(HUB_STATUS), f.status, (v) => apply({ status: v as HubFilters["status"] }));
    if (f.project !== NO_PROJECT) {
      const used = new Set(index.all().map((i) => i.category).filter((c): c is string => !!c));
      if (f.category) used.add(f.category);
      const cats = [...used].sort((a, b) => a.localeCompare(b, "pt"));
      select("Categoria", [["", "Todas"], ...cats.map((c): [string, string] => [c, c])], f.category ?? "", (v) => apply({ category: v || null }));
    }
    select("Situação", entries(HUB_ARCHIVED), f.archived, (v) => apply({ archived: v as HubFilters["archived"] }));

    if (!isDefault(tab, f)) {
      const clear = bar.createEl("button", { cls: "wi-hub-clear", text: "Limpar filtros" });
      clear.addEventListener("click", () => apply(hubDefaults(tab)));
    }
    // a linha "+ Novo" da tabela geral cria projeto; tarefa solta tem o seu botão
    if (tab === "table" && f.type === "all" && !f.project && !f.category && f.archived !== "archived") {
      const add = bar.createEl("button", { cls: "wi-hub-add", text: "+ Tarefa sem projeto" });
      add.addEventListener("click", () => newLooseTask(this.plugin));
    }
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
