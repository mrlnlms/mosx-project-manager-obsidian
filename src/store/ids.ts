// Ids novos (SPEC §4): <prefixo>-<slug até 28>-<4 base36>. Puro.
import type { ItemType } from "../model/types";

const PREFIX: Record<ItemType, string> = { project: "prj", activity: "act", meeting: "mtg", task: "tsk" };

export function slugify(title: string, max = 28): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

function rand4(random: () => number): string {
  let s = "";
  for (let i = 0; i < 4; i++) s += Math.floor(random() * 36).toString(36);
  return s;
}

export function newId(
  type: ItemType,
  title: string,
  taken: (id: string) => boolean,
  random: () => number = Math.random,
): string {
  const slug = slugify(title) || "item";
  for (;;) {
    const id = `${PREFIX[type]}-${slug}-${rand4(random)}`;
    if (!taken(id)) return id;
  }
}
