// O botão "Projeto" da barra do hub e a escolha dos tipos, que fica no popover da contagem.
import { Component, setIcon } from "obsidian";
import { NO_PROJECT } from "../blocks/hub-config";
import type WorkItemsPlugin from "../main";
import { ITEM_TYPES, STATUSES, type Item, type ItemType } from "../model/types";
import { typeIcon } from "../views/shared";
import { noCounts, type TypeCounts } from "./scope";

const TYPE_PLURAL: Record<ItemType, string> = { project: "Projetos", activity: "Atividades", meeting: "Reuniões", task: "Tarefas" };

/** O projeto escolhido no hub; excluído ou ainda não lido, vale como nenhum. */
export function hubProject(plugin: WorkItemsPlugin): string | null {
  const id = plugin.hub?.project ?? null;
  return id === NO_PROJECT || (id && plugin.store.get(id)) ? id : null;
}

interface ScopeView {
  /** Tipos escondidos na visualização aberta; null quando ela não oferece a escolha. */
  hidden(): ReadonlySet<ItemType> | null;
  /** Recebe os tipos mostrados; null = todos. */
  show(types: ItemType[] | null): void;
}

export class HubScopeBar extends Component {
  private readonly project: HTMLElement;
  /** A nossa contagem, quando não há a do Bases. */
  private readonly types: HTMLElement | null;
  private counts = noCounts();
  private readonly warning = createDiv({ cls: "wi-hub-blocked", text: "O Filter está escondendo tudo" });
  /** Atualiza os números das linhas abertas. */
  private countRows: (() => void) | null = null;
  private open: { at: HTMLElement; close: () => void } | null = null;

