// Peças comuns às views.
import { type Menu, Notice, setIcon, type Component } from "obsidian";
import type { BoardGroup } from "../bases/columns";
import type { BlockConfig, CalendarMode, Column } from "../blocks/config";
import type { TableLayout } from "../blocks/table-layout";
import type { Row } from "../model/query";
import type { ItemIndex } from "../model/tree";
import { PROJECT_COLORS, type Item, type ItemType, type BuiltInStatus, type Slot, type Status, isBuiltIn } from "../model/types";
import type WorkItemsPlugin from "../main";
import { newRowHeights, type RowHeights } from "./lazy";
import { pickNote, unlinkNote } from "../notes/link";
import { createNote, noteFile } from "../notes/promote";
import { addChild, confirmDelete, editItem, moveItem, openNote, pickDependency } from "../ui/actions";
import { newMenu } from "../ui/menu";

/** O quadro do hub e das bases, já com as escolhas de quem usa. */
export interface BoardLayout {
  columns: BoardGroup[];
  /** Colunas desmarcadas, com quantos itens há em cada uma. */
  hidden: { column: BoardGroup; count: number }[];
  lanes: BoardGroup[] | null;
  /** As propriedades das colunas e das faixas: o cartão não as repete. */
  axes: string[];
  /** A cor na borda do cartão. */
  colorBy: "status" | "project";
  /** Largura de cada coluna, em px. */
  width: number;
  fold: (group: BoardGroup, folded: boolean) => void;
  foldLanes: (folded: boolean) => void;
  /** Mostra ou esconde uma coluna; ausente quando não dá para guardar essa escolha. */
  toggle?: (column: BoardGroup, shown: boolean) => void;
  showAll?: () => void;
  /** Põe uma coluna na posição `at` entre as outras à vista. */
  moveColumn?: (column: BoardGroup, at: number) => void;
  /** Exclui um status criado pelo usuário. */
  removeStatus?: (column: BoardGroup) => void;
  /** Abre o menu Group; ausente sem o Bases. */
  edit?: () => void;
}

/** O que o cartão do quadro mostra além do nome. */
export interface CardFields {
  path: boolean;
  start: boolean;
  end: boolean;
  others: (item: Item) => { label: string; text: string }[];
}

export interface ViewContext {
  plugin: WorkItemsPlugin;
  /** Dono dos timers deste desenho: sai a cada redesenho e com o bloco. */
  owner: Component;
  config: BlockConfig;
  /** Guarda o modo do calendário desta visualização, o que a redesenha. */
  saveMode: (mode: CalendarMode) => void;
  rows: Row[];
  /** Pai dos itens novos: raiz do escopo (this/<id>) ou null (all). */
  rootId: string | null;
  sourcePath: string;
  today: string;
  /** Barra acima da view (filtros do hub ou abas), onde cabe o "+ Adicionar" de cima. */
  toolbar: HTMLElement | null;
  onScreen?: MenuContext["onScreen"];
  /** As linhas já vêm na ordem escolhida (Bases): o quadro não as põe na ordem manual. */
  keepOrder?: boolean;
  /** Gantt: a barra foi puxada para cima ou para baixo. Quem desenha as linhas muda a posição. */
  dragRow?: (down: PointerEvent, item: Item) => void;
  /** Colunas, faixas e escolhas do quadro do hub e das bases. */
  board?: BoardLayout;
  /** Propriedades escolhidas na base para o cartão; sem isto, caminho e datas. */
  card?: CardFields;
  /** Gantt numa base: a coluna do nome fica igual à da tabela dela. */
  nameColumn?: { label: string; width: number; rowHeight: number; addButton: (parent: HTMLElement, run: () => void) => void };
  /** Estado da view que sobrevive a re-renders do mesmo bloco (só em memória). */
  state: ViewState;
  /** Ordem, filtros e larguras escolhidos no cabeçalho da tabela. Gravar redesenha o bloco. */
  layout: { get(): TableLayout; set(change: Partial<TableLayout>): void };
}

