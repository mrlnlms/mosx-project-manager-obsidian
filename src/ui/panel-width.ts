// Largura própria do painel lateral: a que o usuário deixou ao arrastar a borda com ele à vista.
// O Obsidian guarda uma só para a barra inteira; as outras abas dela continuam com a delas.
import { Component, type WorkspaceLeaf } from "obsidian";
import type WorkItemsPlugin from "../main";
import { ITEM_VIEW } from "./actions";

/** Parte interna da barra lateral. Conferida no Obsidian 1.16.2; sem ela (celular, update), nada muda de tamanho. */
interface Dock {
  size: number;
  setSize(size: number): void;
}

interface Widths {
  panel?: number;
  others?: number;
}

/** Fica no aparelho, e não nas configurações: cada tela tem o seu tamanho. */
const KEY = "work-items-panel-width";
/** O máximo que o Obsidian deixa a borda alcançar. */
const MAX = 0.8;

export class PanelWidth extends Component {
  /** Barra em que o painel está à vista, e o tamanho com que ela ficou. */
  private shown: { dock: Dock; size: number } | null = null;

  constructor(private readonly plugin: WorkItemsPlugin) {
    super();
  }

  override onload(): void {
    const { workspace } = this.plugin.app;
    this.registerEvent(workspace.on("layout-change", () => this.sync()));
    this.registerEvent(
      workspace.on("resize", () => {
        this.sync();
        // só muda de tamanho sem passar por aqui quando a borda é arrastada
        if (!this.shown || this.shown.dock.size === this.shown.size) return;
        this.shown.size = this.shown.dock.size;
        this.save({ panel: this.shown.size });
      }),
    );
    workspace.onLayoutReady(() => this.sync());
  }

  override onunload(): void {
    this.leave();
  }

  /** `opening`: o painel que vai ser mostrado em seguida. Mudar antes deixa a barra abrir já no tamanho certo. */
  sync(opening?: WorkspaceLeaf): void {
    const leaf = opening ?? this.plugin.app.workspace.getLeavesOfType(ITEM_VIEW).find((l) => this.dockOf(l) && isCurrent(l));
    const dock = leaf ? this.dockOf(leaf) : null;
    if (this.shown?.dock === dock) return;
    this.leave();
    if (!dock) return;
    const { panel, others } = this.saved();
    const size = panel ? Math.min(panel, this.plugin.app.workspace.containerEl.clientWidth * MAX) : dock.size;
    // reaberto com o painel à vista, o tamanho da barra já é o dele
    if (dock.size !== size || others === undefined) this.save({ others: dock.size });
    this.shown = { dock, size };
    this.resize(dock, size);
  }

  private leave(): void {
    const { shown } = this;
    this.shown = null;
    const { others } = this.saved();
    if (shown && others) this.resize(shown.dock, others);
  }

  private resize(dock: Dock, size: number): void {
    if (dock.size === size) return;
    dock.setSize(size);
    // depois que a aba tiver trocado: o aviso passa por `sync`
    window.setTimeout(() => this.plugin.app.workspace.trigger("resize"), 0);
  }

  private dockOf(leaf: WorkspaceLeaf): Dock | null {
    const { leftSplit, rightSplit } = this.plugin.app.workspace;
    const root = leaf.getRoot();
    if (root !== leftSplit && root !== rightSplit) return null;
    const dock = root as unknown as Partial<Dock>;
    return typeof dock.setSize === "function" && typeof dock.size === "number" ? (dock as Dock) : null;
  }

  private saved(): Widths {
    const raw: unknown = this.plugin.app.loadLocalStorage(KEY);
    if (!raw || typeof raw !== "object") return {};
    const size = (v: unknown) => (typeof v === "number" && v > 0 ? v : undefined);
    const { panel, others } = raw as Record<string, unknown>;
    return { panel: size(panel), others: size(others) };
  }

  private save(change: Widths): void {
    this.plugin.app.saveLocalStorage(KEY, { ...this.saved(), ...change });
  }
}

/** Com a barra recolhida, a aba escolhida continua sendo a que aparece ao abrir. */
function isCurrent(leaf: WorkspaceLeaf): boolean {
  const tabs = leaf.parent as unknown as { children?: unknown[]; currentTab?: number };
  return tabs.children?.[tabs.currentTab ?? 0] === leaf;
}
