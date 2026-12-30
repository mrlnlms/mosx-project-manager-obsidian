// As visualizações do hub como abas, no lugar do seletor: as fixas, uma linha e as criadas pelo usuário.
import { setIcon } from "obsidian";

export interface HubTab {
  name: string;
  icon: string;
  fixed: boolean;
  /** Sem nada para configurar. */
  plain: boolean;
}

export interface HubTabsActions {
  select(name: string): void;
  /** Ausentes sem o Bases, que é quem configura e cria. */
  edit?: {
    configure(at: HTMLElement): void;
    add(at: HTMLElement): void;
    /** Põe uma aba criada pelo usuário antes de outra, ou no fim. */
    move(name: string, before: string | null): void;
  };
  /** O × no fim da linha; ausente onde as visualizações não se escondem. */
  close?(): void;
}

export class HubTabs {
  readonly el = createDiv({ cls: "wi-hub-tabs", attr: { role: "tablist" } });
  private drawn: { tabs: HubTab[]; active: string } | null = null;
  /** Onde o formulário da visualização aberta se prende. */
  active: HTMLElement | null = null;

  constructor(
    before: HTMLElement,
    private readonly actions: HubTabsActions,
  ) {
    before.before(this.el);
  }

  draw(tabs: HubTab[], active: string): void {
    const { el, actions } = this;
    // salvar a largura de uma coluna, por exemplo, não muda as abas
    const shape = (d: { tabs: HubTab[]; active: string }) => JSON.stringify([!!actions.edit, d.tabs.map((t) => [t.icon, t.fixed]), d.tabs.findIndex((t) => t.name === d.active)]);
    const now = { tabs: [...tabs.filter((t) => t.fixed), ...tabs.filter((t) => !t.fixed)], active };
    const same = this.drawn && shape(this.drawn) === shape(now);
    this.drawn = now;
    if (same) {
      // só nomes: o clique que tirou o foco do campo do nome ainda precisa achar a aba no lugar
      el.querySelectorAll<HTMLElement>(".wi-hub-tab").forEach((box, i) => {
        box.dataset.name = now.tabs[i].name;
        box.querySelector(".wi-hub-tab-name > span:last-child")?.setText(now.tabs[i].name);
      });
      return;
    }
    const { scrollLeft } = el;
    const focused = el.contains(el.doc.activeElement);
    el.empty();
    this.active = null;
    const own = tabs.filter((t) => !t.fixed);
    for (const t of tabs.filter((x) => x.fixed)) this.tab(t, active);
    if (own.length) el.createDiv({ cls: "wi-hub-tabs-line" });
    for (const t of own) this.drag(this.tab(t, active));
    if (actions.edit) {
      const add = el.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Nova visualização" } });
      setIcon(add, "plus");
      add.addEventListener("click", () => actions.edit?.add(add));
    }
    if (actions.close) {
      const x = el.createEl("button", { cls: "clickable-icon wi-hub-tabs-close", attr: { "aria-label": "Esconder visualizações" } });
      setIcon(x, "x");
      x.addEventListener("click", () => actions.close?.());
    }
    el.scrollLeft = scrollLeft;
    const current = this.active as HTMLElement | null;
    if (focused) current?.querySelector("button")?.focus({ preventScroll: true });
    // só na horizontal: no painel, as abas ficam no meio de uma página que rola
    if (current) el.scrollLeft = Math.max(Math.min(el.scrollLeft, current.offsetLeft - el.offsetLeft), current.offsetLeft - el.offsetLeft + current.offsetWidth - el.clientWidth);
  }

  private tab(t: HubTab, active: string): HTMLElement {
    const { actions } = this;
    const on = t.name === active;
    const box = this.el.createDiv({ cls: `wi-hub-tab${on ? " is-active" : ""}`, attr: { "data-name": t.name } });
    const b = box.createEl("button", { cls: "wi-hub-tab-name", attr: { role: "tab", "aria-selected": String(on) } });
    setIcon(b.createSpan(), t.icon);
    b.createSpan({ text: t.name });
    const select = () => actions.select(box.dataset.name ?? "");
    b.addEventListener("click", select);
    if (on) this.active = box;
    if (!actions.edit || t.plain) return box;
    const configure = () => {
      select();
      // selecionar redesenha as abas
      if (this.active) actions.edit?.configure(this.active);
    };
    box.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      configure();
    });
    if (on) {
      const more = box.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Configurar visualização" } });
      setIcon(more, "chevron-down");
      more.addEventListener("click", configure);
    }
    return box;
  }

  private drag(box: HTMLElement): void {
    const { el, actions } = this;
    if (!actions.edit) return;
    box.draggable = true;
    box.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", box.dataset.name ?? "");
      box.addClass("is-dragging");
    });
    box.addEventListener("dragend", () => box.removeClass("is-dragging"));
    const after = (e: DragEvent) => {
      const r = box.getBoundingClientRect();
      return e.clientX > r.left + r.width / 2;
    };
    const mark = (side: "before" | "after" | null) => {
      box.toggleClass("wi-drop-before", side === "before");
      box.toggleClass("wi-drop-after", side === "after");
    };
    const dragged = () => el.querySelector<HTMLElement>(".is-dragging");
    box.addEventListener("dragover", (e) => {
      if (!dragged()) return;
      e.preventDefault();
      mark(after(e) ? "after" : "before");
    });
    box.addEventListener("dragleave", () => mark(null));
    box.addEventListener("drop", (e) => {
      const from = dragged();
      if (!from) return;
      e.preventDefault();
      mark(null);
      const next = after(e) ? box.nextElementSibling : box;
      if (from !== box && from !== next) actions.edit?.move(from.dataset.name ?? "", (next as HTMLElement | null)?.dataset.name ?? null);
    });
  }
}
