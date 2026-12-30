// Modelo de dados. Puro, sem 'obsidian'.

export const ITEM_TYPES = ["project", "activity", "meeting", "task"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const STATUSES = ["todo", "doing", "blocked", "paused", "done", "cancelled"] as const;
export type BuiltInStatus = (typeof STATUSES)[number];
/** Um dos de fábrica, ou o nome de um criado pelo usuário, que é gravado como está. */
export type Status = BuiltInStatus | (string & {});

export const isBuiltIn = (s: Status): s is BuiltInStatus => (STATUSES as readonly string[]).includes(s);

/** Falta fazer. Os criados pelo usuário são sempre etapas do trabalho em aberto. */
export const isOpenStatus = (s: Status): boolean => s !== "paused" && s !== "done" && s !== "cancelled";

/** Todos, na ordem de sempre; os criados pelo usuário ficam depois de Bloqueado. */
export function allStatuses(own: readonly string[] = []): Status[] {
  const at = STATUSES.indexOf("paused");
  return [...STATUSES.slice(0, at), ...own, ...STATUSES.slice(at)];
}

/** A posição de um status numa ordenação, sem precisar da lista dos criados. */
export const statusRank = (s: Status): number => (isBuiltIn(s) ? STATUSES.indexOf(s) : STATUSES.indexOf("paused") - 0.5);

/** Projeto parado: os itens dentro dele acompanham o status dele nas views (ver query). */
export const STOPPED: readonly Status[] = ["paused", "cancelled"];

/** Cores que um projeto pode ter: as do tema, menos o vermelho, que marca o que passa do prazo. */
export const PROJECT_COLORS = ["orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;

/** Ordem canônica das chaves ao serializar. */
export const KNOWN_KEYS = [
  "id",
  "type",
  "parent_id",
  "title",
  "status",
  "start",
  "end",
  "note",
  "event_id",
  "created",
  "updated",
  "deleted",
  "depends_on",
  "order",
  "description",
  "category",
  "color",
  "slots",
  "board_order",
  "done_at",
] as const;

/** Um horário reservado para fazer a tarefa, "YYYY-MM-DDTHH:mm". */
export interface Slot {
  start: string;
  end: string;
}

export interface Item {
  id: string;
  type: ItemType;
  parent_id: string | null;
  title: string;
  status: Status;
  start: string | null;
  end: string | null;
  note: string | null;
  event_id: string | null;
  created: string;
  updated: string;
  deleted: boolean;
  /**
   * Ids dos itens que precisam terminar antes deste começar (fim → início).
   * Só é gravado quando não está vazio.
   */
  depends_on: string[];
  /**
   * Posição manual entre os irmãos (menor vem antes).
   * Só existe depois que o usuário reordena; ausente = ordem por data (siblingOrder).
   */
  order: number | null;
  /** Texto livre curto do item. Só é gravado quando não está vazio. */
  description: string | null;
  /** Classificação do projeto ("projeto", "iniciativa"…). Só é gravada quando existe. */
  category: string | null;
  /** Cor do projeto (PROJECT_COLORS). Outro valor fica como está e vale como sem cor. Só é gravada quando existe. */
  color: string | null;
  /** Horários reservados para a tarefa, em ordem. Não mudam o prazo. Só é gravado quando não está vazio. */
  slots: Slot[];
  /**
   * Posição manual na coluna do quadro (menor vem antes), à parte de `order`, que só vale entre irmãos.
   * Só existe depois que o usuário arrasta; ausente = por data, depois dos que têm (boardOrder).
   */
  board_order: number | null;
  /** Quando virou "Feito"; sai se deixar de ser. Só é gravado quando existe: os feitos antes disto não têm. */
  done_at: string | null;
  /** Propriedades da nota de projeto que o plugin não entendeu. Só em memória. */
  problems?: string[];
  /** Chaves desconhecidas, preservadas na ordem original. */
  extra?: Record<string, unknown>;
}
