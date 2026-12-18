// Templates embutidos (SPEC §7). Puro: usado pelo plugin e pelo seed.
import type { ItemType } from "../model/types";

const FENCE = "```";

function header(id: string): string {
  return `---\nitem_id: ${id}\n---\n\n${FENCE}item\n${FENCE}\n`;
}

function itemsBlock(lines: string[]): string {
  return `${FENCE}items\n${lines.join("\n")}\n${FENCE}`;
}

export function noteTemplate(type: ItemType, id: string): string {
  switch (type) {
    case "project":
    case "activity":
      return [
        header(id),
        "## Em aberto",
        itemsBlock([
          "view: table",
          "scope: this",
          "status: [todo, doing, blocked]",
          "columns: [title, type, status, start, end, path]",
          "sort: tree",
        ]),
        "",
        "## Quadro",
        itemsBlock(["view: kanban", "scope: this", "types: [task]"]),
        "",
        "## Cronograma",
        itemsBlock(["view: gantt", "scope: this"]),
        "",
        "## Calendário",
        itemsBlock(["view: calendar", "scope: this"]),
        "",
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
