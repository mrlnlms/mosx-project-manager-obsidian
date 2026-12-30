// Sumário do painel lateral: a árvore do que está dentro do item, com as classes da árvore nativa (outline, tags, busca).
import { setIcon } from "obsidian";
import { progress, relativeDay } from "../model/dashboard";
import { isOverdue } from "../model/query";
import type { Item } from "../model/types";
import { TYPE_LABEL, opensInPanel, orphanMark, typeIcon, type MenuContext, statusKey, statusLabel } from "./shared";

/** Até este tamanho a árvore abre inteira; acima, só os dois primeiros níveis. */
const OPEN_ALL = 30;
/** Daqui para baixo o recuo encolhe: o painel é estreito. */
const DEEP = 6;

/** Se uma parte do painel está recolhida; vale para todos os itens. */
export interface Fold {
  closed: boolean;
  /** Recolhida ou aberta à mão. */
  changed?(): void;
}

/** O que foi aberto ou fechado à mão; vale enquanto o painel existir. */
export interface SummaryState extends Fold {
  open: Map<string, boolean>;
}

/** Parte do painel que se recolhe pelo título. */
export function foldable(parent: HTMLElement, title: string, state: Fold): { head: HTMLElement; body: HTMLElement; toggle: () => void } {
  const box = parent.createDiv({ cls: "wi-summary" });
  const head = box.createDiv({ cls: "tree-item-self mod-collapsible is-clickable wi-summary-head", attr: { role: "button", tabindex: "0", "data-wi-key": `fold:${title}` } });
  const icon = collapseIcon(head);
  head.createDiv({ cls: "tree-item-inner", text: title });
  const body = box.createDiv({ cls: "wi-summary-list" });
  const show = () => {
    icon.toggleClass("is-collapsed", state.closed);
    head.setAttr("aria-expanded", String(!state.closed));
    body.toggleClass("wi-hidden", state.closed);
  };
  const toggle = () => {
    state.closed = !state.closed;
    show();
    state.changed?.();
  };
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target === head) toggle();
  });
  show();
  return { head, body, toggle };
}

/** `asRoot`: no alto fica o próprio item, sempre aberto e à vista mesmo sem nada dentro, no lugar do título que recolhe. */
export function renderSummary(parent: HTMLElement, item: Item, ctx: MenuContext, today: string, state: SummaryState, asRoot = false): void {
  const { index } = ctx.plugin.store;
  const inside = index.subtree(item.id);
  if (!inside.length && !asRoot) return;
  const parents = inside.filter((i) => index.children(i.id).length);
  const isOpen = (i: Item, level: number) => state.open.get(i.id) ?? (inside.length <= OPEN_ALL || level < 2);

  const fold = asRoot ? null : foldable(parent, "Itens", state);
  const root = fold ? parent : parent.createDiv({ cls: "wi-summary" });
  const head = fold?.head ?? rootRow(root, item, ctx);
  const list = fold?.body ?? root.createDiv({ cls: "wi-summary-list" }); // sem recuo: tudo ali é do projeto
  const all = progress(index, item, today);
  if (all.total) head.createSpan({ cls: "tree-item-flair", text: `${all.done} de ${all.total} feitos` });

  const fill = () => {
    list.empty();
    itemRows(list, index.children(item.id), ctx, today, { open: state.open, isOpen });
  };
  if (parents.length) {
    const anyOpen = () => parents.some((p) => isOpen(p, index.pathOf(p.id).ancestors.length - index.pathOf(item.id).ancestors.length));
    toggleAllButton(head, anyOpen, (open) => {
      for (const p of parents) state.open.set(p.id, open);
      if (state.closed) fold?.toggle();
      fill();
    });
  }
  fill();
}

/** A linha do próprio item: clicar abre a página dele. */
function rootRow(parent: HTMLElement, item: Item, ctx: MenuContext): HTMLElement {
  const row = parent.createDiv({ cls: "tree-item-self is-clickable wi-summary-root" });
  row.createDiv({ cls: "tree-item-inner", text: item.title });
  opensInPanel(row, item, ctx);
  return row;
}

/** Botão que recolhe tudo, se algo está aberto, ou expande tudo. */
export function toggleAllButton(head: HTMLElement, anyOpen: () => boolean, setAll: (open: boolean) => void): HTMLElement {
  const b = head.createEl("button", { cls: "wi-icon-btn clickable-icon wi-summary-all" });
  const sync = () => {
    const open = anyOpen();
    setIcon(b, open ? "chevrons-down-up" : "chevrons-up-down");
    b.setAttr("aria-label", open ? "Recolher tudo" : "Expandir tudo");
    return open;
  };
  sync();
  // a seta de uma linha pode ter mudado o que o botão faz
  b.addEventListener("pointerenter", sync);
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    setAll(!sync());
    sync();
  });
  return b;
}

interface RowState {
  /** O que foi aberto ou fechado à mão. */
  open: Map<string, boolean>;
  isOpen: (item: Item, level: number) => boolean;
}

/** Linhas da árvore: clique abre o item, a seta mostra o que está dentro. */
export function itemRows(el: HTMLElement, items: Item[], ctx: MenuContext, today: string, state: RowState, level = 1): void {
  const { index } = ctx.plugin.store;
  for (const child of items) {
    const node = el.createDiv({ cls: "tree-item" });
    const row = node.createDiv({ cls: `tree-item-self is-clickable wi-summary-row wi-status-${statusKey(ctx.plugin, child.status)}` });
    const kids = index.children(child.id).length > 0;
    if (kids) {
      row.addClass("mod-collapsible");
      const arrow = collapseIcon(row);
      let box: HTMLElement | null = null;
      // os filhos só entram na tela quando abertos
      const set = (open: boolean) => {
        arrow.toggleClass("is-collapsed", !open);
        row.setAttr("aria-expanded", String(open));
        box?.remove();
        box = open ? node.createDiv({ cls: `tree-item-children${level >= DEEP ? " wi-deep" : ""}` }) : null;
        if (box) itemRows(box, index.children(child.id), ctx, today, state, level + 1);
      };
      const flip = (open: boolean) => {
        state.open.set(child.id, open);
        set(open);
      };
      arrow.addEventListener("click", (e) => {
        e.stopPropagation();
        flip(!box);
      });
      row.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" && !box) flip(true);
        else if (e.key === "ArrowLeft" && box) flip(false);
        else return;
        e.preventDefault();
      });
      set(state.isOpen(child, level));
    }
    const name = row.createDiv({ cls: "tree-item-inner" });
    typeIcon(name, child.type).setAttr("aria-label", `${TYPE_LABEL[child.type]} · ${statusLabel(child.status)}`);
    name.createSpan({ cls: "wi-summary-title", text: child.title });
    orphanMark(name, index, child);

    const flair = row.createDiv({ cls: "tree-item-flair-outer" });
    const done = progress(index, child, today);
    if (done.total) flair.createSpan({ cls: "tree-item-flair", text: `${done.done}/${done.total}`, attr: { "aria-label": `${done.done} de ${done.total} feitos` } });
    const date = child.end ?? child.start;
    if (date && !index.isDone(child.status) && child.status !== "cancelled")
      flair.createSpan({ cls: `tree-item-flair${isOverdue(index, child, today) ? " wi-late" : ""}`, text: relativeDay(date, today) });
    opensInPanel(row, child, ctx);
  }
}

export function collapseIcon(row: HTMLElement): HTMLElement {
  const icon = row.createDiv({ cls: "tree-item-icon collapse-icon" });
  setIcon(icon, "right-triangle");
  return icon;
}
