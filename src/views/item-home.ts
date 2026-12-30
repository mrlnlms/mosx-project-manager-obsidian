// Tela inicial do painel lateral: os projetos, o que não está em nenhum, e onde criar os dois.
import { setIcon } from "obsidian";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import { collapseIcon, itemRows, toggleAllButton } from "./item-summary";
import { guard, type MenuContext } from "./shared";

/** Vale enquanto o painel existir. */
export interface HomeState {
  open: Map<string, boolean>;
  /** Grupos com os pausados, feitos e cancelados à vista. */
  closedShown: Set<string>;
  draft: { type: "project" | "task"; title: string } | null;
}

export function renderHome(el: HTMLElement, ctx: MenuContext, today: string, state: HomeState, redraw: () => void): void {
  const { store } = ctx.plugin;
  const { index } = store;
  const roots = index.roots();
  group("project", "Projetos", "Novo projeto", "Nenhum projeto em aberto.", roots.filter((i) => i.type === "project"));
  group("task", "Sem projeto", "Tarefa", "Nada fora dos projetos.", roots.filter((i) => i.type !== "project"));

  function group(type: "project" | "task", name: string, add: string, empty: string, items: Item[]): void {
    const box = el.createDiv({ cls: "wi-summary wi-home-group", attr: { "data-group": type } });
    const open = items.filter((i) => index.isOpen(i.status));
    const closed = items.filter((i) => !index.isOpen(i.status));
    const head = box.createDiv({ cls: "wi-home-head" });
    head.createSpan({ cls: "wi-home-name", text: name });
    head.createSpan({ cls: "wi-dash-count", text: String(open.length) });
    const isOpen = (i: Item) => state.open.get(i.id) ?? false;
    const shown = state.closedShown.has(type);
    const parents = (shown ? items : open).flatMap((i) => index.subtree(i.id, { includeSelf: true })).filter((i) => index.children(i.id).length);
    if (parents.length) {
      toggleAllButton(head, () => parents.some(isOpen), (all) => {
        for (const i of parents) state.open.set(i.id, all);
        redraw();
      }).setAttr("data-wi-key", `all:${type}`);
    }
    const button = head.createEl("button", { cls: "wi-add-child-btn" });
    setIcon(button.createSpan({ cls: "wi-btn-icon" }), "plus");
    button.createSpan({ text: add });
    // o clique não tira o foco do campo aberto: ele seria gravado e fechado antes do clique chegar
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => {
      if (state.draft?.type !== type) {
        if (state.draft?.title.trim()) create(state.draft);
        state.draft = { type, title: "" };
        redraw();
      }
      el.querySelector<HTMLElement>(".wi-home-draft")?.focus();
    });
    if (state.draft?.type === type) draftField(box, state.draft);

    const rows = (list: Item[]) => itemRows(box, list, ctx, today, { open: state.open, isOpen });
    if (open.length) rows(open);
    else box.createDiv({ cls: "wi-dash-empty wi-home-empty", text: empty });
    if (!closed.length) return;

    const more = box.createDiv({ cls: "tree-item-self mod-collapsible is-clickable wi-home-closed", attr: { role: "button", tabindex: "0", "data-wi-key": `closed:${type}` } });
    collapseIcon(more).toggleClass("is-collapsed", !shown);
    more.setAttr("aria-expanded", String(shown));
    more.createDiv({ cls: "tree-item-inner", text: "Pausados, feitos e cancelados" });
    more.createSpan({ cls: "tree-item-flair", text: String(closed.length) });
    const toggle = () => {
      if (!state.closedShown.delete(type)) state.closedShown.add(type);
      redraw();
    };
    more.addEventListener("click", toggle);
    more.addEventListener("keydown", (e) => {
      if (e.key === "Enter") toggle();
    });
    if (shown) rows(closed);
  }

  function create(draft: NonNullable<HomeState["draft"]>): Item | undefined {
    const title = draft.title.trim();
    return title ? guard(() => store.create({ type: draft.type, title })) : undefined;
  }

  /** Enter cria: o projeto abre, para pôr o resto; a tarefa deixa o campo para outra. Sair grava o que tem nome; Esc descarta. */
  function draftField(parent: HTMLElement, draft: NonNullable<HomeState["draft"]>): void {
    const label = draft.type === "project" ? "Nome do projeto" : "Nome da tarefa";
    const input = parent.createEl("input", { type: "text", cls: "wi-new-input wi-home-draft", value: draft.title, attr: { placeholder: label, "aria-label": label, "data-wi-key": "draft" } });
    const close = () => {
      state.draft = null;
      input.remove();
    };
    input.addEventListener("input", () => (draft.title = input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      } else if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        const item = create(draft);
        if (!item) return;
        draft.title = input.value = "";
        if (item.type !== "project") return;
        close();
        if (!ctx.hub) return void editItem(ctx.plugin, item);
        // a árvore aqui, e a página no hub, para pôr o resto
        ctx.hub.open(item);
        void ctx.plugin.openInHub(item.id);
      }
    });
    input.addEventListener("blur", () => {
      // depois do ciclo: saber se o campo não saiu por um redesenho
      window.setTimeout(() => {
        if (!input.isConnected || state.draft !== draft || input.ownerDocument.activeElement === input) return;
        if (draft.title.trim() && !create(draft)) return; // recusado: continua aberto com o texto
        close();
      }, 0);
    });
  }
}
