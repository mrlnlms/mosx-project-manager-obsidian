// Cmd+Z e Cmd+Shift+Z nas telas do plugin.
import { ItemView, Notice, Platform } from "obsidian";
import type WorkItemsPlugin from "../main";
import { describeStep } from "../store/history";
import { guard } from "../views/shared";

const OURS = ".wi-block, .wi-bases-table";

export function undoLast({ store }: WorkItemsPlugin, redo = false): void {
  guard(() => {
    const step = redo ? store.redo() : store.undo();
    new Notice(step ? `${redo ? "Refeito" : "Desfeito"}: ${describeStep(step)}` : `Nada para ${redo ? "refazer" : "desfazer"}.`, 2500);
  });
}

export function bindUndoKeys(plugin: WorkItemsPlugin): void {
  const { workspace } = plugin.app;
  const onKey = (e: KeyboardEvent) => {
    if (!(Platform.isMacOS ? e.metaKey : e.ctrlKey) || e.altKey || e.isComposing || e.defaultPrevented) return;
    const key = e.key.toLowerCase();
    const redo = (key === "z" && e.shiftKey) || (key === "y" && !Platform.isMacOS);
    if (key !== "z" && !redo) return;
    const target = e.target as HTMLElement;
    // num campo de texto, desfaz a digitação
    if (target.isContentEditable || target.matches("input:not([type=checkbox]), textarea") || target.doc.querySelector(".modal-container")) return;
    if (!target.closest(OURS)) {
      // apagada a barra marcada, o foco fica com a janela: vale a aba ativa
      const view = workspace.getActiveViewOfType(ItemView);
      if (!view || !(target === target.doc.body || view.containerEl.contains(target)) || !view.containerEl.querySelector(OURS)) return;
      // numa nota, fora do bloco, o desfazer é o do texto
      if (view.getViewType() === "markdown") return;
    }
    e.preventDefault();
    e.stopPropagation();
    undoLast(plugin, redo);
  };
  // antes da tabela nativa, que tem o dela
  plugin.registerDomEvent(document, "keydown", onKey, { capture: true });
  plugin.registerEvent(workspace.on("window-open", (_, win) => plugin.registerDomEvent(win.document, "keydown", onKey, { capture: true })));
}
