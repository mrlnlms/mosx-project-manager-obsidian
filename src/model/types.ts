// Modelo de dados (SPEC §3). Puro, sem 'obsidian'.

export const ITEM_TYPES = ["project", "activity", "meeting", "task"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const STATUSES = ["todo", "doing", "blocked", "paused", "done", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];

/** Ordem canônica das chaves ao serializar. */
export const KNOWN_KEYS = [
  "id",
  "type",
  "parent_id",
  "title",
  "status",
  "start",
  "end",
  "tags",
  "note",
  "event_id",
  "created",
  "updated",
  "deleted",
  "depends_on",
  "order",
  "description",
  "category",
  "archived",
] as const;

export interface Item {
  id: string;
  type: ItemType;
  parent_id: string | null;
  title: string;
  status: Status;
  start: string | null;
  end: string | null;
  tags: string[];
  note: string | null;
  event_id: string | null;
  created: string;
  updated: string;
  deleted: boolean;
  /**
   * Ids dos itens que precisam terminar antes deste começar (fim → início).
   * Campo acrescentado depois da spec: só é gravado quando não está vazio.
   */
  depends_on: string[];
  /**
   * Posição manual entre os irmãos (menor vem antes). Acrescentado depois da spec:
   * só existe depois que o usuário reordena; ausente = ordem por data (siblingOrder).
   */
  order: number | null;
  /** Texto livre curto do item. Acrescentado depois da spec: só é gravado quando não está vazio. */
  description: string | null;
  /** Classificação do projeto ("projeto", "iniciativa"…). Só é gravada quando existe. */
  category: string | null;
  /** Projeto arquivado: ele e os itens dentro dele saem das views, sem excluir nada. */
  archived: boolean;
  /** Propriedades da nota de projeto que o plugin não entendeu. Só em memória. */
  problems?: string[];
  /** Chaves desconhecidas, preservadas na ordem original. */
  extra?: Record<string, unknown>;
}
