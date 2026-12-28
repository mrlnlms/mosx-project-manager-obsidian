// Bases prontas. Puro.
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
  note.tags:
    displayName: Tags
  note.project:
    displayName: Projeto
  note.depends:
    displayName: Depende de
`;

const COLUMNS = `    order:
      - note.title
      - note.type
      - note.status
      - note.start
      - note.end
      - note.tags
    columnSize:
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
const board = (kind: string, name: string, extra = "") => `  - type: work-items-${kind}\n    name: ${name}\n${extra}    order:\n      - note.title\n      - note.tags\n`;

/** As mesmas abas das notas de projeto. */
const VIEWS = `views:\n${table("Em aberto", OPEN)}${board("kanban", "Quadro", WORK)}${board("gantt", "Cronograma")}${board("calendar", "Calendário")}${table("Todos")}`;

export function newBase(): string {
  return PROPERTIES + VIEWS;
}

/** Bloco para a nota de um projeto: só o que está dentro dele. */
export function projectBase(): string {
  const filter = `filters:\n  and:\n    - project_id == this.item_id\n    - item_id != this.item_id\n`;
  return `\`\`\`base\n${filter}${PROPERTIES}${VIEWS}\`\`\`\n`;
}
