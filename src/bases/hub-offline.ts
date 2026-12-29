// O hub com o Bases desligado: mesma aparência e mesmas visualizações. O que é do Bases (tabela e botões da barra) dá lugar a um aviso.
import { Component, Menu, parseYaml, setIcon } from "obsidian";
import type WorkItemsPlugin from "../main";
import type { Item } from "../model/types";
import { newViewState, type ViewState } from "../views/shared";
import { BOARDS, BoardBlock, clickAdd, drawBoard, nameColumn, tableColumnSize } from "./boards";
import { allFields } from "./fields";
import { HubTabs } from "./hub-tabs";
import { savedBase, type SavedBase, type SavedView } from "./offline";
import { LABELS } from "./source";
import { TABLE_VIEW } from "./table";
import { FIXED, hubBase, isHubHome } from "./templates";

/** O mesmo das tabelas de itens no seletor do Bases. */
const TABLE_ICON = "folder-kanban";

const iconOf = (v: SavedView) => BOARDS.find((b) => b.type === v.type)?.icon ?? TABLE_ICON;
const isFixed = (v: SavedView) => v.options[FIXED] === true;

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
  viewName = "";

  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly parent: HTMLElement,
    private readonly reason: OfflineReason,
    private readonly onSelect: (name: string) => void,
  ) {
    super();
    this.base = savedBase(parseYaml(plugin.hub?.config ?? hubBase()));
  }

  override onload(): void {
    const first = this.base.views.find((v) => v.name === this.plugin.hub?.view) ?? this.base.views[0];
    if (first) this.show(first);
  }

  select(name: string): void {
    const view = this.base.views.find((v) => v.name === name);
    if (!view || name === this.viewName) return;
    this.show(view);
    this.onSelect(name);
  }

  private show(view: SavedView): void {
    this.viewName = view.name;
    if (this.block) this.removeChild(this.block);
    this.block = null;
    this.parent.empty();
    const board = BOARDS.find((b) => b.type === view.type);
    const bar = this.parent.createDiv({ cls: "bases-header" }).createDiv({ cls: "bases-toolbar" });
    const body = this.parent.createDiv({ cls: "bases-view", attr: { "data-view-type": view.type, "data-view-name": view.name } });

    const asTabs = this.plugin.settings.hubViews === "tabs";
    this.parent.toggleClass("wi-hub-with-tabs", asTabs);
    if (asTabs && bar.parentElement)
      new HubTabs(bar.parentElement, { select: (name) => this.select(name) }).draw(
        this.base.views.map((v) => ({ name: v.name, icon: iconOf(v), fixed: isFixed(v), plain: isHubHome(v.type, v.options[FIXED]) })),
        view.name,
      );
    const picker = textButton(bar.createDiv({ cls: "bases-toolbar-item bases-toolbar-views-menu" }), iconOf(view), view.name, (el) => this.openPicker(el));
    setIcon(picker.createSpan({ cls: "text-button-icon mod-aux" }), "lucide-chevrons-up-down");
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
    const state = this.states.get(view.name) ?? newViewState();
    this.states.set(view.name, state);
    const sizes = tableColumnSize(this.base.views.find((v) => v.type === TABLE_VIEW)?.options.columnSize);
    this.block = this.addChild(
      new BoardBlock(el, plugin, (box) => {
        const { index } = plugin.store;
        const passes = (i: Item) => view.test(allFields(i, index, LABELS)) || state.filtered.fresh.has(i.id);
        drawBoard(box, {
          plugin,
          board,
          found: index.all().filter(passes),
          rootId: null,
          sorted: false,
          option: (key) => view.options[key],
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

  private notice(el: HTMLElement, text: string): void {
    el.createSpan({ text });
    const { enable } = this.reason;
    if (enable) el.createEl("button", { text: "Ligar o Bases" }).addEventListener("click", enable);
  }

  private openPicker(at: HTMLElement): void {
    const menu = new Menu();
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
