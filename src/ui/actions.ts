// Ações de item disparadas pelas views e comandos.
import { Notice } from "obsidian";
import type { Item, ItemType } from "../model/types";
import type WorkItemsPlugin from "../main";
import { ConfirmModal, ItemSuggestModal, PromptModal, moveChoices } from "./modals";

export async function openNote(plugin: WorkItemsPlugin, item: Item): Promise<void> {
  const file = item.note ? plugin.app.vault.getFileByPath(item.note) : null;
  if (!file) {
    new Notice(`Nota não encontrada: ${item.note ?? "(sem nota)"}`);
    return;
  }
  const leaf = plugin.app.workspace.getLeaf(false);
  await leaf.openFile(file);
}

export function addChild(plugin: WorkItemsPlugin, parent: Item, type: ItemType): void {
  new PromptModal(plugin.app, `Novo filho de "${parent.title}"`, "Título", (title) => {
    try {
      plugin.store.create({ type, title, parent_id: parent.id });
    } catch (e) {
      new Notice(e instanceof Error ? e.message : String(e));
    }
  }).open();
}

export function moveItem(plugin: WorkItemsPlugin, item: Item): void {
  new ItemSuggestModal(
    plugin.app,
    () => moveChoices(plugin.store.index, item.id),
    `Mover "${item.title}" para…`,
    (choice) => {
      try {
        plugin.store.move(item.id, choice.item?.id ?? null);
      } catch (e) {
        new Notice(e instanceof Error ? e.message : String(e));
      }
    },
  ).open();
}

export function confirmDelete(plugin: WorkItemsPlugin, item: Item): void {
  const sub = plugin.store.index.subtree(item.id);
  const withNotes = [item, ...sub].filter((i) => i.note).length;
  const lines = [
    sub.length ? `Excluir "${item.title}" e ${sub.length} ${sub.length === 1 ? "subitem" : "subitens"}?` : `Excluir "${item.title}"?`,
  ];
  if (withNotes)
    lines.push(
      withNotes === 1
        ? "1 item tem nota ligada. A nota não será apagada: continua no vault."
        : `${withNotes} itens têm nota ligada. As notas não serão apagadas: continuam no vault.`,
    );
  new ConfirmModal(plugin.app, "Excluir item", lines.join("\n"), "Excluir", () => {
    try {
      plugin.store.remove(item.id);
    } catch (e) {
      new Notice(e instanceof Error ? e.message : String(e));
    }
  }).open();
}
