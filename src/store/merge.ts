// Junta as edições em memória com o que mudou no disco desde a última leitura. Puro.
import type { Item } from "../model/types";
import { fieldErrors, serializeItem } from "../model/validate";
import { parseJsonl, winners, type Line } from "./jsonl";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Campo mudado de um lado só: vale esse lado. Dos dois: vale o `updated` mais recente (empate: o nosso). */
function mergeItem(base: Item | null, mine: Item, disk: Item): Item {
  const newer = disk.updated > mine.updated ? disk : mine;
  if (!base) return newer;
  const pick = <K extends keyof Item>(k: K): Item[K] => {
    if (same(mine[k], base[k])) return disk[k];
    return same(disk[k], base[k]) ? mine[k] : newer[k];
  };
  const out: Item = {
    id: mine.id,
    type: pick("type"),
    parent_id: pick("parent_id"),
    title: pick("title"),
    status: pick("status"),
    start: pick("start"),
    end: pick("end"),
    note: pick("note"),
    event_id: pick("event_id"),
    created: pick("created"),
    updated: newer.updated,
    deleted: pick("deleted"),
    depends_on: pick("depends_on"),
    order: pick("order"),
    description: pick("description"),
    category: pick("category"),
    color: pick("color"),
    slots: pick("slots"),
    board_order: pick("board_order"),
    done_at: pick("done_at"),
  };
  const extra = pick("extra");
  if (extra) out.extra = extra;
  // campos válidos separados podem não combinar (ex.: início de um lado, fim do outro)
  return fieldErrors(out).length ? newer : out;
}

/**
 * `base` é o arquivo como o conhecíamos, `mine` as linhas em memória e `disk` o arquivo agora.
 * Parte do disco (ordem, linhas inválidas e novidades de lá) e aplica só o que mudou em memória.
 */
export function mergeLines(base: string, mine: Line[], disk: string): Line[] {
  const baseLines = parseJsonl(base).lines;
  const baseOf = new Map<string, Line>();
  for (const [id, i] of winners(baseLines)) baseOf.set(id, baseLines[i]);
  let out = parseJsonl(disk).lines;
  const diskPos = winners(out);
  const minePos = winners(mine);

  for (const [id, i] of minePos) {
    const line = mine[i];
    const before = baseOf.get(id);
    if (before?.raw === line.raw) continue;
    const at = diskPos.get(id);
    if (at === undefined) {
      out.push(line);
      continue;
    }
    const item = mergeItem(before?.item ?? null, line.item as Item, out[at].item as Item);
    out[at] = { raw: serializeItem(item), item };
  }
  // linhas que tiramos (projeto que passou para a nota)
  const dropped = new Set([...baseOf.keys()].filter((id) => !minePos.has(id)));
  if (dropped.size) out = out.filter((l) => !l.item || !dropped.has(l.item.id));
  return out;
}
