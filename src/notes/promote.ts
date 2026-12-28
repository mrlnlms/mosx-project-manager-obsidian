// Promover item a nota e resolver a nota de um item (SPEC §7).
import { Notice, TFile, normalizePath } from "obsidian";
import type { Item } from "../model/types";
import type WorkItemsPlugin from "../main";
import { baseNotePath, uniqueNotePath } from "./paths";
import { noteTemplate } from "./templates";

/** Arquivo cujo frontmatter tem item_id = id. */
export function findNoteByItemId(plugin: WorkItemsPlugin, id: string): TFile | null {
  const { metadataCache, vault } = plugin.app;
  for (const f of vault.getMarkdownFiles()) {
    if (metadataCache.getFileCache(f)?.frontmatter?.item_id === id) return f;
  }
  return null;
}

/** Arquivo da nota, se existir no caminho gravado. */
export function noteFile(plugin: WorkItemsPlugin, item: Item): TFile | null {
  return item.note ? plugin.app.vault.getFileByPath(item.note) : null;
}

/**
 * Resolve a nota de um item: caminho gravado; se sumiu, procura pelo item_id no
 * frontmatter e corrige `note`; se não achar, limpa `note` (item volta a "sem nota").
 */
export function resolveNote(plugin: WorkItemsPlugin, item: Item): TFile | null {
  const direct = noteFile(plugin, item);
  if (direct) return direct;
  if (!item.note) return null;
  const found = findNoteByItemId(plugin, item.id);
  try {
    plugin.store.update(item.id, { note: found ? found.path : null });
  } catch (e) {
    console.error("[work-items]", e);
  }
  return found;
}

export async function ensureFolder(plugin: WorkItemsPlugin, path: string): Promise<void> {
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  if (dir && !plugin.app.vault.getFolderByPath(dir)) await plugin.app.vault.createFolder(dir);
}

/** Cria a nota com o template do tipo, grava `note` e abre. */
export async function createNote(plugin: WorkItemsPlugin, item: Item, open = true): Promise<TFile | null> {
  const existing = noteFile(plugin, item);
  if (existing) {
    if (open) await plugin.app.workspace.getLeaf(false).openFile(existing);
    return existing;
  }
  if (item.type === "project") {
    // com nota, os dados do projeto passam a viver nela
    try {
      await plugin.store.moveProjectToNote(item.id);
    } catch (e) {
      new Notice(`Não foi possível criar a nota: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
    const file = plugin.app.vault.getMarkdownFiles().find((f) => f.path === plugin.store.noteOf(item));
    if (file && open) await plugin.app.workspace.getLeaf(false).openFile(file);
    return file ?? null;
  }
  const { vault } = plugin.app;
  const base = normalizePath(baseNotePath(item, plugin.settings));
  const path = uniqueNotePath(base, (p) => vault.getAbstractFileByPath(p) !== null);
  try {
    await ensureFolder(plugin, path);
    const file = await vault.create(path, noteTemplate(item.type, item.id));
    plugin.store.update(item.id, { note: file.path });
    if (open) await plugin.app.workspace.getLeaf(false).openFile(file);
    return file;
  } catch (e) {
    new Notice(`Não foi possível criar a nota: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Mantém `note` em dia quando a nota é renomeada ou movida. */
export function onNoteRenamed(plugin: WorkItemsPlugin, file: TFile, oldPath: string): void {
  plugin.store.renameProjectNote(oldPath, file.path, file.basename);
  for (const it of plugin.store.index.all()) {
    if (it.note === oldPath && !plugin.store.isNoteProject(it.id)) {
      try {
        plugin.store.update(it.id, { note: file.path });
      } catch (e) {
        console.error("[work-items]", e);
      }
    }
  }
}
