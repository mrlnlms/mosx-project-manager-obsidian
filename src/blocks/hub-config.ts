// Configuração do hub, no mesmo formato do bloco `items`. Puro.
import type { Status } from "../model/types";

export type HubStatus = "open" | "paused" | "done" | "cancelled" | "all";

export const HUB_STATUS: Record<HubStatus, { label: string; status: Status[] }> = {
  open: { label: "Em aberto", status: ["todo", "doing", "blocked"] },
  paused: { label: "Pausados", status: ["paused"] },
  done: { label: "Feitos", status: ["done"] },
  cancelled: { label: "Cancelados", status: ["cancelled"] },
  all: { label: "Todos", status: ["todo", "doing", "blocked", "paused", "done", "cancelled"] },
};

export interface HubFilters {
  status: HubStatus;
  category: string | null;
}

export function hubConfig(f: HubFilters): Record<string, unknown> {
  const { status } = HUB_STATUS[f.status];
  return {
    scope: "all",
    status,
    category: f.category ? [f.category] : [],
    views: [
      { name: "Projetos", view: "table", types: ["project"], new_type: "project", columns: ["title", "status", "category", "start", "end", "tags"] },
      // sem categoria: quem não tem projeto não tem categoria
      { name: "Sem projeto", view: "table", unassigned: true, category: [], columns: ["title", "type", "status", "start", "end", "parent"] },
      { name: "Agenda", view: "calendar", types: ["task", "meeting"] },
      // em aberto, o quadro mantém a coluna Feito para dar onde soltar o cartão
      { name: "Quadro", view: "kanban", types: ["task", "meeting"], status: f.status === "open" ? [...status, "done"] : status },
      { name: "Cronograma", view: "gantt", types: ["project", "activity"], zoom: "month" },
      { name: "Arquivados", view: "table", types: ["project"], archived: true, status: HUB_STATUS.all.status, columns: ["title", "status", "category", "start", "end"] },
    ],
  };
}
