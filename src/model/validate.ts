// Parse, serialização e validação de itens. Puro.
import { DATE_RE, DATETIME_RE } from "./dates";
import { MIN_DATE, readSlots, slotError } from "./slots";
import { ITEM_TYPES, KNOWN_KEYS, type Item, type ItemType } from "./types";

const known = new Set<string>(KNOWN_KEYS);

const isStr = (v: unknown): v is string => typeof v === "string";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const strOrNull = (v: unknown): string | null => (isStr(v) ? v : null);

/**
 * Converte um objeto lido do JSONL num Item. Devolve string com o motivo se a linha
 * for inválida (sem id ou status, tipo desconhecido, título vazio). Regras de data e
 * hierarquia não invalidam a linha no carregamento: são checadas nas mutações.
 */
export function parseItem(raw: unknown): Item | string {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return "não é um objeto";
  const o = raw as Record<string, unknown>;
  if (!isStr(o.id) || !o.id) return "sem id";
  if (!ITEM_TYPES.includes(o.type as ItemType)) return `tipo inválido: ${String(o.type)}`;
  // um status que não conhecemos foi criado em outro lugar: o item aparece com ele
  if (!isStr(o.status) || !o.status.trim()) return `status inválido: ${String(o.status)}`;
  if (!isStr(o.title) || !o.title.trim()) return "título vazio";

  const extra: Record<string, unknown> = {};
  for (const k of Object.keys(o)) if (!known.has(k)) extra[k] = o[k];
  const slots = readSlots(o.slots);
  // o que não deu para entender em `slots` fica guardado como veio (ver serializeItem)
  if (o.slots !== undefined && o.slots !== null && !same(o.slots, slots)) extra.slots = o.slots;

  const item: Item = {
    id: o.id,
    type: o.type as ItemType,
    parent_id: strOrNull(o.parent_id),
    title: o.title,
    status: o.status,
    start: strOrNull(o.start),
    end: strOrNull(o.end),
    note: strOrNull(o.note),
    event_id: strOrNull(o.event_id),
    created: isStr(o.created) ? o.created : "",
    updated: isStr(o.updated) ? o.updated : "",
    deleted: o.deleted === true,
    depends_on: Array.isArray(o.depends_on) ? o.depends_on.filter(isStr) : [],
    order: typeof o.order === "number" && Number.isFinite(o.order) ? o.order : null,
    description: isStr(o.description) && o.description ? o.description : null,
    category: isStr(o.category) && o.category ? o.category : null,
    color: isStr(o.color) && o.color ? o.color : null,
    slots,
    board_order: typeof o.board_order === "number" && Number.isFinite(o.board_order) ? o.board_order : null,
    done_at: isStr(o.done_at) && o.done_at ? o.done_at : null,
  };
  if (Object.keys(extra).length) item.extra = extra;
  return item;
}

/** Chaves conhecidas na ordem da tabela, desconhecidas depois, na ordem original. */
export function serializeItem(item: Item): string {
  const out: Record<string, unknown> = {};
  // horários ainda como foram lidos: volta o valor do arquivo, com o que não deu para entender nele
  const rawSlots = item.extra?.slots;
  const slots = rawSlots !== undefined && same(readSlots(rawSlots), item.slots) ? rawSlots : item.slots;
  for (const k of KNOWN_KEYS) {
    if (k === "depends_on" && !item.depends_on.length) continue;
    if (k === "order" && item.order === null) continue;
    if (k === "done_at" && !item.done_at) continue;
    if (k === "board_order" && item.board_order === null) continue;
    if (k === "description" && !item.description) continue;
    if (k === "category" && !item.category) continue;
    if (k === "color" && !item.color) continue;
    if (k === "slots") {
      if (slots !== item.slots || item.slots.length) out.slots = slots;
      continue;
    }
    out[k] = item[k];
  }
  if (item.extra) for (const [k, v] of Object.entries(item.extra)) if (!known.has(k)) out[k] = v;
  return JSON.stringify(out);
}

/** Regras de campo de um item isolado (datas, título). Devolve lista de erros. */
export function fieldErrors(item: Item): string[] {
  const errs: string[] = [];
  if (!item.title.trim()) errs.push("O título não pode ficar vazio.");
  const re = item.type === "meeting" ? DATETIME_RE : DATE_RE;
  const fmt = item.type === "meeting" ? "AAAA-MM-DDTHH:mm" : "AAAA-MM-DD";
  for (const f of ["start", "end"] as const) {
    const v = item[f];
    if (v !== null && !re.test(v)) errs.push(`Data inválida em ${f}: "${v}" (esperado ${fmt}).`);
    else if (v !== null && v < MIN_DATE) errs.push(`Confira o ano em ${f}: "${v.slice(0, 4)}".`);
  }
  if (item.type === "meeting" && (!item.start || !item.end)) errs.push("Reunião precisa de início e fim com hora.");
  if (item.start && item.end && item.start > item.end) errs.push("O início não pode ser depois do fim.");
  for (const s of item.slots) {
    const err = slotError(s);
    if (err) errs.push(err);
  }
  if (item.type === "project" && item.parent_id !== null) errs.push("Projeto não tem pai.");
  if (item.depends_on.includes(item.id)) errs.push("Um item não pode depender de si mesmo.");
  return errs;
}
