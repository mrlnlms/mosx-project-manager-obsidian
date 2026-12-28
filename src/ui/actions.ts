// Ações de item disparadas pelas views e comandos.
import { Notice, setIcon } from "obsidian";
import type { Item, ItemType } from "../model/types";
import type WorkItemsPlugin from "../main";
import { createNote, resolveNote } from "../notes/promote";
import { TYPE_LABEL } from "../views/shared";
import { ConfirmModal, ItemSuggestModal, PromptModal, moveChoices } from "./modals";

/** Tipo da view do painel lateral de edição (views/item-panel.ts). */
export const ITEM_VIEW = "work-items-item";

/** Mostra o item no painel lateral, reaproveitando o que já estiver aberto. */
export async function editItem(plugin: WorkItemsPlugin, item: Item): Promise<void> {
  const { workspace } = plugin.app;
  const leaf = workspace.getLeavesOfType(ITEM_VIEW)[0] ?? workspace.getRightLeaf(false);
  if (!leaf) return;
  await leaf.setViewState({ type: ITEM_VIEW, state: { item: item.id } });
  await workspace.revealLeaf(leaf);
}

/** Abre a nota do item. Se o arquivo sumiu e não foi achado pelo item_id, oferece criar de novo. */
export async function openNote(plugin: WorkItemsPlugin, item: Item): Promise<void> {
  const file = resolveNote(plugin, item);
  if (file) {
    await plugin.app.workspace.getLeaf(false).openFile(file);
    return;
  }
  offerCreateNote(plugin, item, item.note ? `A nota de "${item.title}" não foi encontrada.` : `"${item.title}" não tem nota.`);
}

export function offerCreateNote(plugin: WorkItemsPlugin, item: Item, message: string): void {
  new ConfirmModal(plugin.app, "Criar nota", `${message}\nCriar uma nota para este item agora?`, "Criar nota", () => {
    const cur = plugin.store.get(item.id);
    if (cur) void createNote(plugin, cur);
  }, false).open();
}

export function addChild(plugin: WorkItemsPlugin, parent: Item, type: ItemType): void {
  new PromptModal(plugin.app, `Nova ${TYPE_LABEL[type].toLowerCase()} em "${parent.title}"`, "Título", (title) => {
    try {
      plugin.store.create({ type, title, parent_id: parent.id });
    } catch (e) {
      new Notice(e instanceof Error ? e.message : String(e));
    }
  }).open();
}

/**
 * Botões "+ Atividade" (só em projeto) e "+ Tarefa": painel do bloco `item` e painel lateral.
 * Atividade só nasce dentro de projeto e "+ Adicionar" só a oferece com um projeto como raiz: estes são o caminho direto.
 */
export function addChildButtons(parent: HTMLElement, plugin: WorkItemsPlugin, item: Item): void {
  const kinds: [ItemType, string][] = item.type === "project" ? [["activity", "Atividade"], ["task", "Tarefa"]] : [["task", "Tarefa"]];
  for (const [type, label] of kinds) {
    const b = parent.createEl("button", { cls: "wi-add-child-btn" });
    setIcon(b.createSpan({ cls: "wi-btn-icon" }), "plus");
    b.createSpan({ text: label });
    b.addEventListener("click", () => addChild(plugin, item, type));
  }
}

/** Arquivar não exclui nada: tira o projeto e os itens dele das views. */
export function setArchived(plugin: WorkItemsPlugin, project: Item, archived: boolean): void {
  try {
    plugin.store.update(project.id, { archived });
    new Notice(archived ? `"${project.title}" foi arquivado com os itens.` : `"${project.title}" foi desarquivado.`);
  } catch (e) {
    new Notice(e instanceof Error ? e.message : String(e));
  }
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
  const isProject = plugin.store.isNoteProject(item.id);
  if (isProject) lines.push("A nota continua no vault, com o texto e as propriedades.");
  if (item.type === "project") lines.push("Para só tirar da lista de abertos, mude o status para Pausado ou Cancelado.");
  if (withNotes && !isProject)
    lines.push(
      withNotes === 1
        ? "1 item tem nota ligada. A nota não será apagada: continua no vault."
        : `${withNotes} itens têm nota ligada. As notas não serão apagadas: continuam no vault.`,
    );
  new ConfirmModal(plugin.app, item.type === "project" ? "Excluir projeto e itens" : "Excluir item", lines.join("\n"), "Excluir", () => {
    try {
      const removed = plugin.store.remove(item.id);
      const text = createFragment((f) => {
        f.createDiv({ text: removed.length === 1 ? `"${item.title}" excluído.` : `"${item.title}" e ${removed.length - 1} dentro dele excluídos.` });
        const undo = f.createEl("button", { text: "Desfazer", cls: "wi-undo" });
        undo.addEventListener("click", () => {
          plugin.store.restore(removed);
          notice.hide();
        });
      });
      const notice = new Notice(text, 15000);
    } catch (e) {
      new Notice(e instanceof Error ? e.message : String(e));
    }
  }).open();
}

/** Escolhe um pré-requisito para `item` (só os permitidos por canDepend). */
export function pickDependency(plugin: WorkItemsPlugin, item: Item, onDone?: () => void): void {
  const index = plugin.store.index;
  new ItemSuggestModal(
    plugin.app,
    () =>
      index
        .all()
        .filter((c) => index.canDepend(item.id, c.id).ok)
        .map((c) => ({ item: c, label: index.pathOf(c.id).text })),
    `"${item.title}" depende de…`,
    (choice) => {
      if (!choice.item) return;
      try {
        plugin.store.addDependency(item.id, choice.item.id);
        onDone?.();
      } catch (e) {
        new Notice(e instanceof Error ? e.message : String(e));
      }
    },
  ).open();
}
