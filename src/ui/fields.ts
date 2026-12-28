// Campos editáveis de um item (título, status, início, fim, tags): bloco `item` e modal rápido.
import { setIcon } from "obsidian";
import { dependencyConflict } from "../model/calendar";
import { STATUSES, type Item } from "../model/types";
import type WorkItemsPlugin from "../main";
import { STATUS_LABEL, TYPE_LABEL, guard, typeIcon } from "../views/shared";
import { openNote, pickDependency } from "./actions";
import { noteTitle } from "../model/project";
import { pickNote, unlinkNote } from "../notes/link";
import { createNote } from "../notes/promote";

/** Chips dos pré-requisitos (× remove) e botão + para adicionar. Redesenha a si mesmo após mudar. */
export function renderDepends(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin): void {
  const box = parent.createDiv({ cls: "wi-deps" });
  const fill = () => {
    box.empty();
    const { store } = plugin;
    const cur = store.get(item.id) ?? item;
    for (const d of store.index.dependencies(cur.id)) {
      const chip = box.createSpan({ cls: `wi-dep-chip wi-status-${d.status}` });
      if (dependencyConflict(d, cur)) {
        chip.addClass("wi-dep-conflict");
        chip.setAttr("aria-label", `Começa antes de "${d.title}" terminar`);
      }
      chip.createSpan({ cls: "wi-dep-title", text: d.title });
      chip.title = store.index.pathOf(d.id).text;
      const x = chip.createEl("button", { cls: "wi-dep-remove clickable-icon", attr: { "aria-label": "Remover dependência" } });
      setIcon(x, "x");
      x.addEventListener("click", (e) => {
        e.stopPropagation();
        if (guard(() => store.removeDependency(cur.id, d.id))) fill();
      });
    }
    const add = box.createEl("button", { cls: "wi-icon-btn clickable-icon wi-dep-add", attr: { "aria-label": "Adicionar dependência" } });
    setIcon(add, "plus");
    add.addEventListener("click", (e) => {
      e.stopPropagation();
      pickDependency(plugin, cur, fill);
    });
  };
  fill();
}

/** Nota do item: link (projeto pode desvincular) ou, sem nota, só um ícone para criar ou vincular. */
export function renderNoteLink(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin): void {
  const box = parent.createDiv({ cls: "wi-note-cell" });
  if (!item.note) {
    const project = item.type === "project";
    const b = box.createEl("button", {
      cls: "wi-icon-btn clickable-icon wi-note-create",
      attr: { "aria-label": project ? "Vincular ou criar nota" : "Criar nota" },
    });
    setIcon(b, "file-plus");
    b.addEventListener("click", () => {
      if (project) pickNote(plugin, item);
      else void createNote(plugin, item);
    });
    return;
  }
  const a = box.createEl("a", { cls: "wi-note-link", text: noteTitle(item.note) });
  a.addEventListener("click", (e) => {
    e.preventDefault();
    void openNote(plugin, item);
  });
  if (item.type !== "project") return;
  const x = box.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": "Desvincular nota" } });
  setIcon(x, "unlink");
  x.addEventListener("click", () => void unlinkNote(plugin, item));
}

/** Categoria do projeto: texto livre, com as já usadas como sugestão. */
export function renderCategory(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin): void {
  const { store } = plugin;
  const input = parent.createEl("input", { type: "text", cls: "wi-cell-input", value: item.category ?? "", attr: { placeholder: "—" } });
  const used = store.index.all().map((i) => i.category).filter((c): c is string => !!c);
  const list = parent.createEl("datalist");
  list.id = `wi-cat-${Math.random().toString(36).slice(2)}`;
  for (const c of new Set(["projeto", "iniciativa", ...used])) list.createEl("option", { value: c });
  input.setAttr("list", list.id);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) input.blur();
  });
  input.addEventListener("change", () => {
    const v = input.value.trim() || null;
    const cur = store.get(item.id)?.category ?? null;
    if (v !== cur && !guard(() => store.update(item.id, { category: v }))) input.value = cur ?? "";
  });
}

export function renderItemFields(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin): void {
  const store = plugin.store;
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

  if (item.type === "project") renderCategory(row("Categoria"), item, plugin);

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
  renderDepends(row("Depende de"), item, plugin);

  tags.addEventListener("change", () => {
    const list = tags.value
      .split(",")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);
    if (list.join(", ") !== cur().tags.join(", ") && !guard(() => store.update(item.id, { tags: list })))
      tags.value = cur().tags.join(", ");
  });

  const desc = row("Descrição").createEl("textarea", {
    cls: "wi-cell-input wi-desc-input",
    attr: { rows: "3", placeholder: "Texto livre" },
  });
  desc.value = item.description ?? "";
  desc.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      desc.value = cur().description ?? "";
      desc.blur();
    }
  });
  desc.addEventListener("change", () => {
    const v = desc.value.trim() || null;
    if (v !== cur().description && !guard(() => store.update(item.id, { description: v })))
      desc.value = cur().description ?? "";
  });
}
