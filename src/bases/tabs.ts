// Abas da base: as próprias visualizações dela, à vista em vez de dentro do seletor. Não guardam configuração própria.
import { setIcon } from "obsidian";
import type WorkItemsPlugin from "../main";
import { viewIcon, type NativeController } from "./internals";

export class BaseTabs {
  private readonly el = createDiv({ cls: "wi-bases-tabs", attr: { role: "tablist" } });
  private drawn = "";
  private readonly changed: () => void;

  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly controller: NativeController,
    private readonly isOwn: (type: string) => boolean,
  ) {
    controller.viewHeaderEl.before(this.el);
    this.changed = () => this.draw();
    controller.events.on("view-changed", this.changed);
    // depois que o Bases terminar de montar a visualização que nos criou
    window.setTimeout(() => {
      this.restore();
      this.draw();
    }, 0);
  }

  draw(): void {
    const c = this.controller;
    const views = c.query?.views ?? [];
    const show = views.length > 1 && views.some((v) => this.isOwn(v.type));
    const key = JSON.stringify([show, c.viewName, views.map((v) => [v.name, v.type])]);
    if (key === this.drawn) return;
    this.drawn = key;
    const focused = this.el.contains(this.el.ownerDocument.activeElement);
    this.el.empty();
    this.el.toggle(show);
    c.viewHeaderEl.toggleClass("wi-has-tabs", show);
    if (!show) return;
    views.forEach((v, i) => {
      const active = v.name === c.viewName;
      const b = this.el.createEl("button", {
        cls: `wi-tab${active ? " is-active" : ""}`,
        attr: { role: "tab", "aria-selected": String(active) },
      });
      setIcon(b.createSpan({ cls: "wi-tab-icon" }), viewIcon(this.plugin.app, v.type));
      b.createSpan({ text: v.name });
      b.addEventListener("click", () => {
        c.selectView(v.name);
        if (this.embedded()) this.plugin.setTab(this.memoryKey(), i);
      });
      // o mesmo menu do seletor nativo: nome, tipo, opções, duplicar, excluir
      b.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        c.selectView(v.name);
        c.viewHeaderEl.querySelector(".bases-toolbar-views-menu .text-icon-button")?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      });
      if (active) {
        if (focused) b.focus();
        b.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
    const add = this.el.createEl("button", { cls: "clickable-icon wi-tab-add", attr: { "aria-label": "Nova visualização" } });
    setIcon(add, "plus");
    add.addEventListener("click", (e) => {
      e.stopPropagation(); // o clique que abre também fecharia o menu
      c.promptForAddView();
    });
  }

  remove(): void {
    this.controller.events.off("view-changed", this.changed);
    this.controller.viewHeaderEl.removeClass("wi-has-tabs");
    this.el.remove();
  }

  /** Numa aba própria o Obsidian já lembra a visualização; dentro de uma nota ele volta sempre à primeira. */
  private restore(): void {
    const c = this.controller;
    const name = this.embedded() ? c.query?.views[this.plugin.getTab(this.memoryKey())]?.name : undefined;
    if (name && c.viewName === c.query?.views[0]?.name) c.selectView(name);
  }

  private embedded(): boolean {
    return !!this.controller.viewHeaderEl.closest(".block-language-base, .bases-embed");
  }

  private memoryKey(): string {
    return `base:${this.controller.getCurrentFile()?.path ?? ""}#${this.controller.getQueryViewNames().join("|")}`;
  }
}
