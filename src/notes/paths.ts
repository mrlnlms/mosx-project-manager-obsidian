// Caminho da nota de um item (SPEC §7). Puro.
import type { Item } from "../model/types";

export interface NoteFolders {
  projectFolder: string;
  meetingFolder: string;
  taskFolder: string;
}

const INVALID = /[\\/:*?"<>|#^[\]]/g;

export function sanitizeFileName(s: string): string {
  return s.replace(INVALID, " ").replace(/\s+/g, " ").trim() || "Sem título";
}

export function folderFor(item: Item, f: NoteFolders): string {
  if (item.type === "project") return f.projectFolder;
  if (item.type === "meeting") return f.meetingFolder;
  return f.taskFolder;
}

/** Caminho sem sufixo de desempate. */
export function baseNotePath(item: Item, f: NoteFolders): string {
  const day = item.type === "meeting" && item.start ? `${item.start.slice(0, 10)} ` : "";
  const name = sanitizeFileName(`${day}${item.title}`);
  const folder = folderFor(item, f).replace(/\/+$/, "");
  return folder ? `${folder}/${name}.md` : `${name}.md`;
}

/** Acrescenta " (2)", " (3)"… até achar um caminho livre. */
export function uniqueNotePath(base: string, exists: (path: string) => boolean): string {
  if (!exists(base)) return base;
  const stem = base.replace(/\.md$/, "");
  for (let n = 2; ; n++) {
    const p = `${stem} (${n}).md`;
    if (!exists(p)) return p;
  }
}
