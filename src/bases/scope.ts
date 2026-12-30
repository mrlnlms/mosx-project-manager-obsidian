// O recorte do hub e do painel: um projeto ou item, que vale para todas as visualizações, e os tipos de item, escolhidos em cada uma.
// Soma-se ao filtro do Bases: um item aparece se passar nos dois. Puro.
import { NO_PROJECT } from "../blocks/hub-config";
import type { ItemIndex } from "../model/tree";
import { ITEM_TYPES, type Item, type ItemType } from "../model/types";
import type { ViewState } from "../views/shared";
import { CALENDAR_TYPE, COLUMNS_TYPE } from "./templates";

export interface HubScope {
  /** Id de um projeto (ele e o que tem dentro), de outro item (só o que tem dentro), NO_PROJECT ou null (todos). */
  project: string | null;
  hidden: ReadonlySet<ItemType>;
}

export type TypeCounts = Record<ItemType, number>;

export const noCounts = (): TypeCounts => ({ project: 0, activity: 0, meeting: 0, task: 0 });

/** Onde a configuração da visualização guarda os tipos mostrados; ausente = o padrão dela. */
export const TYPES_KEY = "types";

/**
 * O que estas mostram enquanto ninguém escolhe: no calendário, projetos e atividades duram semanas e tomariam a
 * linha de todo dia; no quadro, ficariam misturados com as tarefas de dentro deles.
 */
const WORK_TYPES: readonly ItemType[] = ["meeting", "task"];
const WORK_VIEWS: readonly string[] = [CALENDAR_TYPE, COLUMNS_TYPE];

export function hiddenTypes(raw: unknown, view = ""): Set<ItemType> {
  const shown: readonly unknown[] = Array.isArray(raw) ? raw : WORK_VIEWS.includes(view) ? WORK_TYPES : ITEM_TYPES;
  return new Set(ITEM_TYPES.filter((t) => !shown.includes(t)));
}

/** O que guardar para `types` (null = todos): onde o padrão não é tudo, "todos" tem de ser escrito. */
export function savedTypes(types: ItemType[] | null, view: string): ItemType[] | null {
  return types ?? (WORK_VIEWS.includes(view) ? [...ITEM_TYPES] : null);
}

export function inScope(index: ItemIndex, item: Item, { project, hidden }: HubScope): boolean {
  return !hidden.has(item.type) && inProject(index, item, project);
}

export function inProject(index: ItemIndex, item: Item, project: HubScope["project"]): boolean {
  if (project === null) return true;
  const root = index.get(project);
  if (root && root.type !== "project") return item.id !== project && index.isDescendant(item.id, project);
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
  state.openColumns.clear();
  if (scope.project) state.collapsed.delete(scope.project);
}