/** Classes que dão a cor da barra: a do status ou a do projeto, num tom por tipo. */
export function barColor({ plugin, config }: ViewContext, item: Item): string {
  if (config.color_by === "status") return `wi-bar-${statusKey(plugin, item.status)}`;
  const color = PROJECT_COLORS.find((c) => c === plugin.store.index.projectOf(item.id)?.color);
  return `wi-bar-by-project wi-tone-${item.type}${color ? ` wi-bar-${color}` : ""}`;
}

/** O ícone do tipo antes do nome, na cor do texto. */
export function itemMark(parent: HTMLElement, item: Item): void {
  typeIcon(parent.createSpan({ cls: "wi-mark" }), item.type);
}

/** Seta de abrir/recolher; `collapsed` null = item sem nada dentro, só guarda o espaço. */
export function treeToggle(box: HTMLElement, collapsed: boolean | null, onClick: () => void): void {
  const tog = box.createSpan({ cls: "wi-tree-toggle" });
  if (collapsed === null) return;
  tog.addClass("clickable-icon");
  tog.setAttr("aria-label", collapsed ? "Expandir" : "Recolher");
  setIcon(tog, collapsed ? "chevron-right" : "chevron-down");
  tog.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
}

export interface ViewState {
  collapsed: Set<string>;
  /** Mês exibido no calendário, "YYYY-MM". */
  month: string | null;
  /** Calendário contínuo: a semana no alto da tela e quanto dela já subiu (0 a 1). */
  week: { day: string; part: number } | null;
  /** O dia em que o calendário está, fora do modo mês; null = hoje. */
  day: string | null;
  /** Quanto a grade de horas está rolada; null = ainda não se mexeu nela. */
  hours: number | null;
  /** Lista do calendário: quantos dias já foram abertos. */
  listDays?: number;
  /** Linha aberta por "+ Adicionar", ainda não gravada. */
  draft: Draft | null;
  /** Lista "sem data" do calendário; null = abre sozinha se não houver nada com data. */
  tray: boolean | null;
  /** Posição de cada linha do Gantt; esquecida ao trocar de aba. */
  ganttOrder: Map<string, number>;
  /** Linhas marcadas na tabela. */
  selected: Set<string>;
  heights: RowHeights;
  /** Colunas vazias do Quadro abertas à mão. */
  openColumns: Set<string>;
  /** Tabela com filtro nas colunas: recolhidos próprios e itens recém-criados, que ficam à vista. Zera ao mudar o filtro. */
  filtered: { collapsed: Set<string>; fresh: Set<string> };
  /** Janela de filtro aberta. */
  popover: { column: Column; close: () => void } | null;
  /** Recorte do hub no último desenho. */
  scope?: string;
}

export function newViewState(collapsed: Iterable<string> = []): ViewState {
  return {
    collapsed: new Set(collapsed),
    month: null,
    week: null,
    day: null,
    hours: null,
    draft: null,
    tray: null,
    ganttOrder: new Map(),
    selected: new Set(),
    heights: newRowHeights(),
    openColumns: new Set(),
    filtered: { collapsed: new Set(), fresh: new Set() },
    popover: null,
  };
}

export interface Draft {
  /** A coluna ainda vai abrir: o campo recebe o foco quando aparecer. */
  focus?: boolean;
  type: ItemType;
  title: string;
  /** Coluna do quadro em que foi aberto. */
  status?: Status;
  /** Faixa do quadro em que foi aberto. */
  lane?: string;
  /** Coluna do quadro em que foi aberto. */
  column?: string;
  /** Item em que vai entrar; sem isto, a raiz do bloco. */
  parent?: string;
  place?: "first" | "last";
  /** Dia do calendário em que foi aberto. */
  day?: string;
  /** Horário marcado na grade: o da reunião, ou o reservado para a tarefa. */
  time?: Slot;
}

