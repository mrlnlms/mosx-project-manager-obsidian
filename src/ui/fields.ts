// Campos editáveis de um item (título, status, início, fim, tags): bloco `item` e modal rápido.
import { STATUSES, type Item } from "../model/types";
import type { Store } from "../store/store";
import { STATUS_LABEL, TYPE_LABEL, guard, typeIcon } from "../views/shared";

export function renderItemFields(parent: HTMLElement, item: Item, store: Store): void {
  const grid = parent.createDiv({ cls: "wi-props" });
  const row = (label: string) => {
    grid.createDiv({ cls: "wi-prop-label", text: label });
    return grid.createDiv({ cls: "wi-prop-value" });
  };
  /** Valor atual no store (o modal continua aberto entre edições). */
  const cur = () => store.get(item.id) ?? item;

  const typeCell = row("Tipo");
  typeIcon(typeCell, item.type);
  typeCell.createSpan({ text: ` ${TYPE_LABEL[item.type]}` });

  const title = row("Título").createEl("input", { type: "text", cls: "wi-cell-input", value: item.title });
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) title.blur();
    else if (e.key === "Escape") {
      e.stopPropagation();
      title.value = cur().title;
      title.blur();
    }
  });
  title.addEventListener("change", () => {
    const v = title.value.trim();
    if (v !== cur().title && !guard(() => store.update(item.id, { title: v }))) title.value = cur().title;
  });

  const sel = row("Status").createEl("select", { cls: "wi-cell-input dropdown wi-status-select" });
  for (const s of STATUSES) sel.createEl("option", { value: s, text: STATUS_LABEL[s] });
  sel.value = item.status;
  sel.addEventListener("change", () => {
    if (!guard(() => store.update(item.id, { status: sel.value as Item["status"] }))) sel.value = cur().status;
  });

  for (const [field, label] of [["start", "Início"], ["end", "Fim"]] as const) {
    const input = row(label).createEl("input", {
      type: item.type === "meeting" ? "datetime-local" : "date",
      cls: "wi-cell-input wi-date-input",
    });
    input.value = item[field] ?? "";
    input.addEventListener("change", () => {
      const v = input.value || null;
      if (v !== cur()[field] && !guard(() => store.update(item.id, { [field]: v }))) input.value = cur()[field] ?? "";
    });
  }

  const tags = row("Tags").createEl("input", {
    type: "text",
    cls: "wi-cell-input",
    value: item.tags.join(", "),
    attr: { placeholder: "separadas por vírgula" },
  });
  tags.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) tags.blur();
  });
  tags.addEventListener("change", () => {
    const list = tags.value
      .split(",")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);
    if (list.join(", ") !== cur().tags.join(", ") && !guard(() => store.update(item.id, { tags: list })))
      tags.value = cur().tags.join(", ");
  });
}
