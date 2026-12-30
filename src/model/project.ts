// Projeto ⇄ frontmatter da nota. Puro. A nota é a fonte da verdade do projeto:
// o título é o nome do arquivo e os campos são propriedades. `item_id` com prefixo
// "prj-" é o que liga a gestão; nota sem ele nunca é tocada.
import { DATE_RE } from "./dates";
import { slotsFromText, slotsToText } from "./slots";
import { allStatuses, type Item, type Status } from "./types";

export type Frontmatter = Record<string, unknown>;

export interface NoteRef {
  path: string;
  created: string;
  updated: string;
}

export function noteTitle(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}

/** Id de projeto no frontmatter, ou null se a nota não é um projeto gerenciado. */
export function projectIdOf(fm: Frontmatter | null | undefined): string | null {
  const v = fm?.item_id;
  return typeof v === "string" && v.trim().startsWith("prj-") ? v.trim() : null;
}

function strings(v: unknown): string[] {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return arr.filter((x): x is string | number => typeof x === "string" || typeof x === "number").map((x) => String(x).trim()).filter(Boolean);
}

function text(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * Lê o projeto do frontmatter. Valor que o plugin não entende não derruba a leitura:
 * o campo recebe o padrão e o motivo vai para `problems` (o YAML não é alterado).
 * `own`: os status criados pelo usuário. A nota pode já ter um `status` dela: outro valor não cria um.
 */
export function projectFromFrontmatter(fm: Frontmatter | null | undefined, ref: NoteRef, own: readonly string[] = []): Item | null {
  const id = projectIdOf(fm);
  if (!fm || !id) return null;
  const problems: string[] = [];

  let status: Status = "todo";
  const statuses = allStatuses(own);
  const known = statuses.find((s) => s === fm.status);
  if (known) status = known;
  else if (fm.status !== undefined && fm.status !== null && fm.status !== "")
    problems.push(`status "${String(fm.status)}" desconhecido (use ${statuses.join(", ")})`);

  const date = (key: "start" | "end"): string | null => {
    const v = fm[key];
    if (v === undefined || v === null || v === "") return null;
    const day = String(v).slice(0, 10);
    if (DATE_RE.test(day)) return day;
    problems.push(`${key} "${String(v)}" não é uma data AAAA-MM-DD`);
    return null;
  };
  const start = date("start");
  const end = date("end");
  if (start && end && start > end) problems.push("start é depois de end");

  const item: Item = {
    id,
    type: "project",
    parent_id: null,
    title: noteTitle(ref.path),
    status,
    start,
    end,
    note: ref.path,
    event_id: null,
    created: ref.created,
    updated: ref.updated,
    deleted: false,
    depends_on: strings(fm.depends_on),
    order: typeof fm.order === "number" && Number.isFinite(fm.order) ? fm.order : null,
    description: text(fm.description),
    category: text(fm.category),
    color: text(fm.color),
    // projeto não mostra horários: guarda os da tarefa que ele foi
    slots: slotsFromText(strings(fm.slots)),
    board_order: typeof fm.board_order === "number" && Number.isFinite(fm.board_order) ? fm.board_order : null,
    done_at: text(fm.done_at),
  };
  if (problems.length) item.problems = problems;
  return item;
}

const FIELDS = ["status", "start", "end", "category", "color", "description", "depends_on", "order", "slots", "board_order", "done_at"] as const;

/**
 * Escreve no frontmatter só os campos que mudaram em relação a `base` (null = todos).
 * Com `base` null a nota pode já ter propriedades da pessoa: campo vazio no projeto não
 * apaga o que está nela.
 * Assim um valor inválido escrito à mão fica como está até o usuário editar aquele campo.
 */
export function writeProjectFields(fm: Frontmatter, item: Item, base: Item | null): void {
  fm.item_id = item.id;
  for (const k of FIELDS) {
    if (base && JSON.stringify(base[k]) === JSON.stringify(item[k])) continue;
    const v = k === "slots" ? slotsToText(item.slots) : item[k];
    if (v === null || (Array.isArray(v) && !v.length)) {
      if (base) delete fm[k];
    } else fm[k] = Array.isArray(v) ? [...v] : v;
  }
}

/**
 * Liga a gestão numa nota existente: grava o id e completa só as propriedades que faltam.
 */
export function adoptFrontmatter(fm: Frontmatter, id: string, today: string): void {
  fm.item_id = id;
  const missing = (k: string) => fm[k] === undefined || fm[k] === null || fm[k] === "";
  if (missing("status")) fm.status = "todo";
  // sem início sugerido se a nota já tem prazo: hoje poderia cair depois dele
  if (missing("start") && missing("end")) fm.start = today;
}