/** O que o menu de um item precisa (o painel lateral não tem bloco). */
export interface MenuContext {
  plugin: WorkItemsPlugin;
  config: Pick<BlockConfig, "new_type">;
  /** Ações que a view já mostra na própria linha; o menu não as repete. */
  onScreen?: readonly ("note" | "child" | "depends")[];
  /** Na árvore do painel que navega pelo hub: o clique abre lá, e a linha do item aberto fica marcada. */
  hub?: { open(item: Item): void; current(): string | null };
}

export const STATUS_LABEL: Record<BuiltInStatus, string> = {
  todo: "A fazer",
  doing: "Fazendo",
  blocked: "Bloqueado",
  paused: "Pausado",
  done: "Feito",
  cancelled: "Cancelado",
};

/** O nome na tela; o de um status criado pelo usuário é o próprio valor. */
export const statusLabel = (s: Status): string => (isBuiltIn(s) ? STATUS_LABEL[s] : s);

/** Fim das classes de cor (`wi-bar-…`): os criados pelo usuário levam a cor deles e, se contam como feito, a aparência de Feito. */
export function statusKey(plugin: WorkItemsPlugin, s: Status): string {
  if (isBuiltIn(s)) return s;
  const { color, done } = plugin.statusLook(s);
  return `own wi-own-${color}${done ? " wi-status-done" : ""}`;
}

export const TYPE_LABEL: Record<ItemType, string> = {
  project: "Projeto",
  activity: "Atividade",
  meeting: "Reunião",
  task: "Tarefa",
};

export const TYPE_ICON: Record<ItemType, string> = {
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
  const { orphan, cycle } = index.pathOf(item.id);
  if (!orphan && !cycle) return;
  const label = cycle ? "Ciclo de pais nos dados: um dos itens é mostrado como raiz. Mova-o para corrigir." : "Pai ausente: mostrado como raiz";
  const w = parent.createSpan({ cls: "wi-orphan", text: "⚠", attr: { "aria-label": label } });
  w.title = label;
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
    const cur = ctx.plugin.store.get(item.id) ?? item; // o nome pode ter acabado de mudar
    if (cur.note) void openNote(ctx.plugin, cur);
    else if (cur.type === "project") pickNote(ctx.plugin, cur);
    else void createNote(ctx.plugin, cur);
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

export function fillItemMenu(menu: Menu, item: Item, ctx: MenuContext): void {
  const { plugin, onScreen = [] } = ctx;
  const noteShown = onScreen.includes("note");
  if (noteShown) {
    // só falta desvincular: abrir, criar e vincular estão no ícone de nota
  } else if (item.note) menu.addItem((m) => m.setTitle("Abrir nota").setIcon("file-text").onClick(() => void openNote(plugin, item)));
  else menu.addItem((m) => m.setTitle("Criar nota").setIcon("file-plus").onClick(() => void createNote(plugin, item)));
  if (item.type === "project" && (item.note || !noteShown))
    menu.addItem((m) =>
      item.note
        ? m.setTitle("Desvincular nota").setIcon("unlink").onClick(() => void unlinkNote(plugin, item))
        : m.setTitle("Vincular nota existente…").setIcon("link").onClick(() => pickNote(plugin, item)),
    );
  if (!onScreen.includes("child"))
    menu.addItem((m) =>
      m
        .setTitle("Adicionar filho")
        .setIcon("plus")
        .onClick(() => addChild(plugin, item, childType(plugin.store.index, item.id, ctx.config.new_type))),
    );
  menu.addItem((m) => m.setTitle("Mover para…").setIcon("folder-input").onClick(() => moveItem(plugin, item)));
  if (!onScreen.includes("depends")) menu.addItem((m) => m.setTitle("Adicionar dependência…").setIcon("git-merge").onClick(() => pickDependency(plugin, item)));
  menu.addSeparator();
  menu.addItem((m) => m.setTitle(item.type === "project" ? "Excluir projeto e itens…" : "Excluir").setIcon("trash-2").setWarning(true).onClick(() => confirmDelete(plugin, item)));
}

/** Botão "⋯" que abre o menu do item; o menu de contexto do elemento abre o mesmo menu. */
export function menuButton(parent: HTMLElement, item: Item, ctx: MenuContext, extra?: (menu: Menu) => void): HTMLElement {
  const b = parent.createEl("button", { cls: "wi-icon-btn wi-menu-btn clickable-icon", attr: { "aria-label": "Ações" } });
  setIcon(b, "more-horizontal");
  const open = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const menu = newMenu();
    extra?.(menu);
    fillItemMenu(menu, item, ctx);
    menu.showAtMouseEvent(e);
  };
  b.addEventListener("click", open);
  return b;
}

