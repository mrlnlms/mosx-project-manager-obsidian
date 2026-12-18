// Bloco `items` (SPEC §6.1).
import { MarkdownRenderChild, parseYaml } from "obsidian";
import { formatDate } from "../model/dates";
import { query } from "../model/query";
import type WorkItemsPlugin from "../main";
import { renderTable } from "../views/table";
import type { ViewContext, ViewState } from "../views/shared";
import { renderKanban } from "../views/kanban";
import { renderTree } from "../views/tree";
import { renderCalendar } from "../views/calendar";
import { renderGantt } from "../views/gantt";
import { parseConfig, type BlockConfig, type ViewKind } from "./config";

const RENDER_DEBOUNCE_MS = 50;

type Renderer = (el: HTMLElement, ctx: ViewContext) => void;
const RENDERERS: Record<ViewKind, Renderer> = {
  table: renderTable,
  kanban: renderKanban,
  tree: renderTree,
  calendar: renderCalendar,
  gantt: renderGantt,
};

/** Views que sempre listam em ordem de árvore, qualquer que seja o sort. */
const TREE_ORDER: ViewKind[] = ["tree", "gantt"];

/** item_id do frontmatter da nota (cache de metadados, com o frontmatter do contexto como reserva). */
export function noteItemId(plugin: WorkItemsPlugin, sourcePath: string, ctxFrontmatter: unknown): string | null {
  const fm = plugin.app.metadataCache.getCache(sourcePath)?.frontmatter ?? (ctxFrontmatter as Record<string, unknown> | null);
  const v = fm?.item_id;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * Componente base dos blocos: re-render com debounce ao mudar o store e adiamento
 * enquanto um campo do bloco tem foco (aplicado no blur).
 */
export abstract class LiveBlock extends MarkdownRenderChild {
  private timer: number | null = null;
  private pending = false;
  protected readonly viewState: ViewState = { collapsed: new Set(), month: null };

  constructor(
    el: HTMLElement,
    protected readonly plugin: WorkItemsPlugin,
    protected readonly sourcePath: string,
    protected readonly ctxFrontmatter: unknown,
  ) {
    super(el);
  }

  override onload(): void {
    this.plugin.mounted.add(this);
    this.register(this.plugin.subscribe(() => this.schedule()));
    this.registerEvent(
      this.plugin.app.metadataCache.on("changed", (file) => {
        if (file.path === this.sourcePath) this.schedule();
      }),
    );
    this.registerDomEvent(this.containerEl, "focusout", () => {
      window.setTimeout(() => {
        if (this.pending && !this.isEditing()) this.render();
      }, 0);
    });
    void this.plugin.ready.then(() => this.render());
  }

  override onunload(): void {
    this.plugin.mounted.delete(this);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  schedule(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      if (this.isEditing()) this.pending = true;
      else this.render();
    }, RENDER_DEBOUNCE_MS);
  }

  /** Campo com foco dentro do bloco (exceto o "+ Novo item" vazio, que aceita re-render). */
  private isEditing(): boolean {
    const a = this.containerEl.ownerDocument.activeElement;
    if (!(a instanceof HTMLElement) || !this.containerEl.contains(a)) return false;
    if (!a.matches("input, select, textarea")) return false;
    if (a.matches(".wi-new-input") && !(a as HTMLInputElement).value) return false;
    return true;
  }

  render(): void {
    this.pending = false;
    const el = this.containerEl;
    const active = el.ownerDocument.activeElement;
    const focusKey = active instanceof HTMLElement && el.contains(active) ? active.getAttribute("data-wi-key") : null;
    const scrollers = [...el.querySelectorAll<HTMLElement>("[data-wi-scroll]")].map((s) => [s.dataset.wiScroll, s.scrollLeft, s.scrollTop] as const);
    el.empty();
    el.addClass("wi-block");
    try {
      this.draw(el);
    } catch (e) {
      el.empty();
      this.error(e instanceof Error ? e.message : String(e));
      console.error("[work-items]", e);
    }
    for (const [key, left, top] of scrollers) {
      const s = el.querySelector<HTMLElement>(`[data-wi-scroll="${key}"]`);
      if (s) {
        s.scrollLeft = left;
        s.scrollTop = top;
      }
    }
    if (focusKey) el.querySelector<HTMLElement>(`[data-wi-key="${focusKey}"]`)?.focus();
  }

  protected error(message: string): void {
    this.containerEl.createDiv({ cls: "wi-error", text: message });
  }

  protected abstract draw(el: HTMLElement): void;
}

export class ItemsBlock extends LiveBlock {
  constructor(
    el: HTMLElement,
    plugin: WorkItemsPlugin,
    private readonly source: string,
    sourcePath: string,
    ctxFrontmatter: unknown,
  ) {
    super(el, plugin, sourcePath, ctxFrontmatter);
  }

  protected draw(el: HTMLElement): void {
    let config: BlockConfig;
    try {
      config = parseConfig(this.source.trim() ? parseYaml(this.source) : null);
    } catch (e) {
      this.error(`Configuração inválida do bloco items: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const store = this.plugin.store;
    let rootId: string | null = null;
    if (config.scope === "this") {
      rootId = noteItemId(this.plugin, this.sourcePath, this.ctxFrontmatter);
      if (!rootId) {
        this.error("scope: this precisa de item_id no frontmatter desta nota. Use scope: all ou o id de um item.");
        return;
      }
    } else if (config.scope !== "all") rootId = config.scope;
    if (rootId !== null && !store.get(rootId)) {
      this.error(`Item não encontrado: ${rootId} (excluído ou id errado).`);
      return;
    }

    const rows = query(
      store.index,
      {
        root: rootId,
        includeSelf: rootId !== null && config.include_self,
        types: config.types,
        status: config.status,
        tags: config.tags,
        depth: config.depth,
        sort: TREE_ORDER.includes(config.view) ? "tree" : config.sort,
      },
      { showCancelled: this.plugin.settings.showCancelled },
    );
    const ctx: ViewContext = {
      plugin: this.plugin,
      config,
      rows,
      rootId,
      sourcePath: this.sourcePath,
      today: formatDate(new Date()),
      state: this.viewState,
    };
    el.addClass(`wi-view-${config.view}`);
    RENDERERS[config.view](el, ctx);
  }
}
