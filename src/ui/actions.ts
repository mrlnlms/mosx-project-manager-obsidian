// Ações de item disparadas pelas views e comandos.
import { Notice, setIcon } from "obsidian";
import type { Item, ItemType } from "../model/types";
import type WorkItemsPlugin from "../main";
import { createNote, resolveNote } from "../notes/promote";
import { TYPE_LABEL, guard } from "../views/shared";
import { ConfirmModal, ItemSuggestModal, PromptModal, moveChoices } from "./modals";

/** Tipo da view do painel lateral de edição (views/item-panel.ts). */
export const ITEM_VIEW = "work-items-item";

/** Abre a página do item: no hub, se o clique foi nele e essa for a escolha nas configurações; senão, no painel lateral. */
export function editItem(plugin: WorkItemsPlugin, item: Item): Promise<void> {
  return plugin.activeHub()?.openItem(item.id) ?? openSide(plugin, item.id);
}

/** Painel lateral num item; null: na árvore de `project` ou, sem ele, na tela inicial, com os projetos. */
export async function openSide(plugin: WorkItemsPlugin, id: string | null, project: string | null = null): Promise<void> {
  const { workspace } = plugin.app;
  const leaf = workspace.getLeavesOfType(ITEM_VIEW)[0] ?? workspace.getRightLeaf(false);
  if (!leaf) return;
  await leaf.setViewState({ type: ITEM_VIEW, state: { item: id, project } });
  plugin.panelWidth.sync(leaf);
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
 * Botões "+ Atividade" (só em projeto) e "+ Tarefa", no bloco `item`. Na página do item, quem cria são as visualizações.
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

export function moveItem(plugin: WorkItemsPlugin, ...items: Item[]): void {
  const choices = moveChoices(plugin.store.index, items.map((i) => i.id));
  if (!choices.length) {
    new Notice("Não há um lugar que sirva para todos os itens selecionados.");
    return;
  }
  new ItemSuggestModal(
    plugin.app,
    () => choices,
    items.length === 1 ? `Mover "${items[0].title}" para…` : `Mover ${items.length} itens para…`,
    (choice) => {
      try {
        const parent = choice.item?.id ?? null;
        for (const i of items) if (i.parent_id !== parent) plugin.store.move(i.id, parent);
      } catch (e) {
        new Notice(e instanceof Error ? e.message : String(e));
      }
    },
  ).open();
}

/** Exclusão em lote: um item dentro de outro da lista já vai junto com ele. */
export function confirmDeleteMany(plugin: WorkItemsPlugin, items: Item[]): void {
  if (items.length === 1) {
    confirmDelete(plugin, items[0]);
    return;
  }
  const { index } = plugin.store;
  const all = items.flatMap((i) => index.subtree(i.id, { includeSelf: true }));
  const inside = all.length - items.length;
  const lines = [`Excluir ${items.length} itens${inside ? ` e ${inside} dentro deles` : ""}?`];
  if (all.some((i) => i.note)) lines.push("As notas ligadas não serão apagadas: continuam no vault.");
  new ConfirmModal(plugin.app, "Excluir itens", lines.join("\n"), "Excluir", () => removeWithUndo(plugin, items, () => `${all.length} itens excluídos.`)).open();
}

/** Exclui e mostra o aviso com "Desfazer". */
function removeWithUndo(plugin: WorkItemsPlugin, items: Item[], message: (removed: Item[]) => string): void {
  const removed: Item[] = [];
  try {
    for (const i of items) removed.push(...plugin.store.remove(i.id));
  } catch (e) {
    new Notice(e instanceof Error ? e.message : String(e));
  }
  if (removed.length) undoNotice(plugin, message(removed));
}

/** Aviso com o botão "Desfazer", que volta a ação que acabou de ser feita, mesmo com outras depois dela. */
export function undoNotice({ store }: WorkItemsPlugin, message: string): void {
  const step = store.lastStep;
  const text = createFragment((f) => {
    f.createDiv({ text: message });
    const undo = f.createEl("button", { text: "Desfazer", cls: "wi-undo" });
    undo.addEventListener("click", () => {
      if (step) guard(() => store.undo(step));
      notice.hide();
    });
  });
  const notice = new Notice(text, 15000);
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
  new ConfirmModal(plugin.app, item.type === "project" ? "Excluir projeto e itens" : "Excluir item", lines.join("\n"), "Excluir", () =>
    removeWithUndo(plugin, [item], (removed) =>
      removed.length === 1 ? `"${item.title}" excluído.` : `"${item.title}" e ${removed.length - 1} dentro dele excluídos.`,
    ),
  ).open();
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
