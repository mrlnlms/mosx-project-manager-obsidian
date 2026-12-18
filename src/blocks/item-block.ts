// Bloco `item`: painel de propriedades da nota (SPEC §6.3).
import { setIcon } from "obsidian";
import { STATUSES, type Item } from "../model/types";
import { noteFile } from "../notes/promote";
import { openNote } from "../ui/actions";
import { STATUS_LABEL, TYPE_LABEL, guard, typeIcon } from "../views/shared";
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

    const grid = el.createDiv({ cls: "wi-props" });
    const row = (label: string) => {
      grid.createDiv({ cls: "wi-prop-label", text: label });
      return grid.createDiv({ cls: "wi-prop-value" });
    };

    const typeCell = row("Tipo");
    typeIcon(typeCell, item.type);
    typeCell.createSpan({ text: ` ${TYPE_LABEL[item.type]}` });

    const title = row("Título").createEl("input", { type: "text", cls: "wi-cell-input", value: item.title });
    title.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) title.blur();
      else if (e.key === "Escape") {
        title.value = item.title;
        title.blur();
      }
    });
    title.addEventListener("change", () => {
      const v = title.value.trim();
      if (v !== item.title && !guard(() => store.update(item.id, { title: v }))) title.value = item.title;
    });

    const sel = row("Status").createEl("select", { cls: "wi-cell-input dropdown wi-status-select" });
    for (const s of STATUSES) sel.createEl("option", { value: s, text: STATUS_LABEL[s] });
    sel.value = item.status;
    sel.addEventListener("change", () => {
      if (!guard(() => store.update(item.id, { status: sel.value as Item["status"] }))) sel.value = item.status;
    });

    for (const [field, label] of [["start", "Início"], ["end", "Fim"]] as const) {
      const input = row(label).createEl("input", {
        type: item.type === "meeting" ? "datetime-local" : "date",
        cls: "wi-cell-input wi-date-input",
      });
      input.value = item[field] ?? "";
      input.addEventListener("change", () => {
        const v = input.value || null;
        if (v !== item[field] && !guard(() => store.update(item.id, { [field]: v }))) input.value = item[field] ?? "";
      });
    }

    const tagsText = item.tags.join(", ");
    const tags = row("Tags").createEl("input", { type: "text", cls: "wi-cell-input", value: tagsText, attr: { placeholder: "separadas por vírgula" } });
    tags.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) tags.blur();
    });
    tags.addEventListener("change", () => {
      const list = tags.value
        .split(",")
        .map((t) => t.trim().replace(/^#/, ""))
        .filter(Boolean);
      if (list.join(", ") !== tagsText && !guard(() => store.update(item.id, { tags: list }))) tags.value = tagsText;
    });

    const parent = item.parent_id ? store.get(item.parent_id) : undefined;
    if (parent) {
      const actions = el.createDiv({ cls: "wi-item-actions" });
      const b = actions.createEl("button", { cls: "wi-open-parent" });
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), "arrow-up");
      b.createSpan({ text: parent.note ? `Abrir pai: ${parent.title}` : `Pai: ${parent.title} (criar nota)` });
      b.addEventListener("click", () => void openNote(this.plugin, parent));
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
