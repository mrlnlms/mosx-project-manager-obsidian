// O recorte do hub: um projeto, que vale para todas as visualizações, e os tipos de item, escolhidos em cada uma.
// Soma-se ao filtro do Bases: um item aparece se passar nos dois. Puro.
import { NO_PROJECT } from "../blocks/hub-config";
import type { ItemIndex } from "../model/tree";
import { ITEM_TYPES, type Item, type ItemType } from "../model/types";
import type { ViewState } from "../views/shared";

export interface HubScope {
  /** Id de um projeto, NO_PROJECT ou null (todos). */
  project: string | null;
  hidden: ReadonlySet<ItemType>;
}

/** Onde a configuração da visualização guarda os tipos mostrados; ausente = todos. */
export const TYPES_KEY = "types";

export function hiddenTypes(raw: unknown): Set<ItemType> {
  return new Set(Array.isArray(raw) ? ITEM_TYPES.filter((t) => !raw.includes(t)) : []);
}

export function inScope(index: ItemIndex, item: Item, { project, hidden }: HubScope): boolean {
  if (hidden.has(item.type)) return false;
  if (project === null) return true;
  return (index.projectOf(item.id)?.id ?? NO_PROJECT) === project;
}

/** Item em que o recorte está: é onde nasce o que for criado. */
export function scopeRoot({ project }: HubScope): string | null {
  return project === NO_PROJECT ? null : project;
}

/** Mudou o recorte: o que estava à vista só por ser recém-criado volta a obedecer, e o projeto escolhido abre expandido. */
export function enterScope(state: ViewState, scope: HubScope): void {
  const key = JSON.stringify([scope.project, ...scope.hidden]);
  if (state.scope === key) return;
  state.scope = key;
  state.filtered.fresh.clear();
  if (scope.project) state.collapsed.delete(scope.project);
}
