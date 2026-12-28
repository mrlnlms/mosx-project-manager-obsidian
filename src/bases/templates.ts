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

const view = (name: string, extra = "") => `  - type: work-items-table\n    name: ${name}\n${extra}${COLUMNS}`;

export function newBase(): string {
  return `${PROPERTIES}views:\n${view("Em aberto", OPEN)}${view("Todos")}${view("Por status", "    groupBy:\n      property: note.status\n      direction: ASC\n")}`;
}

/** Bloco para a nota de um projeto: só o que está dentro dele. */
export function projectBase(): string {
  const filter = `filters:\n  and:\n    - project_id == this.item_id\n    - item_id != this.item_id\n`;
  return `\`\`\`base\n${filter}${PROPERTIES}views:\n${view("Em aberto", OPEN)}${view("Todos")}\`\`\`\n`;
}
