import { describe, expect, it } from "vitest";
// @ts-expect-error script sem tipos
import { demoItems } from "../scripts/demo.mjs";
import { ItemIndex } from "../src/model/tree";
import { ITEM_TYPES, STATUSES, type Item } from "../src/model/types";
import { fieldErrors, parseItem } from "../src/model/validate";

function demo(day: Date): Item[] {
  return demoItems(day).items.map((raw: unknown) => {
    const item = parseItem(raw);
    if (typeof item === "string") throw new Error(item);
    return item;
  });
}

describe("dados de demonstração", () => {
  it("respeitam as regras do plugin em qualquer dia da semana", () => {
    for (let d = 26; d <= 32; d++) {
      const items = demo(new Date(2026, 11, d));
      const index = new ItemIndex(items);
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
      for (const i of items) {
        expect(fieldErrors(i), i.title).toEqual([]);
        expect(index.canAttach(i.type, i.parent_id), i.title).toEqual({ ok: true });
        const others = i.depends_on;
        for (const on of others) {
          i.depends_on = others.filter((x) => x !== on);
          expect(index.canDepend(i.id, on), `${i.title} → ${on}`).toEqual({ ok: true });
        }
        i.depends_on = others;
      }
    }
  });
  it("têm todos os tipos e status", () => {
    const items = demo(new Date(2026, 11, 29));
    expect(new Set(items.map((i) => i.type))).toEqual(new Set(ITEM_TYPES));
    expect(new Set(items.map((i) => i.status))).toEqual(new Set(STATUSES));
  });
});
