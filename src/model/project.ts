// Projeto ⇄ frontmatter da nota. Puro. A nota é a fonte da verdade do projeto:
// o título é o nome do arquivo e os campos são propriedades. `item_id` com prefixo
// "prj-" é o que liga a gestão; nota sem ele nunca é tocada.
import { DATE_RE } from "./dates";
import { STATUSES, type Item, type Status } from "./types";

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
 */
export function projectFromFrontmatter(fm: Frontmatter | null | undefined, ref: NoteRef): Item | null {
  const id = projectIdOf(fm);
  if (!fm || !id) return null;
  const problems: string[] = [];

  let status: Status = "todo";
  if (STATUSES.includes(fm.status as Status)) status = fm.status as Status;
  else if (fm.status !== undefined && fm.status !== null && fm.status !== "")
    problems.push(`status "${String(fm.status)}" desconhecido (use ${STATUSES.join(", ")})`);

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
    tags: strings(fm.tags).map((t) => t.replace(/^#/, "")),
    note: ref.path,
    event_id: null,
    created: ref.created,
    updated: ref.updated,
    deleted: false,
    depends_on: strings(fm.depends_on),
    order: typeof fm.order === "number" && Number.isFinite(fm.order) ? fm.order : null,
    description: text(fm.description),
    category: text(fm.category),
    archived: fm.archived === true,
  };
  if (problems.length) item.problems = problems;
  return item;
}

const FIELDS = ["status", "start", "end", "category", "tags", "description", "depends_on", "order", "archived"] as const;

/**
 * Escreve no frontmatter só os campos que mudaram em relação a `base` (null = todos).
 * Com `base` null a nota pode já ter propriedades da pessoa: campo vazio no projeto não
 * apaga o que está nela, e as tags se somam.
 * Assim um valor inválido escrito à mão fica como está até o usuário editar aquele campo.
 */
export function writeProjectFields(fm: Frontmatter, item: Item, base: Item | null): void {
  fm.item_id = item.id;
  for (const k of FIELDS) {
    const v = k === "tags" && !base ? [...new Set([...strings(fm.tags).map((t) => t.replace(/^#/, "")), ...item.tags])] : item[k];
    if (base && JSON.stringify(base[k]) === JSON.stringify(v)) continue;
    if (v === null || v === false || (Array.isArray(v) && !v.length)) {
      if (base || k === "archived") delete fm[k];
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
  if (missing("category")) fm.category = "projeto";
  // sem início sugerido se a nota já tem prazo: hoje poderia cair depois dele
  if (missing("start") && missing("end")) fm.start = today;
}
