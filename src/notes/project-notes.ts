// Projetos em notas: leitura pelo cache de metadados e gravação pelo fileManager.
import { MarkdownView, Notice, TFile, normalizePath } from "obsidian";
import type WorkItemsPlugin from "../main";
import { formatDate, formatStamp } from "../model/dates";
import { adoptFrontmatter, noteTitle, projectFromFrontmatter, writeProjectFields, type Frontmatter } from "../model/project";
import type { Item } from "../model/types";
import type { ProjectNotes } from "../store/projects";
import { setArchived } from "../ui/actions";
import { ConfirmModal } from "../ui/modals";
import { baseNotePath, sanitizeFileName, uniqueNotePath } from "./paths";
import { ensureFolder } from "./promote";
import { noteTemplate, projectItemsSection } from "./templates";

export class VaultProjectNotes implements ProjectNotes {
  constructor(private readonly plugin: WorkItemsPlugin) {}

  async save(item: Item, base: Item | null): Promise<string> {
    const { vault, fileManager } = this.plugin.app;
    const taken = (p: string) => vault.getAbstractFileByPath(p) !== null;
    let file = item.note ? vault.getFileByPath(item.note) : null;
    if (!file) {
      if (base) throw new Error("a nota do projeto não foi encontrada.");
      const path = uniqueNotePath(normalizePath(baseNotePath(item, this.plugin.settings)), taken);
      await ensureFolder(this.plugin, path);
      file = await vault.create(path, noteTemplate("project", item.id));
    }
    const name = sanitizeFileName(item.title);
    if ((!base || base.title !== item.title) && noteTitle(file.path) !== name) {
      const dir = file.parent && !file.parent.isRoot() ? `${file.parent.path}/` : "";
      const wanted = `${dir}${name}.md`;
      if (base && taken(wanted)) throw new Error(`já existe uma nota chamada "${name}" nessa pasta.`);
      await fileManager.renameFile(file, uniqueNotePath(wanted, taken));
    }
    await fileManager.processFrontMatter(file, (fm: Frontmatter) => writeProjectFields(fm, item, base));
    return file.path;
  }

  async release(item: Item, newId: string | null): Promise<void> {
    const file = item.note ? this.plugin.app.vault.getFileByPath(item.note) : null;
    if (!file) return;
    await this.plugin.app.fileManager.processFrontMatter(file, (fm: Frontmatter) => {
      if (newId) fm.item_id = newId;
      else delete fm.item_id;
    });
  }
}

/** Leva ao store o estado atual de uma nota (projeto ou não). */
export function syncNote(plugin: WorkItemsPlugin, file: TFile, frontmatter?: Frontmatter): void {
  const fm = frontmatter ?? plugin.app.metadataCache.getFileCache(file)?.frontmatter;
  const item = projectFromFrontmatter(fm, {
    path: file.path,
    created: formatStamp(new Date(file.stat.ctime)),
    updated: formatStamp(new Date(file.stat.mtime)),
  });
  if (plugin.store.syncProjectNote(file.path, item) === "duplicate" && item && !plugin.duplicatesWarned.has(file.path)) {
    plugin.duplicatesWarned.add(file.path);
    const first = plugin.store.get(item.id);
    new Notice(
      `"${item.title}" tem o mesmo item_id de "${first?.note ?? item.id}" e não será gerenciada. Se for outro projeto, use "Gerenciar esta nota como projeto" nela.`,
      10000,
    );
  }
}

/** Lê todas as notas; em ids repetidos, a mais antiga fica valendo. */
export function scanNotes(plugin: WorkItemsPlugin): void {
  const files = plugin.app.vault.getMarkdownFiles().sort((a, b) => a.stat.ctime - b.stat.ctime);
  for (const f of files) if (plugin.app.metadataCache.getFileCache(f)?.frontmatter?.item_id) syncNote(plugin, f);
}

