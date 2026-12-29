// Bases prontas. Puro.
import type { BasesPropertyId } from "obsidian";

/** Marca, na configuração do hub, as visualizações que ele sempre tem. */
export const FIXED = "fixed";

export const HOME_TYPE = "work-items-dashboard";

/** O Início fixo do hub: um resumo, sem nada para configurar, filtrar nem buscar. */
export function isHubHome(type: string, fixed: unknown): boolean {
  return fixed === true && type === HOME_TYPE;
}

export const GANTT_TYPE = "work-items-gantt";
export const CALENDAR_TYPE = "work-items-calendar";
const KANBAN_TYPE = "work-items-kanban";

const TABLE_ORDER: BasesPropertyId[] = ["note.title", "note.type", "note.status", "note.start", "note.end"];

/** O que o cartão do quadro mostra de início. */
const CARD_ORDER: BasesPropertyId[] = ["note.title", "note.path", "note.start", "note.end"];

/** As propriedades com que uma visualização criada pelo seletor começa. */
export function newViewOrder(type: string): BasesPropertyId[] {
  if (type === KANBAN_TYPE) return CARD_ORDER;
  // as datas do Gantt já são as barras
  return type === GANTT_TYPE ? ["note.title"] : TABLE_ORDER;
}

/** O nome de cada propriedade na tela. */
export const PROPERTY_LABELS: Record<string, string> = {
  title: "Nome",
  type: "Tipo",
  status: "Status",
  start: "Início",
  end: "Fim",
  progress: "Andamento",
  planned_start: "Início previsto",
  planned_end: "Fim previsto",
  slack: "Folga",
  undated: "Itens sem data",
  project: "Projeto",
  depends: "Depende de",
  parent: "Dentro de",
  path: "Caminho",
  category: "Categoria",
  description: "Descrição",
  created: "Criado em",
  updated: "Alterado em",
  item_id: "ID do item",
  project_id: "ID do projeto",
};

const PROPERTIES = `properties:\n${Object.entries(PROPERTY_LABELS)
  .map(([key, label]) => `  note.${key}:\n    displayName: ${label}\n`)
  .join("")}`;

const COLUMNS = `    order:
${TABLE_ORDER.map((p) => `      - ${p}\n`).join("")}    columnSize:
      note.title: 420
`;

const OPEN = `    filters:
      and:
        - status != "Feito"
        - status != "Cancelado"
`;

const WORK = `    filters:
      and:
        - type != "Projeto"
        - type != "Atividade"
`;

const table = (name: string, extra = "") => `  - type: work-items-table\n    name: ${name}\n${extra}${COLUMNS}`;
const board = (kind: string, name: string, extra = "") => `  - type: work-items-${kind}\n    name: ${name}\n${extra}    order:\n${(kind === "kanban" ? CARD_ORDER : ["note.title"]).map((p) => `      - ${p}\n`).join("")}`;

/** As mesmas abas das notas de projeto. */
const VIEWS = `${table("Em aberto", OPEN)}${board("kanban", "Quadro", WORK)}${board("gantt", "Cronograma")}${board("calendar", "Calendário")}${table("Todos")}`;

export function newBase(): string {
  return `${PROPERTIES}views:\n${board("dashboard", "Início")}${VIEWS}`;
}

/** O hub: as visualizações fixas, com tudo e sem filtro. */
export function hubBase(): string {
  const fixed = `    ${FIXED}: true\n`;
  return `${PROPERTIES}views:\n${board("dashboard", "Início", fixed)}${table("Tabela", fixed)}${board("gantt", "Cronograma", fixed)}${board("calendar", "Calendário", fixed)}${board("kanban", "Quadro", fixed)}`;
}

const FIXED_ORDER = [HOME_TYPE, "work-items-table", GANTT_TYPE, CALENDAR_TYPE, KANBAN_TYPE];

/** As fixas na ordem do hub, também em configuração salva com outra; as do usuário depois, como estavam. */
export function inHubOrder<T extends Record<string, unknown>>(views: T[]): T[] {
  const rank = (v: T) => (v[FIXED] === true ? FIXED_ORDER.indexOf(String(v.type)) : FIXED_ORDER.length);
  return [...views].sort((a, b) => rank(a) - rank(b));
}

/** Bloco para a nota de um projeto: só o que está dentro dele. */
export function projectBase(): string {
  const filter = `filters:\n  and:\n    - project_id == this.item_id\n    - item_id != this.item_id\n`;
  return `\`\`\`base\n${filter}${PROPERTIES}views:\n${VIEWS}\`\`\`\n`;
}
