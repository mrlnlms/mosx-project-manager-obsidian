// O hub com o Bases desligado: mesma aparência e mesmas visualizações. O que é do Bases (tabela e botões da barra) dá lugar a um aviso.
import { Component, parseYaml, setIcon, stringifyYaml } from "obsidian";
import type WorkItemsPlugin from "../main";
import type { Item } from "../model/types";
import { newViewState, type ViewState } from "../views/shared";
import { BOARDS, BoardBlock, cardFields, clickAdd, drawBoard, nameColumn, tableColumnSize } from "./boards";
import { allFields } from "./fields";
import type { HubHost } from "./hub-screen";
import { HubScopeBar } from "./hub-scope";
import { HubTabs } from "./hub-tabs";
import { savedBase, savedGroups, type SavedBase, type SavedView } from "./offline";
import { TYPES_KEY, enterScope, hiddenTypes, inProject, noCounts, savedTypes, scopeRoot, type HubScope } from "./scope";
import { LABELS } from "./source";
import { TABLE_VIEW } from "./table";
import { FIXED, HOME_TYPE, isHubHome } from "./templates";
import { newMenu } from "../ui/menu";

/** O mesmo das tabelas de itens no seletor do Bases. */
const TABLE_ICON = "folder-kanban";

export const iconOf = (v: SavedView) => BOARDS.find((b) => b.type === v.type)?.icon ?? TABLE_ICON;
export const isFixed = (v: SavedView) => v.options[FIXED] === true;

export interface OfflineReason {
  text: string;
  /** Liga o Bases; ausente quando ligar não resolve. */
  enable?: () => void;
}

/** Botão igual aos da barra do Bases. O CSS é do Obsidian e vale também com ele desligado. */
function textButton(parent: HTMLElement, icon: string, label: string, run: (el: HTMLElement) => void): HTMLElement {
  const b = parent.createDiv({ cls: "text-icon-button", attr: { tabindex: "0", role: "button" } });
  setIcon(b.createSpan({ cls: "text-button-icon" }), icon);
  b.createSpan({ cls: "text-button-label", text: label });
  b.addEventListener("click", () => run(b));
  b.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    run(b);
  });
  return b;
}

