// Peças comuns às views (SPEC §6.1 "Comportamento comum").
import { Menu, Notice, setIcon } from "obsidian";
import type { BlockConfig } from "../blocks/config";
import type { Row } from "../model/query";
import type { ItemIndex } from "../model/tree";
import type { Item, ItemType, Status } from "../model/types";
import type WorkItemsPlugin from "../main";
import { pickNote, unlinkNote } from "../notes/link";
import { createNote, noteFile } from "../notes/promote";
import { addChild, confirmDelete, moveItem, openNote, pickDependency, setArchived } from "../ui/actions";

export interface ViewContext {
  plugin: WorkItemsPlugin;
  config: BlockConfig;
  rows: Row[];
  /** Pai dos itens novos: raiz do escopo (this/<id>) ou null (all). */
  rootId: string | null;
  sourcePath: string;
  today: string;
  /** Estado da view que sobrevive a re-renders do mesmo bloco (só em memória). */
  state: ViewState;
}

export interface ViewState {
  collapsed: Set<string>;
  /** Mês exibido no calendário, "YYYY-MM". */
  month: string | null;
  /** Linha aberta por "+ Adicionar", ainda não gravada. */
  draft: { type: ItemType; title: string } | null;
}

export const STATUS_LABEL: Record<Status, string> = {
  todo: "A fazer",
  doing: "Fazendo",
  blocked: "Bloqueado",
  paused: "Pausado",
  done: "Feito",
  cancelled: "Cancelado",
};

export const TYPE_LABEL: Record<ItemType, string> = {
  project: "Projeto",
  activity: "Atividade",
  meeting: "Reunião",
  task: "Tarefa",
};

const TYPE_ICON: Record<ItemType, string> = {
  project: "folder-kanban",
  activity: "layers",
  meeting: "calendar-clock",
  task: "square-check",
};

/** Executa uma mutação; erro de validação vira Notice. */
export function guard<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch (e) {
    new Notice(e instanceof Error ? e.message : String(e));
    return undefined;
  }
}

export function typeIcon(parent: HTMLElement, type: ItemType): HTMLElement {
  const span = parent.createSpan({ cls: `wi-type-icon wi-type-${type}`, attr: { "aria-label": TYPE_LABEL[type] } });
  setIcon(span, TYPE_ICON[type]);
  return span;
}

/** Os n últimos níveis do caminho, sem o próprio item. */
export function shortPath(index: ItemIndex, item: Item, n = 2): string {
  return index
    .pathOf(item.id)
    .ancestors.slice(-n)
    .map((a) => a.title)
    .join(" / ");
}

export function orphanMark(parent: HTMLElement, index: ItemIndex, item: Item): void {
  if (item.problems?.length) {
    const text = `Propriedades da nota: ${item.problems.join("; ")}`;
    parent.createSpan({ cls: "wi-orphan", text: "⚠", attr: { "aria-label": text } });
  }
  if (!index.pathOf(item.id).orphan) return;
  const w = parent.createSpan({ cls: "wi-orphan", text: "⚠", attr: { "aria-label": "Pai ausente: mostrado como raiz" } });
  w.title = "Pai ausente: mostrado como raiz";
}

/** Ícone de nota: abre a nota se houver; senão, cria (em projeto, escolhe entre criar e vincular). */
export function noteButton(parent: HTMLElement, item: Item, ctx: ViewContext): void {
  const has = !!item.note && !!noteFile(ctx.plugin, item);
  const missing = !!item.note && !has;
  const label = has ? "Abrir nota" : missing ? "Nota não encontrada" : item.type === "project" ? "Vincular ou criar nota" : "Criar nota";
  const b = parent.createEl("button", {
    cls: `wi-icon-btn wi-note-btn clickable-icon ${has ? "wi-note-open" : "wi-note-create"}`,
    attr: { "aria-label": label },
  });
  setIcon(b, has ? "file-text" : missing ? "file-x" : "file-plus");
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (item.note) void openNote(ctx.plugin, item);
    else if (item.type === "project") pickNote(ctx.plugin, item);
    else void createNote(ctx.plugin, item);
  });
}

/** Título clicável: abre a nota se houver. */
export function titleText(parent: HTMLElement, item: Item, ctx: ViewContext, cls = "wi-title"): HTMLElement {
  const el = parent.createSpan({ cls, text: item.title });
  if (item.note) {
    el.addClass("wi-has-note");
    el.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openNote(ctx.plugin, item);
    });
  }
  return el;
}

/** Tipo de filho: new_type do bloco se for válido sob o pai, senão tarefa. */
export function childType(index: ItemIndex, parentId: string | null, preferred: ItemType): ItemType {
  return index.canAttach(preferred, parentId).ok ? preferred : "task";
}

