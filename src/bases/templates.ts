// Bases prontas. Puro.
import type { BasesPropertyId } from "obsidian";

/** Marca, na configuração do hub, as visualizações que ele sempre tem. */
export const FIXED = "fixed";

const HOME_TYPE = "work-items-dashboard";

/** O Início fixo do hub: um resumo, sem nada para configurar, filtrar nem buscar. */
export function isHubHome(type: string, fixed: unknown): boolean {
  return fixed === true && type === HOME_TYPE;
}

/** Colunas de uma tabela criada pelo seletor. */
export const NEW_VIEW_ORDER: BasesPropertyId[] = ["note.title", "note.type", "note.status", "note.start", "note.end"];

const PROPERTIES = `properties:
  note.title:
    displayName: Nome
  note.type:
    displayName: Tipo
  note.status:
    displayName: Status
  note.start:
    displayName: Início
  note.end:
    displayName: Fim
  note.project:
    displayName: Projeto
  note.depends:
    displayName: Depende de
  note.parent:
    displayName: Dentro de
  note.path:
    displayName: Caminho
  note.category:
    displayName: Categoria
  note.description:
    displayName: Descrição
  note.created:
    displayName: Criado em
  note.updated:
    displayName: Alterado em
  note.item_id:
    displayName: ID do item
  note.project_id:
    displayName: ID do projeto
`;

const COLUMNS = `    order:
${NEW_VIEW_ORDER.map((p) => `      - ${p}\n`).join("")}    columnSize:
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
const board = (kind: string, name: string, extra = "") => `  - type: work-items-${kind}\n    name: ${name}\n${extra}    order:\n      - note.title\n`;

/** As mesmas abas das notas de projeto. */
const VIEWS = `${table("Em aberto", OPEN)}${board("kanban", "Quadro", WORK)}${board("gantt", "Cronograma")}${board("calendar", "Calendário")}${table("Todos")}`;

export function newBase(): string {
  return `${PROPERTIES}views:\n${board("dashboard", "Início")}${VIEWS}`;
}

/** O hub: as visualizações fixas, com tudo e sem filtro. */
export function hubBase(): string {
  const fixed = `    ${FIXED}: true\n`;
  return `${PROPERTIES}views:\n${board("dashboard", "Início", fixed)}${table("Tabela", fixed)}${board("kanban", "Quadro", fixed)}${board("gantt", "Cronograma", fixed)}${board("calendar", "Calendário", fixed)}`;
}

/** Bloco para a nota de um projeto: só o que está dentro dele. */
export function projectBase(): string {
  const filter = `filters:\n  and:\n    - project_id == this.item_id\n    - item_id != this.item_id\n`;
  return `\`\`\`base\n${filter}${PROPERTIES}views:\n${VIEWS}\`\`\`\n`;
}