export class OfflineHub extends Component {
  private readonly base: SavedBase;
  private readonly states = new Map<string, ViewState>();
  private block: BoardBlock | null = null;
  private scopeBar: HubScopeBar | null = null;
  viewName = "";

  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly parent: HTMLElement,
    private readonly reason: OfflineReason,
    private readonly host: HubHost,
  ) {
    super();
    this.base = savedBase(parseYaml(host.config()));
  }

  override onload(): void {
    const first = this.base.views.find((v) => v.name === this.host.view()) ?? this.base.views[0];
    if (first) this.show(first);
  }

  select(name: string): void {
    const view = this.base.views.find((v) => v.name === name);
    if (!view || name === this.viewName) return;
    this.show(view);
    this.host.save(name);
    this.host.changed?.();
  }

  refresh(): void {
    this.block?.schedule();
  }

  private show(view: SavedView): void {
    this.viewName = view.name;
    if (this.block) this.removeChild(this.block);
    if (this.scopeBar) this.removeChild(this.scopeBar);
    this.block = this.scopeBar = null;
    this.parent.empty();
    const board = BOARDS.find((b) => b.type === view.type);
    const bar = this.parent.createDiv({ cls: "bases-header" }).createDiv({ cls: "bases-toolbar" });
    const body = this.parent.createDiv({ cls: "bases-view", attr: { "data-view-type": view.type, "data-view-name": view.name } });

    const { inPanel } = this.host;
    const asTabs = !inPanel && this.plugin.settings.hubViews === "tabs";
    this.parent.toggleClass("wi-hub-with-tabs", asTabs || inPanel);
    if (asTabs && bar.parentElement)
      new HubTabs(bar.parentElement, { select: (name) => this.select(name) }).draw(
        this.base.views.map((v) => ({ name: v.name, icon: iconOf(v), fixed: isFixed(v), plain: isHubHome(v.type, v.options[FIXED]) })),
        view.name,
      );
    const picker = textButton(bar.createDiv({ cls: "bases-toolbar-item bases-toolbar-views-menu" }), iconOf(view), view.name, (el) => this.openPicker(el));
    setIcon(picker.createSpan({ cls: "text-button-icon mod-aux" }), "lucide-chevrons-up-down");
    const hidden = () => (view.type === HOME_TYPE ? null : hiddenTypes(view.options[TYPES_KEY], view.type));
    const scope = (): HubScope => ({ project: this.host.project(), hidden: hidden() ?? new Set() });
    if (board) this.scopeBar = this.addChild(new HubScopeBar(this.plugin, (item, which) => (which === "project" && inPanel ? undefined : bar.append(item)), { hidden, show: (types) => this.save(view, TYPES_KEY, savedTypes(types, view.type)) }, true));
    const partial = board && !view.exact;
    // no Início não há botões a substituir
    if (partial || !isHubHome(view.type, view.options[FIXED])) this.notice(bar.createDiv({ cls: "wi-hub-off-bar" }), partial ? "Parte do filtro desta visualização só vale com o Bases ligado." : this.reason.text);
    if (!board) {
      this.notice(body.createDiv({ cls: "wi-hub-off" }), this.reason.text);
      return;
    }

    const el = body.createDiv();
    // fora da tela, como nas bases: o desenho põe aqui o "+ Adicionar" de cima, que na barra é o Novo
    const toolbar = createDiv();
    textButton(bar.createDiv({ cls: "bases-toolbar-item bases-toolbar-new-item-menu" }), "lucide-plus", "Novo", () => clickAdd(toolbar, el));
    const { plugin } = this;
    const { labels } = this.base;
    const order = Array.isArray(view.options.order) ? view.options.order.map(String) : [];
    const state = this.states.get(view.name) ?? newViewState();
    this.states.set(view.name, state);
    const sizes = tableColumnSize(this.base.views.find((v) => v.type === TABLE_VIEW)?.options.columnSize);
    this.block = this.addChild(
      new BoardBlock(el, plugin, (box, owner) => {
        const { index } = plugin.store;
        const now = scope();
        enterScope(state, now);
        const counts = noCounts();
        const passes = (i: Item) => {
          const fresh = state.filtered.fresh.has(i.id);
          if (!fresh && !(inProject(index, i, now.project) && view.test(allFields(i, index, LABELS)))) return false;
          counts[i.type]++;
          return fresh || !now.hidden.has(i.type);
        };
        const found = index.all().filter(passes);
        this.scopeBar?.count(counts);
        drawBoard(box, {
          plugin,
          owner,
          saveMode: (mode) => {
            this.save(view, "mode", mode);
            this.block?.schedule();
          },
          board,
          found,
          rootId: scopeRoot(now),
          sorted: false,
          card: cardFields(plugin, order, (prop) => labels[prop.replace(/^note\./, "")] ?? prop, () => ""),
          columns: {
            ...savedGroups(view),
            setOrder: (property, next) => {
              const { descending } = savedGroups(view);
              this.save(view, "groupBy", { property: `note.${property}`, direction: descending ? "DESC" : "ASC" });
              this.save(view, "groupOrder", next);
              this.block?.schedule();
            },
          },
          option: (key) => view.options[key],
          save: (key, value) => {
            this.save(view, key, value);
            this.block?.schedule();
          },
          redraw: () => this.block?.schedule(),
          sourcePath: "",
          toolbar,
          state,
          nameColumn: nameColumn(body, this.base.titleLabel, sizes, (at, run) => {
            const b = textButton(at, "lucide-plus", "Novo", run);
            b.addClass("wi-bases-new");
            b.addEventListener("mousedown", (e) => e.preventDefault());
          }),
        });
      }),
    );
  }

  /** `value` null = volta ao padrão. */
  private save(view: SavedView, key: string, value: unknown): void {
    const raw = parseYaml(this.host.config()) as { views: Record<string, unknown>[] };
    for (const options of [view.options, ...raw.views.filter((v) => v.name === view.name)]) {
      if (value === null) delete options[key];
      else options[key] = value;
    }
    this.host.save(view.name, stringifyYaml(raw));
  }

  private notice(el: HTMLElement, text: string): void {
    el.createSpan({ text });
    const { enable } = this.reason;
    if (enable) el.createEl("button", { text: "Ligar o Bases" }).addEventListener("click", enable);
  }

  private openPicker(at: HTMLElement): void {
    const menu = newMenu();
    const add = (v: SavedView) =>
      menu.addItem((m) =>
        m
          .setTitle(v.name)
          .setIcon(iconOf(v))
          .setChecked(v.name === this.viewName)
          .onClick(() => this.select(v.name)),
      );
    this.base.views.filter(isFixed).forEach(add);
    const own = this.base.views.filter((v) => !isFixed(v));
    if (own.length) menu.addSeparator();
    own.forEach(add);
    const r = at.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom });
  }
}
