import { readFileSync } from "node:fs";
import { MemoryStorage } from "../src/store/storage";
import { Store } from "../src/store/store";

export const SAMPLE = readFileSync(new URL("../samples/items.jsonl", import.meta.url), "utf8");
export const PATH = "dados/items.jsonl";
export const TODAY = "2026-12-18";

export async function makeStore(text = SAMPLE, warn: (m: string) => void = () => {}, now = () => new Date(2026, 11, 18, 15, 30, 0), finished?: () => ReadonlySet<string>) {
  const storage = new MemoryStorage();
  await storage.write(PATH, text);
  let seed = 1;
  const store = new Store(storage, {
    path: PATH,
    now,
    random: () => ((seed = (seed * 16807) % 2147483647) / 2147483647),
    warn,
    finished,
  });
  await store.load();
  return { storage, store };
}

export function fileLines(storage: MemoryStorage): string[] {
  return (storage.files.get(PATH)?.data ?? "").split("\n");
}
