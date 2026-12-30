// "+ Adicionar": item aberto na própria view, ainda não gravado. Mesmo comportamento em todas as views.
import type { ItemType } from "../model/types";
import { TYPE_LABEL, createHere, type Draft, type ViewContext } from "./shared";

export function newDraft(ctx: ViewContext, types: ItemType[], where: Pick<Draft, "status" | "column" | "lane" | "parent" | "place" | "day" | "time"> = {}): Draft {
  const { new_type } = ctx.config;
  return { type: types.includes(new_type) ? new_type : types[0], title: "", ...where };
}

/** Grava o rascunho, se tiver nome. Devolve false se não gravou. */
export function saveDraft(ctx: ViewContext, draft: Draft): boolean {
  const item = draft.title.trim() ? createHere(ctx, draft) : undefined;
  if (!item) return false;
  ctx.state.filtered.fresh.add(item.id);
  draft.title = "";
  return true;
}

export function draftTitle(parent: HTMLElement, draft: Draft): HTMLInputElement {
  return parent.createEl("input", {
    type: "text",
    cls: "wi-new-input wi-draft-title",
    value: draft.title,
    attr: { placeholder: "Nome", "data-wi-key": "draft" },
  });
}

export function draftType(parent: HTMLElement, draft: Draft, types: ItemType[]): HTMLSelectElement {
  const sel = parent.createEl("select", { cls: "wi-cell-input dropdown wi-type-select", attr: { "aria-label": "Tipo" } });
  for (const t of types) sel.createEl("option", { value: t, text: TYPE_LABEL[t] });
  sel.value = draft.type;
  return sel;
}

/**
 * Enter grava e deixa a linha aberta para outra; sair dela grava o que tem nome; Esc descarta.
 * Fechar só tira `root` da tela: redesenhar aqui engoliria o clique que tirou o foco.
 */
export function bindDraft(root: HTMLElement, field: HTMLInputElement, type: HTMLSelectElement, ctx: ViewContext, onClose?: () => void): void {
  const { state } = ctx;
  const draft = state.draft;
  if (!draft) return;
  const close = () => {
    state.draft = null;
    root.remove();
    onClose?.();
  };
  type.addEventListener("change", () => {
    draft.type = type.value as ItemType;
    field.focus();
  });
  field.addEventListener("input", () => (draft.title = field.value));
  field.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      if (saveDraft(ctx, draft)) field.value = "";
    }
  });
  root.addEventListener("focusout", () => {
    // depois do ciclo: saber para onde o foco foi e se a linha não saiu por um redesenho
    window.setTimeout(() => {
      if (!root.isConnected || state.draft !== draft || root.contains(root.ownerDocument.activeElement)) return;
      if (draft.title.trim() && !saveDraft(ctx, draft)) return; // recusado: continua aberta com o texto
      close();
    }, 0);
  });
}

export function addButton(parent: HTMLElement, onClick: () => void): HTMLButtonElement {
  const add = parent.createEl("button", { cls: "wi-add-btn", text: "+ Adicionar" });
  // o clique não tira o foco da linha aberta: ela seria gravada e fechada antes do clique chegar
  add.addEventListener("mousedown", (e) => e.preventDefault());
  add.addEventListener("click", onClick);
  return add;
}

/**
 * Botão de cima, na barra do bloco (filtros ou abas). A view se redesenha sem refazer a barra,
 * então o botão anterior sai aqui. Devolve false se o bloco não tem barra.
 */
export function toolbarButton(ctx: ViewContext, onClick: (() => void) | null): boolean {
  if (!ctx.toolbar) return false;
  ctx.toolbar.querySelector(".wi-add-top")?.remove();
  if (onClick) addButton(ctx.toolbar, onClick).addClass("wi-add-top");
  return true;
}

export function focusDraft(el: HTMLElement): void {
  const input = el.querySelector<HTMLElement>(".wi-draft-title");
  input?.focus();
  input?.closest(".wi-draft")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
