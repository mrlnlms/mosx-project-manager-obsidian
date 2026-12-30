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
export const COLUMNS_TYPE = "work-items-kanban";
/** O tipo e o nome do quadro enquanto esteve em teste, ao lado do que ele substituiu. */
const TRIAL = { type: "work-items-columns", name: "Quadro novo" };

const TABLE_ORDER: BasesPropertyId[] = ["note.title", "note.type", "note.status", "note.start", "note.end"];

/** O que o cartão do quadro mostra de início. */
const CARD_ORDER: BasesPropertyId[] = ["note.title", "note.path", "note.start", "note.end"];

/** As propriedades com que uma visualização criada pelo seletor começa. */
export function newViewOrder(type: string): BasesPropertyId[] {
  if (type === COLUMNS_TYPE) return CARD_ORDER;
  // as datas do Gantt já são as barras
  return type === GANTT_TYPE ? ["note.title"] : TABLE_ORDER;
}

/** As colunas do quadro enquanto ninguém escolhe outras. Escritas na base, aparecem marcadas no menu Group. */
export const COLUMN_ORDER = ["A fazer", "Fazendo", "Bloqueado", "Pausado", "Feito", "Cancelado"];

/** Com os status criados pelo usuário, depois de Bloqueado. */
const columnOrder = (own: readonly string[]) => [...COLUMN_ORDER.slice(0, 3), ...own, ...COLUMN_ORDER.slice(3)];

/** O agrupamento com que uma visualização criada pelo seletor começa. */
export function newViewGroups(type: string, own: readonly string[] = []): { groupBy: { property: string; direction: string } | null; groupOrder: string[] | null } {
  return type === COLUMNS_TYPE ? { groupBy: { property: "note.status", direction: "ASC" }, groupOrder: columnOrder(own) } : { groupBy: null, groupOrder: null };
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

const groups = (own: readonly string[] = []) => `    groupBy:
      property: note.status
      direction: ASC
    groupOrder:
${columnOrder(own).map((s) => `      - ${JSON.stringify(s)}\n`).join("")}`;

/** As mesmas abas das notas de projeto. `own`: os status criados pelo usuário. */
const views = (own: readonly string[]) => `${table("Em aberto", OPEN)}${board("kanban", "Quadro", WORK + groups(own))}${board("gantt", "Cronograma")}${board("calendar", "Calendário")}${table("Todos")}`;

export function newBase(own: readonly string[] = []): string {
  return `${PROPERTIES}views:\n${board("dashboard", "Início")}${views(own)}`;
}

/** O hub: as visualizações fixas, com tudo e sem filtro. */
export function hubBase(): string {
  const fixed = `    ${FIXED}: true\n`;
  return `${PROPERTIES}views:\n${board("dashboard", "Início", fixed)}${table("Tabela", fixed)}${board("gantt", "Cronograma", fixed)}${board("calendar", "Calendário", fixed)}${board("kanban", "Quadro", fixed + groups())}`;
}

const FIXED_ORDER = [HOME_TYPE, "work-items-table", GANTT_TYPE, CALENDAR_TYPE, COLUMNS_TYPE];

/**
 * Configuração do hub salva com os dois quadros: fica o que esteve em teste, com o nome e o tipo do antigo.
 * Nos antigos criados pelo usuário, o agrupamento eram as faixas.
 */
export function withOneBoard<T extends Record<string, unknown>>(views: T[]): T[] {
  if (!views.some((v) => v.type === TRIAL.type)) return views;
  const kept = views.filter((v) => !(v.type === COLUMNS_TYPE && v[FIXED] === true));
  const free = !kept.some((v) => v.name === "Quadro");
  return kept.map((v) => {
    if (v.type === TRIAL.type) return { ...v, type: COLUMNS_TYPE, name: free && v[FIXED] === true && v.name === TRIAL.name ? "Quadro" : v.name };
    if (v.type !== COLUMNS_TYPE || !v.groupBy) return v;
    const { property } = v.groupBy as { property?: unknown };
    return { ...v, lanes: String(property).replace(/^note\./, ""), ...newViewGroups(COLUMNS_TYPE) };
  });
}

/** Junta as fixas que ainda não existiam quando a configuração do hub foi salva. `all`: as do hub de fábrica. */
export function withNewFixed<T extends Record<string, unknown>>(views: T[], all: T[]): T[] {
  if (!views.some((v) => v[FIXED] === true)) return views;
  const missing = all.filter((v) => !views.some((s) => s[FIXED] === true && s.type === v.type));
  const taken = new Set(views.map((v) => v.name));
  return [
    ...views,
    ...missing.map((v) => {
      let name = String(v.name);
      for (let n = 2; taken.has(name); n++) name = `${String(v.name)} ${n}`;
      return { ...v, name };
    }),
  ];
}

/** As fixas na ordem do hub, também em configuração salva com outra; as do usuário depois, como estavam. */
export function inHubOrder<T extends Record<string, unknown>>(views: T[]): T[] {
  const rank = (v: T) => (v[FIXED] === true ? FIXED_ORDER.indexOf(String(v.type)) : FIXED_ORDER.length);
  return [...views].sort((a, b) => rank(a) - rank(b));
}

/** Bloco para a nota de um projeto: só o que está dentro dele. */
export function projectBase(own: readonly string[] = []): string {
  const filter = `filters:\n  and:\n    - project_id == this.item_id\n    - item_id != this.item_id\n`;
  return `\`\`\`base\n${filter}${PROPERTIES}views:\n${views(own)}\`\`\`\n`;
}
