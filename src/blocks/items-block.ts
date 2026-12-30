// Bloco `items`.
import { Component, MarkdownRenderChild, parseYaml } from "obsidian";
import { formatDate } from "../model/dates";
import { query } from "../model/query";
import type WorkItemsPlugin from "../main";
import { renderTable } from "../views/table";
import { newViewState, type ViewContext, type ViewState } from "../views/shared";
import { renderKanban } from "../views/kanban";
import { renderTree } from "../views/tree";
import { renderCalendar } from "../views/calendar";
import { renderGantt } from "../views/gantt";
import { renderDashboard } from "../views/dashboard";
import { VIEWS, parseBlock, type BlockConfig, type ViewKind } from "./config";

const RENDER_DEBOUNCE_MS = 50;

type Renderer = (el: HTMLElement, ctx: ViewContext) => void;
const RENDERERS: Record<ViewKind, Renderer> = {
  table: renderTable,
  kanban: renderKanban,
  tree: renderTree,
  calendar: renderCalendar,
  gantt: renderGantt,
  dashboard: renderDashboard,
};

/** Views que sempre listam em ordem de árvore, qualquer que seja o sort. */
const TREE_ORDER: ViewKind[] = ["tree", "gantt"];
/** Views que não mostram o que está dentro de projeto parado. */
const HIDE_STOPPED: ViewKind[] = ["kanban", "calendar", "dashboard"];

