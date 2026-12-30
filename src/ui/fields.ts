// Campos editáveis de um item (título, status, início, fim, descrição…): bloco `item` e painel lateral.
import { setIcon, type Component } from "obsidian";
import { dependencyConflict } from "../model/calendar";
import { PROJECT_COLORS, STATUSES, type Item } from "../model/types";
import type WorkItemsPlugin from "../main";
import { STATUS_LABEL, TYPE_LABEL, guard, typeIcon } from "../views/shared";
import { pickDependency } from "./actions";
import { markdownEditor } from "./markdown-editor";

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
      pickDependency(plugin, store.get(cur.id) ?? cur, fill);
    });
  };
  fill();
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

const COLOR_LABEL: Record<(typeof PROJECT_COLORS)[number], string> = { orange: "Laranja", yellow: "Amarelo", green: "Verde", cyan: "Ciano", blue: "Azul", purple: "Roxo", pink: "Rosa" };

/** Cor do projeto, para as visualizações em que a cor é por projeto. */
function renderColor(parent: HTMLElement, item: Item, { store }: WorkItemsPlugin): void {
  const box = parent.createDiv({ cls: "wi-colors", attr: { role: "group", "aria-label": "Cor" } });
  const mark = () => {
    const now = PROJECT_COLORS.find((c) => c === store.get(item.id)?.color) ?? "";
    for (const b of box.findAll("button")) b.setAttr("aria-pressed", String(b.dataset.color === now));
  };
  for (const color of [null, ...PROJECT_COLORS]) {
    const b = box.createEl("button", { cls: `wi-color${color ? ` wi-bar-${color}` : ""}`, attr: { "data-color": color ?? "", "aria-label": color ? COLOR_LABEL[color] : "Sem cor" } });
    b.addEventListener("click", () => {
      guard(() => store.update(item.id, { color }));
      mark();
    });
  }
  mark();
}

/** O que o painel lateral põe entre os campos. */
interface FieldSlots {
  besideTitle?: (row: HTMLElement) => void;
  aboveDescription?: (parent: HTMLElement) => void;
}

/** `owner`: vive até o próximo desenho; é quem desmonta o editor da descrição. */
export function renderItemFields(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin, owner: Component, slots: FieldSlots = {}): void {
  const store = plugin.store;
  /** Valor atual no store (o painel continua aberto entre edições). */
  const cur = () => store.get(item.id) ?? item;

  // textarea: nome longo quebra linha em vez de ser cortado
  const head = parent.createDiv({ cls: "wi-panel-head" });
  const title = head.createEl("textarea", { cls: "wi-cell-input wi-item-title", attr: { rows: "1", placeholder: "Título" } });
  title.value = item.title;
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      title.blur();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      title.value = cur().title;
      title.blur();
    }
  });
  title.addEventListener("change", () => {
    const v = title.value.replace(/\s+/g, " ").trim();
    if (v === cur().title || !guard(() => store.update(item.id, { title: v }))) title.value = cur().title;
  });

  slots.besideTitle?.(head);

  const grid = parent.createDiv({ cls: "wi-props" });
  const row = (label: string) => {
    grid.createDiv({ cls: "wi-prop-label", text: label });
    return grid.createDiv({ cls: "wi-prop-value" });
  };

  const typeCell = row("Tipo");
  typeIcon(typeCell, item.type);
  typeCell.createSpan({ text: ` ${TYPE_LABEL[item.type]}` });

  const sel = row("Status").createEl("select", { cls: "wi-cell-input dropdown wi-status-select" });
  for (const s of STATUSES) sel.createEl("option", { value: s, text: STATUS_LABEL[s] });
  sel.value = item.status;
  sel.addEventListener("change", () => {
    if (!guard(() => store.update(item.id, { status: sel.value as Item["status"] }))) sel.value = cur().status;
  });

  if (item.type === "project") {
    renderCategory(row("Categoria"), item, plugin);
    renderColor(row("Cor"), item, plugin);
  }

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

  renderDepends(row("Depende de"), item, plugin);

  slots.aboveDescription?.(parent);

  const box = parent.createDiv({ cls: "wi-desc" });
  const save = (text: string) => {
    const v = text.trim() || null;
    if (!store.get(item.id)) return false; // excluído com o editor aberto
    return v === cur().description || !!guard(() => store.update(item.id, { description: v }));
  };
  if (markdownEditor(plugin.app, owner, box.createDiv({ cls: "wi-desc-editor" }), { value: item.description ?? "", placeholder: `Notas sobre “${item.title}”…`, save })) return;

  const desc = box.createEl("textarea", {
    cls: "wi-cell-input wi-desc-input",
    attr: { rows: "3", placeholder: `Notas sobre “${item.title}”…` },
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
    if (!save(desc.value)) desc.value = cur().description ?? "";
  });
}
