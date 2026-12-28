// Configuração do hub, no mesmo formato do bloco `items`. Cada visualização tem os seus filtros. Puro.
import type { ItemType, Status } from "../model/types";
import type { Column, ViewKind } from "./config";

export type HubTab = "table" | "kanban" | "calendar" | "gantt";
export const HUB_TABS: { key: HubTab; name: string }[] = [
  { key: "table", name: "Tabela" },
  { key: "kanban", name: "Quadro" },
  { key: "calendar", name: "Agenda" },
  { key: "gantt", name: "Cronograma" },
];

interface Option<T> {
  label: string;
  value: T;
}

const ALL_STATUS: Status[] = ["todo", "doing", "blocked", "paused", "done", "cancelled"];

export const HUB_TYPE = {
  all: { label: "Todos", value: null },
  plan: { label: "Projetos e atividades", value: ["project", "activity"] },
  work: { label: "Tarefas e reuniões", value: ["task", "meeting"] },
  project: { label: "Projetos", value: ["project"] },
  activity: { label: "Atividades", value: ["activity"] },
  task: { label: "Tarefas", value: ["task"] },
  meeting: { label: "Reuniões", value: ["meeting"] },
} satisfies Record<string, Option<ItemType[] | null>>;

export const HUB_STATUS = {
  open: { label: "Em aberto", value: ["todo", "doing", "blocked"] },
  todo: { label: "A fazer", value: ["todo"] },
  doing: { label: "Fazendo", value: ["doing"] },
  blocked: { label: "Bloqueados", value: ["blocked"] },
  paused: { label: "Pausados", value: ["paused"] },
  done: { label: "Feitos", value: ["done"] },
  cancelled: { label: "Cancelados", value: ["cancelled"] },
  all: { label: "Todos", value: ALL_STATUS },
} satisfies Record<string, Option<Status[]>>;

export const HUB_ARCHIVED = {
  active: { label: "Ativos", value: false },
  archived: { label: "Arquivados", value: true },
  all: { label: "Todos", value: "all" },
} satisfies Record<string, Option<boolean | "all">>;

/** Valor de `project` para "itens fora de qualquer projeto". */
export const NO_PROJECT = "none";

export interface HubFilters {
  type: keyof typeof HUB_TYPE;
  status: keyof typeof HUB_STATUS;
  archived: keyof typeof HUB_ARCHIVED;
  /** Id de um projeto, NO_PROJECT ou null (todos). */
  project: string | null;
  category: string | null;
}

export type HubState = Record<HubTab, HubFilters>;

const DEFAULTS: HubState = {
  table: { type: "all", status: "open", archived: "active", project: null, category: null },
  kanban: { type: "work", status: "all", archived: "active", project: null, category: null },
  calendar: { type: "work", status: "open", archived: "active", project: null, category: null },
  gantt: { type: "plan", status: "open", archived: "active", project: null, category: null },
};

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const keyOf = <T extends object>(options: T, v: unknown, def: keyof T): keyof T =>
  typeof v === "string" && Object.keys(options).includes(v) ? (v as keyof T) : def;

/** Filtros gravados em data.json, completados com o padrão onde falta ou não vale. */
export function hubState(raw: unknown): HubState {
  const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const one = (tab: HubTab): HubFilters => {
    const s = saved[tab] ?? {};
    const d = DEFAULTS[tab];
    return {
      type: keyOf(HUB_TYPE, s.type, d.type),
      status: keyOf(HUB_STATUS, s.status, d.status),
      archived: keyOf(HUB_ARCHIVED, s.archived, d.archived),
      project: text(s.project),
      category: text(s.category),
    };
  };
  return { table: one("table"), kanban: one("kanban"), calendar: one("calendar"), gantt: one("gantt") };
}

export function isDefault(tab: HubTab, f: HubFilters): boolean {
  return JSON.stringify(hubState({ [tab]: f })[tab]) === JSON.stringify(DEFAULTS[tab]);
}

export function hubDefaults(tab: HubTab): HubFilters {
  return { ...DEFAULTS[tab] };
}

/** Tipo criado pela linha "+ Novo": segue o filtro; na tabela geral, projeto. */
function newType(tab: HubTab, f: HubFilters): ItemType {
  if (f.type === "meeting" || f.type === "task") return f.type;
  if (f.type === "activity") return f.project && f.project !== NO_PROJECT ? "activity" : "task";
  return tab === "table" && f.type !== "work" && !f.project ? "project" : "task";
}

export function hubConfig(state: HubState): Record<string, unknown> {
  const view = (tab: HubTab, name: string): Record<string, unknown> => {
    const f = state[tab];
    const inProject = f.project !== null && f.project !== NO_PROJECT;
    const columns: Column[] = ["title", "type", "status", "category", "start", "end", "note", "archived"];
    if (f.project === NO_PROJECT) columns.splice(3, 1, "parent"); // sem projeto não há categoria; entra "Mover para…"
    return {
      name,
      view: tab satisfies ViewKind,
      scope: inProject ? f.project : "all",
      include_self: inProject,
      unassigned: f.project === NO_PROJECT,
      types: HUB_TYPE[f.type].value,
      // no quadro as colunas são os status (pausado e cancelado seguem a regra do quadro)
      status: tab === "kanban" ? null : HUB_STATUS[f.status].value,
      archived: HUB_ARCHIVED[f.archived].value,
      category: f.category ? [f.category] : [],
      new_type: newType(tab, f),
      ...(tab === "table" ? { columns } : {}),
      ...(tab === "gantt" ? { zoom: "month" } : {}),
    };
  };
  return { views: HUB_TABS.map((t) => view(t.key, t.name)) };
}