/** Linha que abre o item no painel lateral: clique ou Enter; o botão direito traz as ações. */
export function opensInPanel(row: HTMLElement, item: Item, ctx: MenuContext): void {
  row.setAttrs({ "data-id": item.id, role: "button", tabindex: "0" });
  const open = () => (ctx.hub ? ctx.hub.open(item) : void editItem(ctx.plugin, item));
  row.toggleClass("is-active", ctx.hub?.current() === item.id);
  row.addEventListener("click", open);
  row.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target === row) open();
  });
  attachContextMenu(row, item, ctx);
}

export function attachContextMenu(el: HTMLElement, item: Item, ctx: MenuContext, extra?: (menu: Menu) => void): void {
  el.addEventListener("contextmenu", (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea")) return;
    e.preventDefault();
    const menu = newMenu();
    extra?.(menu);
    fillItemMenu(menu, item, ctx);
    menu.showAtMouseEvent(e);
  });
}

/** O item criado aqui apareceria aqui? Sem isto ele nasceria fora do filtro, e pareceria ter sumido. */
export function visibleType({ config }: ViewContext, type: ItemType, parentId: string | null): boolean {
  if (config.types && !config.types.includes(type)) return false;
  if (config.unassigned && type === "project") return false;
  return parentId !== null || type === "project" || !config.category.length;
}

/** Tipos que dá para adicionar em `parentId` (padrão: a raiz do bloco): válidos ali e visíveis com os filtros atuais. */
export function creatableTypes(ctx: ViewContext, parentId = ctx.rootId): ItemType[] {
  const { index } = ctx.plugin.store;
  return (["task", "meeting", "activity", "project"] as const).filter((t) => index.canAttach(t, parentId).ok && visibleType(ctx, t, parentId));
}

/** Grava o rascunho no contexto do bloco, com status e categoria que passam nos filtros. */
export function createHere(ctx: ViewContext, { type, title, status, parent, place, day, time }: Draft): Item | undefined {
  const { config } = ctx;
  return guard(() =>
    ctx.plugin.store.create({
      type,
      title,
      parent_id: parent ?? ctx.rootId,
      place,
      start: type !== "meeting" ? day : (time?.start ?? (day && `${day}T09:00`)),
      end: type !== "meeting" ? day : (time?.end ?? (day && `${day}T10:00`)),
      slots: time && type === "task" ? [time] : undefined,
      // com filtro de status sem "A fazer", o item nasce no primeiro status do filtro
      status: status ?? (config.status && !config.status.includes("todo") ? config.status[0] : undefined),
      category: config.category[0],
    }),
  );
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
  if (item.start && item.start === item.end) return fmtDate(item.start);
  if (item.start && item.end) return `${fmtDate(item.start)} → ${fmtDate(item.end)}`;
  if (item.end) return `→ ${fmtDate(item.end)}`;
  if (item.start) return `${fmtDate(item.start)} →`;
  return "";
}

export function statusBadge(parent: HTMLElement, plugin: WorkItemsPlugin, status: Status): HTMLElement {
  return parent.createSpan({ cls: `wi-badge wi-badge-${statusKey(plugin, status)}`, text: statusLabel(status) });
}

export function emptyState(parent: HTMLElement, text = "Nenhum item."): void {
  parent.createDiv({ cls: "wi-empty", text });
}