  constructor(
    private readonly plugin: WorkItemsPlugin,
    /** Põe cada botão no lugar dele na barra. */
    place: (item: HTMLElement, which: "project" | "types" | "warning") => void,
    private readonly view: ScopeView,
    /** Traz a própria contagem: sem o Bases não há a dele. */
    ownCount: boolean,
  ) {
    super();
    const button = (which: "project" | "types", icon: string, fill: (pop: HTMLElement, close: () => void) => void) => {
      const item = createDiv({ cls: `bases-toolbar-item wi-hub-scope wi-hub-${which}` });
      if (which === "types") item.addClass("bases-toolbar-result-count");
      const b = item.createDiv({ cls: "text-icon-button", attr: { tabindex: "0", role: "button", "aria-haspopup": "dialog" } });
      setIcon(b.createSpan({ cls: "text-button-icon" }), icon);
      b.createSpan({ cls: "text-button-label" });
      // a contagem do Bases não tem seta
      if (which === "project") setIcon(b.createSpan({ cls: "text-button-icon mod-aux" }), "lucide-chevron-down");
      b.addEventListener("click", () => this.toggle(b, fill));
      b.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        this.toggle(b, fill);
      });
      place(item, which);
      return item;
    };
    this.project = button("project", "folder-kanban", (pop, close) => this.fillProjects(pop, close));
    this.types = ownCount ? button("types", "lucide-text-align-start", (pop) => this.fillTypes(pop.createDiv())) : null;
    this.warning.hide();
    place(this.warning, "warning");
  }

  override onload(): void {
    this.register(this.plugin.subscribe(() => this.draw()));
    void this.plugin.ready.then(() => this.draw());
    this.draw();
  }

  override onunload(): void {
    this.open?.close();
  }

  draw(): void {
    const label = (item: HTMLElement, text: string, active: boolean) => {
      item.querySelector(".text-button-label")?.setText(text);
      item.firstElementChild?.toggleClass("is-active", active);
    };
    const id = hubProject(this.plugin);
    const title = id === NO_PROJECT ? "Sem projeto" : id && this.plugin.store.get(id)?.title;
    label(this.project, title || "Projeto", !!id);
    this.project.title = title || "";
    const hidden = this.view.hidden();
    if (!this.types) return;
    const total = ITEM_TYPES.reduce((n, t) => n + (hidden?.has(t) ? 0 : this.counts[t]), 0);
    label(this.types, total === 1 ? "1 item" : `${total} itens`, !!hidden?.size);
  }

  count(counts: TypeCounts): void {
    this.counts = counts;
    this.draw();
    this.countRows?.();
  }

  /** Há itens no recorte, mas nenhum passa no filtro da base: sem isto a tela vazia não se explica. */
  warn(blocked: boolean): void {
    this.warning.toggle(blocked);
  }

  private toggle(at: HTMLElement, fill: (pop: HTMLElement, close: () => void) => void): void {
    const same = this.open?.at === at;
    this.open?.close();
    if (same) return;
    const doc = at.ownerDocument;
    const pop = doc.body.createDiv({ cls: "wi-filter-pop wi-hub-pop", attr: { role: "dialog" } });
    const outside = (e: Event) => {
      const t = e.target;
      // o próprio botão fecha no clique
      if (t instanceof Node && !pop.contains(t) && !at.contains(t)) close();
    };
    const close = () => {
      doc.removeEventListener("pointerdown", outside, true);
      pop.remove();
      this.open = null;
    };
    this.open = { at, close };
    doc.addEventListener("pointerdown", outside, true);
    pop.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
      at.focus();
    });
    fill(pop, close);
    const a = at.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(a.left, doc.win.innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${a.bottom + 4}px`;
    pop.querySelector("input")?.focus();
  }

  private fillProjects(pop: HTMLElement, close: () => void): void {
    pop.setAttr("aria-label", "Projeto");
    const { plugin } = this;
    const current = hubProject(plugin);
    const search = pop.createEl("input", { type: "text", attr: { placeholder: "Buscar projeto…", "aria-label": "Buscar projeto" } });
    const list = pop.createDiv({ cls: "wi-filter-body" });
    const option = (id: string | null, text: string, over = false) => {
      const b = list.createEl("button", { cls: `wi-hub-option${id === current ? " is-active" : ""}${over ? " wi-muted" : ""}`, text });
      if (id === current) b.setAttr("aria-current", "true");
      b.addEventListener("click", () => {
        close();
        plugin.saveHub({ project: id });
        plugin.emitChange();
      });
    };
    const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const isOver = (p: Item) => STATUSES.indexOf(p.status) >= STATUSES.indexOf("paused");
    const projects = plugin.store.index
      .all()
      .filter((i) => i.type === "project")
      .sort((a, b) => Number(isOver(a)) - Number(isOver(b)) || a.title.localeCompare(b.title, "pt"));
    const draw = () => {
      list.empty();
      const text = plain(search.value.trim());
      if (!text) {
        option(null, "Todos os projetos");
        option(NO_PROJECT, "Sem projeto");
        if (projects.length) list.createDiv({ cls: "wi-hub-pop-line" });
      }
      const found = projects.filter((p) => plain(p.title).includes(text));
      // parados e encerrados por último, apagados
      for (const p of found) option(p.id, p.title, isOver(p));
      if (text && !found.length) list.createDiv({ cls: "wi-muted", text: "Nenhum projeto com esse nome." });
    };
    draw();
    search.addEventListener("input", draw);
    pop.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const options = [...list.querySelectorAll("button")];
      const at = options.findIndex((b) => b === pop.doc.activeElement);
      if (e.key === "Enter" && e.target === search) {
        e.preventDefault();
        if (search.value.trim()) options[0]?.click();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const to = at + (e.key === "ArrowDown" ? 1 : -1);
        (options[to] ?? (to < 0 ? search : options[at]))?.focus();
      }
    });
  }

  /** Uma linha por tipo, com quantos há, mesmo dos escondidos. No Início, que mostra todos, só os números. */
  fillTypes(at: HTMLElement): void {
    const hidden = this.view.hidden();
    const group = at.createDiv({ cls: "bases-toolbar-items wi-hub-kinds", attr: { role: "group", "aria-label": "Itens mostrados nesta visualização" } }).createDiv({ cls: "bases-menu-group" });
    const shown = new Set(ITEM_TYPES.filter((t) => !hidden?.has(t)));
    const boxes: HTMLInputElement[] = [];
    const numbers = ITEM_TYPES.map((t) => {
      const row = group.createEl(hidden ? "label" : "div", { cls: "bases-toolbar-menu-item" });
      if (hidden) {
        const box = row.createEl("input", { type: "checkbox", attr: { "data-type": t } });
        box.checked = shown.has(t);
        box.addEventListener("change", () => {
          if (box.checked) shown.add(t);
          else shown.delete(t);
          lockLast();
          this.view.show(shown.size === ITEM_TYPES.length ? null : ITEM_TYPES.filter((x) => shown.has(x)));
          this.plugin.emitChange();
        });
        boxes.push(box);
      }
      const info = row.createDiv({ cls: "bases-toolbar-menu-item-info" });
      typeIcon(info.createDiv({ cls: "bases-toolbar-menu-item-info-icon" }), t);
      info.createDiv({ cls: "bases-toolbar-menu-item-name", text: TYPE_PLURAL[t] });
      return row.createSpan({ cls: "wi-hub-kind-count" });
    });
    // sem nenhum tipo a tela ficaria vazia
    const lockLast = () => boxes.forEach((b) => (b.disabled = b.checked && shown.size === 1));
    lockLast();
    this.countRows = () => ITEM_TYPES.forEach((t, i) => numbers[i].setText(String(this.counts[t])));
    this.countRows();
  }
}