/** A nota já está ligada a um item (projeto, atividade, reunião ou tarefa)? Cópia de projeto não conta. */
export function linkedItem(plugin: WorkItemsPlugin, file: TFile): Item | null {
  const id: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter?.item_id;
  const item = typeof id === "string" ? plugin.store.get(id.trim()) : undefined;
  if (!item) return null;
  return plugin.store.isNoteProject(item.id) && item.note !== file.path ? null : item;
}

/** Grava o que ainda está só no editor antes de mexer no arquivo. */
export async function saveOpenEditors(plugin: WorkItemsPlugin, file: TFile): Promise<void> {
  for (const leaf of plugin.app.workspace.getLeavesOfType("markdown"))
    if (leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path) await leaf.view.save();
}

/** Acrescenta o bloco padrão no fim da nota, se ela não tiver nenhum bloco `items`. */
export async function ensureItemsBlock(plugin: WorkItemsPlugin, file: TFile): Promise<void> {
  await plugin.app.vault.process(file, (data) =>
    /^\s*(>\s*)*```items\b/m.test(data) ? data : `${data.trimEnd()}\n\n${projectItemsSection()}`,
  );
}

/**
 * Liga a gestão na nota: completa o frontmatter e, se ela não tiver um bloco `items`,
 * acrescenta um no fim. O texto da nota não muda.
 */
export async function manageNote(plugin: WorkItemsPlugin, file: TFile): Promise<void> {
  const { app, store } = plugin;
  await plugin.ready;
  const linked = linkedItem(plugin, file);
  if (linked?.archived) {
    setArchived(plugin, linked, false);
    return;
  }
  if (linked) {
    new Notice(`"${file.basename}" já está ligada a um item.`);
    return;
  }
  try {
    await saveOpenEditors(plugin, file);
    const id = store.newProjectId(file.basename);
    let written: Frontmatter = {};
    await app.fileManager.processFrontMatter(file, (fm: Frontmatter) => {
      adoptFrontmatter(fm, id, formatDate(new Date()));
      written = { ...fm };
    });
    // o bloco inserido já encontra o projeto, sem esperar o cache de metadados
    syncNote(plugin, file, written);
    await ensureItemsBlock(plugin, file);
    new Notice(`"${file.basename}" agora é um projeto.`);
  } catch (e) {
    console.error("[work-items]", e);
    new Notice(`Não foi possível gerenciar a nota: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function confirmManageNote(plugin: WorkItemsPlugin, file: TFile): void {
  if (linkedItem(plugin, file)?.archived) {
    void manageNote(plugin, file);
    return;
  }
  new ConfirmModal(
    plugin.app,
    "Gerenciar como projeto",
    `Ligar a gestão de projeto em "${file.basename}"?\nA nota ganha propriedades (status, categoria, início) e um bloco com as tarefas no fim. O texto não muda.`,
    "Gerenciar",
    () => void manageNote(plugin, file),
    false,
  ).open();
}

/** Passa para as notas os projetos que ainda são linhas do JSONL, com cópia do arquivo antes. */
export async function migrateProjects(plugin: WorkItemsPlugin): Promise<void> {
  const { store } = plugin;
  const { adapter } = plugin.app.vault;
  // projeto sem nota fica no JSONL de propósito: só passam os que já têm uma
  const olds = store.lineProjects().filter((p) => p.note);
  if (!olds.length) {
    new Notice("Nenhum projeto para passar: todos os que têm nota já guardam os dados nela.");
    return;
  }
  let done = 0;
  try {
    await store.flush();
    const backup = store.path.replace(/\.jsonl$/, `.antes-das-notas-${formatStamp(new Date()).replace(/:/g, "")}.jsonl`);
    await adapter.write(backup, await adapter.read(store.path));
    for (const p of olds) {
      await store.moveProjectToNote(p.id);
      done++;
    }
    new Notice(`${done} ${done === 1 ? "projeto passou" : "projetos passaram"} para as notas. Cópia do arquivo anterior: ${backup}`, 10000);
  } catch (e) {
    console.error("[work-items]", e);
    new Notice(`${done} de ${olds.length} projetos passaram; os demais continuam no JSONL: ${e instanceof Error ? e.message : String(e)}`, 10000);
  }
}