/** Chave da aba lembrada: nota + conteúdo do bloco (hash). */
function tabKey(sourcePath: string, source: string): string {
  let h = 5381;
  for (let i = 0; i < source.length; i++) h = ((h << 5) + h + source.charCodeAt(i)) | 0;
  return `${sourcePath}#${(h >>> 0).toString(36)}`;
}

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
  /** Escondido (outra aba, cópia do editor em modo leitura), o bloco só se redesenha ao aparecer. */
  private stale = false;
  /** Dono do que precisa ser desmontado a cada redesenho. */
  protected drawing = new Component();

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
    // escolher num seletor já encerra a edição: sem isto o redesenho esperava o foco sair dele
    this.registerDomEvent(this.containerEl, "change", (e) => {
      if (e.target instanceof HTMLSelectElement) e.target.dataset.wiRerender = "1";
    });
    this.registerDomEvent(this.containerEl, "pointerup", () => {
      window.setTimeout(() => {
        if (this.pending && !this.isEditing()) this.render();
      }, 0);
    });
    this.registerDomEvent(this.containerEl, "focusout", () => {
      window.setTimeout(() => {
        if (this.pending && !this.isEditing()) this.render();
      }, 0);
    });
    const shown = new ResizeObserver(() => {
      if (!this.stale || !this.containerEl.isShown()) return;
      // fora do observador: o desenho muda o tamanho do próprio bloco
      window.setTimeout(() => {
        if (this.stale) this.renderIfShown();
      }, 0);
    });
    shown.observe(this.containerEl);
    this.register(() => shown.disconnect());
    void this.plugin.ready.then(() => this.renderIfShown());
  }

  private renderIfShown(): void {
    // na exportação para PDF o bloco nunca chega a aparecer
    if (this.containerEl.isShown() || this.containerEl.closest(".print")) this.render();
    else this.stale = true;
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
      else this.renderIfShown();
    }, RENDER_DEBOUNCE_MS);
  }

  /** Campo com foco dentro do bloco (exceto a linha "+ Adicionar" vazia, que aceita re-render). */
  private isEditing(): boolean {
    if (this.containerEl.querySelector(".wi-drag-active") || this.containerEl.matches(".wi-drag-active")) return true;
    const a = this.containerEl.ownerDocument.activeElement;
    if (!(a instanceof HTMLElement) || !this.containerEl.contains(a)) return false;
    if (!a.matches("input:not([type=checkbox]), select, textarea, .cm-content, .date-input, .date-input *")) return false;
    // a própria ação do campo pediu redesenho (ex.: Tab na tabela muda o recuo); o foco volta por data-wi-key
    if (a.dataset.wiRerender) return false;
    if (a.matches(".wi-new-input") && !(a as HTMLInputElement).value) return false;
    return true;
  }

  render(): void {
    this.pending = false;
    this.stale = false;
    const el = this.containerEl;
    const active = el.ownerDocument.activeElement;
    const focusKey = active instanceof HTMLElement && el.contains(active) ? active.getAttribute("data-wi-key") : null;
    const scrollers = [...el.querySelectorAll<HTMLElement>("[data-wi-scroll]")].map((s) => [s.dataset.wiScroll, s.scrollLeft + Number(s.dataset.wiOrigin ?? 0), s.scrollTop] as const);
    this.removeChild(this.drawing);
    this.drawing = this.addChild(new Component());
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
        // wiOrigin: onde o conteúdo começa; se mudar (Gantt com datas novas), o que se via continua no lugar
        s.scrollLeft = left - Number(s.dataset.wiOrigin ?? 0);
        s.scrollTop = top;
      }
    }
    if (focusKey) {
      const f = el.querySelector<HTMLElement>(`[data-wi-key="${focusKey}"]`);
      f?.focus({ preventScroll: f.tabIndex < 0 }); // a barra marcada pode ter saído da tela
      if (f instanceof HTMLInputElement && f.type === "text") f.setSelectionRange(f.value.length, f.value.length);
    }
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

  /** Estado de cada aba (recolhidos, mês do calendário), só em memória. */
  private readonly tabStates: ViewState[] = [];

  protected parse(): ReturnType<typeof parseBlock> {
    return parseBlock(this.source.trim() ? parseYaml(this.source) : null, this.plugin.ownStatuses());
  }

  protected initialState(_active: number): ViewState {
    return newViewState();
  }

  override onunload(): void {
    for (const s of this.tabStates) s?.popover?.close();
    super.onunload();
  }

  /** Barra entre as abas e a view (filtros do hub); null se não houver. */
  protected drawToolbar(_el: HTMLElement, _active: number, _state: ViewState): HTMLElement | null {
    return null;
  }

  /** Chave da aba lembrada. */
  protected stateKey(): string {
    return tabKey(this.sourcePath, this.source);
  }

  protected draw(el: HTMLElement): void {
    let parsed: ReturnType<typeof parseBlock>;
    try {
      parsed = this.parse();
    } catch (e) {
      this.error(`Configuração inválida do bloco items: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const { tabs } = parsed;
    const key = this.stateKey();
    const active = Math.min(this.plugin.getTab(key), tabs.length - 1);
    let tabBar: HTMLElement | null = null;
    if (parsed.tabbed) {
      const bar = (tabBar = el.createDiv({ cls: "wi-tabs", attr: { role: "tablist" } }));
      tabs.forEach((t, i) => {
        const b = bar.createEl("button", {
          cls: `wi-tab${i === active ? " is-active" : ""}`,
          text: t.name,
          attr: { role: "tab", "aria-selected": String(i === active), "data-wi-key": `tab:${i}` },
        });
        b.addEventListener("click", () => {
          if (i === this.plugin.getTab(key)) return;
          this.tabStates[i]?.ganttOrder.clear();
          this.plugin.setTab(key, i);
          this.render();
        });
      });
    }
    const config = tabs[active].config;
    el.toggleClass("wi-full-width", config.width === "full");
    const state = (this.tabStates[active] ??= this.initialState(active));
    const body = parsed.tabbed ? el.createDiv({ cls: "wi-tab-body" }) : el;
    const toolbar = this.drawToolbar(body, active, state) ?? tabBar;
    // elemento próprio: a view se redesenha sozinha (recolher) sem apagar a barra de filtros
    this.drawView(parsed.tabbed ? body.createDiv() : body, config, state, toolbar, `${key}:${active}`);
  }

  private drawView(el: HTMLElement, config: BlockConfig, state: ViewState, toolbar: HTMLElement | null, layoutKey: string): void {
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
        category: config.category,
        unassigned: config.unassigned,
        hideStopped: HIDE_STOPPED.includes(config.view),
        depth: config.depth,
        sort: TREE_ORDER.includes(config.view) ? "tree" : config.sort,
      },
      { showCancelled: this.plugin.settings.showCancelled },
    );
    const { mode = config.mode } = this.plugin.getTableLayout(layoutKey);
    const ctx: ViewContext = {
      plugin: this.plugin,
      owner: this.drawing,
      config: { ...config, mode },
      saveMode: (next) => this.plugin.setTableLayout(layoutKey, { ...this.plugin.getTableLayout(layoutKey), mode: next }),
      rows,
      rootId,
      sourcePath: this.sourcePath,
      today: formatDate(new Date()),
      toolbar,
      state,
      layout: {
        get: () => this.plugin.getTableLayout(layoutKey),
        set: (change) => {
          if (change.filters) state.filtered = { collapsed: new Set(), fresh: new Set() };
          this.plugin.setTableLayout(layoutKey, { ...this.plugin.getTableLayout(layoutKey), ...change });
        },
      },
    };
    this.containerEl.removeClass(...VIEWS.map((v) => `wi-view-${v}`));
    this.containerEl.addClass(`wi-view-${config.view}`);
    RENDERERS[config.view](el, ctx);
  }
}
