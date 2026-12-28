// Templates embutidos (SPEC §7). Puro: usado pelo plugin e pelo seed.
import type { ItemType } from "../model/types";

const FENCE = "```";

/** Frontmatter e, fora de projeto, o painel `item` (o projeto abre os campos pelo cabeçalho da aba). */
function header(id: string, panel = true): string {
  return `---\nitem_id: ${id}\n---\n` + (panel ? `\n${FENCE}item\n${FENCE}\n` : "");
}

function itemsBlock(lines: string[]): string {
  return `${FENCE}items\n${lines.join("\n")}\n${FENCE}`;
}

/** Bloco padrão de projeto e atividade. */
export function projectItemsSection(): string {
  return [
    "## Itens",
    itemsBlock([
      "scope: this",
      "views:",
      "  - name: Em aberto",
      "    view: table",
      "    status: [todo, doing, blocked]",
      "    columns: [title, type, status, start, end, path]",
      "    sort: tree",
      "  - name: Quadro",
      "    view: kanban",
      "    types: [task, meeting]",
      "  - name: Cronograma",
      "    view: gantt",
      "  - name: Calendário",
      "    view: calendar",
      "    date_field: span",
    ]),
    "",
  ].join("\n");
}

export function noteTemplate(type: ItemType, id: string): string {
  switch (type) {
    case "project":
    case "activity":
      return [
        header(id, type !== "project"),
        projectItemsSection(),
        "## Notas",
        "",
      ].join("\n");
    case "meeting":
      return [
        header(id),
        "## Pauta",
        "",
        "## Notas",
        "",
        "## Decisões",
        "",
        "## Tarefas desta reunião",
        itemsBlock(["view: table", "scope: this", "types: [task]", "columns: [title, status, end]"]),
        "",
      ].join("\n");
    case "task":
      return [
        header(id),
        "## Notas",
        "",
        "## Subitens",
        itemsBlock(["view: table", "scope: this"]),
        "",
      ].join("\n");
  }
}