export function fillItemMenu(menu: Menu, item: Item, ctx: ViewContext): void {
  const { plugin } = ctx;
  if (item.note) menu.addItem((m) => m.setTitle("Abrir nota").setIcon("file-text").onClick(() => void openNote(plugin, item)));
  else menu.addItem((m) => m.setTitle("Criar nota").setIcon("file-plus").onClick(() => void createNote(plugin, item)));
  if (item.type === "project")
    menu.addItem((m) =>
      item.note
        ? m.setTitle("Desvincular nota").setIcon("unlink").onClick(() => void unlinkNote(plugin, item))
        : m.setTitle("Vincular nota existente…").setIcon("link").onClick(() => pickNote(plugin, item)),
    );
  menu.addItem((m) =>
    m
      .setTitle("Adicionar filho")
      .setIcon("plus")
      .onClick(() => addChild(plugin, item, childType(plugin.store.index, item.id, ctx.config.new_type))),
  );
  menu.addItem((m) => m.setTitle("Mover para…").setIcon("folder-input").onClick(() => moveItem(plugin, item)));
  menu.addItem((m) => m.setTitle("Adicionar dependência…").setIcon("git-merge").onClick(() => pickDependency(plugin, item)));
  menu.addSeparator();
  if (item.type === "project" && item.archived)
    menu.addItem((m) => m.setTitle("Desarquivar").setIcon("archive-restore").onClick(() => setArchived(plugin, item, false)));
  menu.addItem((m) => m.setTitle(item.type === "project" ? "Excluir projeto e itens…" : "Excluir").setIcon("trash-2").setWarning(true).onClick(() => confirmDelete(plugin, item)));
}

/** Botão "⋯" que abre o menu do item; o menu de contexto do elemento abre o mesmo menu. */
export function menuButton(parent: HTMLElement, item: Item, ctx: ViewContext, extra?: (menu: Menu) => void): HTMLElement {
  const b = parent.createEl("button", { cls: "wi-icon-btn wi-menu-btn clickable-icon", attr: { "aria-label": "Ações" } });
  setIcon(b, "more-horizontal");
  const open = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const menu = new Menu();
    extra?.(menu);
    fillItemMenu(menu, item, ctx);
    menu.showAtMouseEvent(e);
  };
  b.addEventListener("click", open);
  return b;
}

export function attachContextMenu(el: HTMLElement, item: Item, ctx: ViewContext, extra?: (menu: Menu) => void): void {
  el.addEventListener("contextmenu", (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea")) return;
    e.preventDefault();
    const menu = new Menu();
    extra?.(menu);
    fillItemMenu(menu, item, ctx);
    menu.showAtMouseEvent(e);
  });
}

/** O item criado aqui apareceria aqui? Sem isto ele nasceria fora do filtro, e pareceria ter sumido. */
export function canCreateHere(ctx: ViewContext): boolean {
  return visibleType(ctx, childType(ctx.plugin.store.index, ctx.rootId, ctx.config.new_type));
}

function visibleType({ config, rootId }: ViewContext, type: ItemType): boolean {
  if (config.types && !config.types.includes(type)) return false;
  if (config.unassigned && type === "project") return false;
  return rootId !== null || (config.archived !== true && (type === "project" || !config.category.length));
}

/** Tipos que dá para adicionar aqui: válidos sob a raiz do bloco e visíveis com os filtros atuais. */
export function creatableTypes(ctx: ViewContext): ItemType[] {
  const { index } = ctx.plugin.store;
  return (["task", "meeting", "activity", "project"] as const).filter((t) => index.canAttach(t, ctx.rootId).ok && visibleType(ctx, t));
}

/** Cria um item no contexto do bloco, com status e categoria que passam nos filtros. */
export function createHere(ctx: ViewContext, type: ItemType, title: string, status?: Status): Item | undefined {
  const { config } = ctx;
  return guard(() =>
    ctx.plugin.store.create({
      type,
      title,
      parent_id: ctx.rootId,
      // com filtro de status sem "A fazer", o item nasce no primeiro status do filtro
      status: status ?? (config.status && !config.status.includes("todo") ? config.status[0] : undefined),
      category: config.category[0],
    }),
  );
}

/**
 * Campo "+ Novo item": Enter cria. `key` identifica o campo para devolver o foco
 * depois do re-render (ver ItemsBlock).
 */
export function newItemInput(
  parent: HTMLElement,
  ctx: ViewContext,
  opts: { key: string; status?: Status; placeholder?: string },
): HTMLInputElement {
  const input = parent.createEl("input", {
    type: "text",
    cls: "wi-new-input",
    attr: { placeholder: opts.placeholder ?? "+ Novo item", "data-wi-key": opts.key },
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      input.value = "";
      input.blur();
      return;
    }
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    if (createHere(ctx, childType(ctx.plugin.store.index, ctx.rootId, ctx.config.new_type), title, opts.status)) input.value = "";
  });
  return input;
}

/** "2026-12-18" → "18/12/2026"; com hora, "18/12/2026 10:00". */
export function fmtDate(s: string | null): string {
  if (!s) return "";
  const [y, m, d] = s.slice(0, 10).split("-");
  const t = s.length > 10 ? ` ${s.slice(11, 16)}` : "";
  return `${d}/${m}/${y}${t}`;
}

/** Intervalo de datas legível: "01/12/2026 → 18/12/2026", "→ 18/12/2026" (prazo), "01/12/2026 →". */
export function fmtRange(item: Item): string {
  if (item.type === "meeting" && item.start && item.end && item.start.slice(0, 10) === item.end.slice(0, 10))
    return `${fmtDate(item.start)}–${item.end.slice(11, 16)}`;
  if (item.start && item.end) return `${fmtDate(item.start)} → ${fmtDate(item.end)}`;
  if (item.end) return `→ ${fmtDate(item.end)}`;
  if (item.start) return `${fmtDate(item.start)} →`;
  return "";
}

export function statusBadge(parent: HTMLElement, status: Status): HTMLElement {
  return parent.createSpan({ cls: `wi-badge wi-badge-${status}`, text: STATUS_LABEL[status] });
}

export function emptyState(parent: HTMLElement, text = "Nenhum item."): void {
  parent.createDiv({ cls: "wi-empty", text });
}
