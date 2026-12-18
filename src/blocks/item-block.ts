// Bloco `item`: painel de propriedades da nota (SPEC §6.3).
import { setIcon } from "obsidian";
import type { Item, ItemType } from "../model/types";
import { noteFile } from "../notes/promote";
import { addChild, openNote } from "../ui/actions";
import { renderItemFields } from "../ui/fields";
import { LiveBlock, noteItemId } from "./items-block";

export class ItemBlock extends LiveBlock {
  protected draw(el: HTMLElement): void {
    const id = noteItemId(this.plugin, this.sourcePath, this.ctxFrontmatter);
    if (!id) {
      this.error("Esta nota não tem item_id no frontmatter.");
      return;
    }
    const store = this.plugin.store;
    const item = store.get(id);
    if (!item) {
      this.error(`O item "${id}" não existe na base (excluído ou id errado).`);
      return;
    }
    el.addClass("wi-item-panel");

    // breadcrumb
    const crumbs = el.createDiv({ cls: "wi-crumbs" });
    const path = store.index.pathOf(item.id);
    for (const a of path.ancestors) {
      this.crumb(crumbs, a);
      crumbs.createSpan({ cls: "wi-crumb-sep", text: "/" });
    }
    crumbs.createSpan({ cls: "wi-crumb wi-crumb-self", text: item.title });
    if (path.orphan) crumbs.createSpan({ cls: "wi-orphan", text: " ⚠ pai ausente" });

    renderItemFields(el, item, this.plugin);

    const actions = el.createDiv({ cls: "wi-item-actions" });
    const parent = item.parent_id ? store.get(item.parent_id) : undefined;
    if (parent) {
      const b = actions.createEl("button", { cls: "wi-open-parent" });
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), "arrow-up");
      b.createSpan({ text: parent.note ? `Abrir pai: ${parent.title}` : `Pai: ${parent.title} (criar nota)` });
      b.addEventListener("click", () => void openNote(this.plugin, parent));
    }
    // Atividade só pode nascer dentro de projeto e "+ Novo item" cria tarefa (SPEC §6.1): o painel é o caminho.
    const kinds: [ItemType, string][] = item.type === "project" ? [["activity", "Atividade"], ["task", "Tarefa"]] : [["task", "Tarefa"]];
    for (const [type, label] of kinds) {
      const b = actions.createEl("button", { cls: "wi-add-child-btn" });
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), "plus");
      b.createSpan({ text: label });
      b.addEventListener("click", () => addChild(this.plugin, item, type));
    }
  }

  private crumb(parent: HTMLElement, a: Item): void {
    if (a.note && noteFile(this.plugin, a)) {
      const link = parent.createEl("a", { cls: "wi-crumb internal-link", text: a.title, href: a.note });
      link.addEventListener("click", (e) => {
        e.preventDefault();
        void openNote(this.plugin, a);
      });
    } else parent.createSpan({ cls: "wi-crumb", text: a.title });
  }
}
