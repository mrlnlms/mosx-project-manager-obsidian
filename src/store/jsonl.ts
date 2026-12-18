// Leitura e escrita do JSONL preservando linhas intocadas (diff mínimo). Puro.
import { parseItem } from "../model/validate";
import type { Item } from "../model/types";

/**
 * Uma linha do arquivo. `raw` é o texto original; só é regenerado quando a linha
 * é editada. Linhas inválidas ficam com item null e são reescritas como estão,
 * para não perder dados que o plugin não entende.
 */
export interface Line {
  raw: string;
  item: Item | null;
}

export interface Parsed {
  lines: Line[];
  warnings: string[];
}

export function parseJsonl(text: string): Parsed {
  const lines: Line[] = [];
  const warnings: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch {
      warnings.push(`linha ${i + 1}: JSON inválido`);
      lines.push({ raw, item: null });
      return;
    }
    const r = parseItem(obj);
    if (typeof r === "string") {
      warnings.push(`linha ${i + 1}: ${r}`);
      lines.push({ raw, item: null });
    } else lines.push({ raw, item: r });
  });
  return { lines, warnings };
}

export function joinJsonl(lines: Line[]): string {
  return lines.length ? lines.map((l) => l.raw).join("\n") + "\n" : "";
}

/**
 * Item efetivo por id: com ids repetidos vale o maior `updated` (empate: a linha
 * mais abaixo). Devolve o índice da linha vencedora.
 */
export function winners(lines: Line[]): Map<string, number> {
  const win = new Map<string, number>();
  lines.forEach((l, i) => {
    if (!l.item) return;
    const prev = win.get(l.item.id);
    if (prev === undefined || l.item.updated >= (lines[prev].item as Item).updated) win.set(l.item.id, i);
  });
  return win;
}
