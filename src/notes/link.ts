// Vincular e desvincular uma nota de um projeto criado no plugin.
import { FuzzySuggestModal, Notice, TFile } from "obsidian";
import type WorkItemsPlugin from "../main";
import type { Frontmatter } from "../model/project";
import type { Item } from "../model/types";
import { ChoiceModal, fold } from "../ui/modals";
import { sanitizeFileName } from "./paths";
import { confirmManageNote, ensureItemsBlock, linkedItem, manageNote, saveOpenEditors, syncNote } from "./project-notes";
import { createNote } from "./promote";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * "Gerenciar" numa nota. Se já existe projeto sem nota com o mesmo nome, pergunta se é ele,
 * para não nascer um segundo projeto igual. `confirm`: pede confirmação quando não há pergunta.
 */
export async function startManaging(plugin: WorkItemsPlugin, file: TFile, confirm: boolean): Promise<void> {
  await plugin.ready;
  const { index } = plugin.store;
  const name = fold(file.basename);
  const same = linkedItem(plugin, file)
    ? []
    : index.all().filter((i) => i.type === "project" && !i.note && fold(sanitizeFileName(i.title)) === name);
  if (!same.length) {
    if (confirm) confirmManageNote(plugin, file);
    else await manageNote(plugin, file);
    return;
  }
  const count = (i: Item) => {
    const n = index.subtree(i.id).length;
    return n === 0 ? "sem itens" : n === 1 ? "1 item" : `${n} itens`;
  };
  new ChoiceModal(
    plugin.app,
    "Gerenciar como projeto",
    `Já existe ${same.length === 1 ? "um projeto sem nota" : "mais de um projeto sem nota"} chamado "${file.basename}". Esta nota é dele?`,
    [
      ...same.map((i) => ({ text: `Vincular ao existente (${count(i)})`, run: () => void linkNote(plugin, i, file) })),
      { text: "Criar projeto novo", run: () => void manageNote(plugin, file) },
    ],
  ).open();
}

/** Escolhe a nota do projeto: criar uma nova ou uma existente que ainda não esteja ligada a nada. */
export function pickNote(plugin: WorkItemsPlugin, item: Item): void {
  new NotePicker(plugin, item).open();
}

class NotePicker extends FuzzySuggestModal<TFile | null> {
  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly item: Item,
  ) {
    super(plugin.app);
    this.setPlaceholder(`Nota para "${item.title}"…`);
  }

  getItems(): (TFile | null)[] {
    const free = this.plugin.app.vault.getMarkdownFiles().filter((f) => !linkedItem(this.plugin, f));
    return [null, ...free.sort((a, b) => b.stat.mtime - a.stat.mtime)];
  }
  getItemText(file: TFile | null): string {
    return file ? file.path.replace(/\.md$/, "") : `+ Criar nota nova: ${this.item.title}`;
  }
  onChooseItem(file: TFile | null): void {
    if (file) void linkNote(this.plugin, this.item, file);
    else void createNote(this.plugin, this.item);
  }
}

/** A nota passa a guardar os dados do projeto. O texto e o nome dela não mudam. */
export async function linkNote(plugin: WorkItemsPlugin, item: Item, file: TFile): Promise<void> {
  try {
    await saveOpenEditors(plugin, file);
    await plugin.store.moveProjectToNote(item.id, file.path);
    // relê a nota: o que já existia nela e o projeto não tinha passa a valer
    let fm: Frontmatter = {};
    await plugin.app.fileManager.processFrontMatter(file, (cur: Frontmatter) => {
      fm = { ...cur };
    });
    syncNote(plugin, file, fm);
    await ensureItemsBlock(plugin, file);
    new Notice(`"${item.title}" vinculado à nota "${file.basename}".`);
  } catch (e) {
    console.error("[work-items]", e);
    new Notice(`Não foi possível vincular a nota: ${errorText(e)}`);
  }
}

export async function unlinkNote(plugin: WorkItemsPlugin, item: Item): Promise<void> {
  const file = item.note ? plugin.app.vault.getFileByPath(item.note) : null;
  try {
    if (file) await saveOpenEditors(plugin, file);
    plugin.store.unlinkProjectNote(item.id);
    await plugin.store.flush();
    new Notice(`"${item.title}" continua no plugin com os itens. A nota ficou no vault, sem vínculo.`);
  } catch (e) {
    new Notice(errorText(e));
  }
}
