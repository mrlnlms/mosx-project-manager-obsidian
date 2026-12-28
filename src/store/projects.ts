// Onde os projetos são gravados quando a nota é a fonte da verdade. Puro: a
// implementação sobre o vault fica em notes/project-notes.ts, a dos testes em memória.
import type { Item } from "../model/types";

export interface ProjectNotes {
  /**
   * Grava os campos que mudaram desde `base` e devolve o caminho da nota.
   * `base` null = projeto novo: cria a nota (ou assume a de `item.note`).
   */
  save(item: Item, base: Item | null): Promise<string>;
  /** A nota existe no vault? */
  has(path: string): boolean;
  /** A nota deixa de ser projeto: troca o item_id por `newId` ou, com null, o remove. */
  release(item: Item, newId: string | null): Promise<void>;
}
