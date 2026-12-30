// Campos editáveis de um item (título, status, início, fim, descrição…): bloco `item` e painel lateral.
import { setIcon, type Component } from "obsidian";
import { dependencyConflict } from "../model/calendar";
import type { NoticePlace } from "../model/insights";
import { moveSlot, suggestSlot } from "../model/slots";
import { PROJECT_COLORS, type Item, type Slot } from "../model/types";
import type WorkItemsPlugin from "../main";
import { TYPE_LABEL, guard, typeIcon, statusKey, statusLabel } from "../views/shared";
import { editItem, pickDependency } from "./actions";
import { dateInput, propertyDate } from "./date-input";
import { markdownEditor } from "./markdown-editor";

/**
 * Chips dos pré-requisitos (× remove) e botão + para adicionar. Redesenha a si mesmo após mudar.
 * `pills`: com o desenho das listas nas propriedades do Obsidian, em que clicar no nome abre.
 */
export function renderDepends(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin, pills = false): void {
  const box = parent.createDiv({ cls: `wi-deps${pills ? " multi-select-container" : ""}` });
  if (pills)
    box.addEventListener("click", (e) => {
      if (e.target === box) box.querySelector<HTMLElement>(".wi-dep-add")?.click();
    });
  const fill = () => {
    box.empty();
    const { store } = plugin;
    const cur = store.get(item.id) ?? item;
    for (const d of store.index.dependencies(cur.id)) {
      const chip = box.createSpan({ cls: `wi-dep-chip wi-status-${statusKey(plugin, d.status)}` });
      if (dependencyConflict(d, cur)) {
        chip.addClass("wi-dep-conflict");
        chip.setAttr("aria-label", `Começa antes de "${d.title}" terminar`);
      }
      const name = chip.createSpan({ cls: "wi-dep-title", text: d.title });
      if (pills) {
        chip.addClass("multi-select-pill");
        name.addClasses(["multi-select-pill-content", "internal-link"]);
        name.addEventListener("click", () => void editItem(plugin, d));
      }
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

/** Bolinhas de cor; `none`: com a opção de ficar sem. */
export function colorPicker(parent: HTMLElement, none: boolean, value: () => string | null, pick: (color: (typeof PROJECT_COLORS)[number] | null) => void): void {
  const box = parent.createDiv({ cls: "wi-colors", attr: { role: "group", "aria-label": "Cor" } });
  const mark = () => {
    const now = PROJECT_COLORS.find((c) => c === value()) ?? "";
    for (const b of box.findAll("button")) b.setAttr("aria-pressed", String(b.dataset.color === now));
  };
  for (const color of [...(none ? [null] : []), ...PROJECT_COLORS]) {
    const b = box.createEl("button", { cls: `wi-color${color ? ` wi-bar-${color}` : ""}`, attr: { "data-color": color ?? "", "aria-label": color ? COLOR_LABEL[color] : "Sem cor" } });
    b.addEventListener("click", () => {
      pick(color);
      mark();
    });
  }
  mark();
}

/** Cor do projeto, para as visualizações em que a cor é por projeto: uma bolinha ao lado do nome, que abre as opções. */
function renderColor(parent: HTMLElement, item: Item, { store }: WorkItemsPlugin, owner: Component): void {
  const value = () => PROJECT_COLORS.find((c) => c === store.get(item.id)?.color) ?? null;
  const now = value();
  const box = parent.createDiv({ cls: "wi-colors wi-title-color" });
  const dot = box.createEl("button", {
    cls: `wi-color${now ? ` wi-bar-${now}` : ""}`,
    attr: { "aria-label": `Cor do projeto: ${now ? COLOR_LABEL[now] : "sem cor"}`, "aria-haspopup": "true", "aria-expanded": "false", "data-wi-key": "color" },
  });
  let list: HTMLElement | null = null;
  const outside = (e: PointerEvent) => {
    if (!box.contains(e.target as Node)) close();
  };
  const close = () => {
    list?.remove();
    list = null;
    dot.setAttr("aria-expanded", "false");
    dot.doc.removeEventListener("pointerdown", outside, true);
  };
  dot.addEventListener("click", () => {
    if (list) return close();
    list = box.createDiv({ cls: "wi-color-list" });
    colorPicker(list, true, value, (color) => {
      close();
      dot.focus();
      guard(() => store.update(item.id, { color }));
    });
    dot.setAttr("aria-expanded", "true");
    dot.doc.addEventListener("pointerdown", outside, true);
    list.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !list) return;
    e.stopPropagation();
    close();
    dot.focus();
  });
  owner.register(close);
}

/** Horários reservados para a tarefa: um par de campos por horário. Não mexem nas datas dela. */
function renderSlots(parent: HTMLElement, item: Item, { app, store }: WorkItemsPlugin): void {
  const box = parent.createDiv({ cls: "wi-slots", attr: { role: "group", "aria-label": "Horários" } });
  const all = () => (store.get(item.id) ?? item).slots;
  const write = (slots: Slot[]) => !!guard(() => store.update(item.id, { slots }));
  /** O clique grava antes o campo em edição; sem isto o redesenho trocaria o botão no meio do clique. */
  const onPress = (b: HTMLElement, run: () => void) => {
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      const field = b.doc.activeElement;
      if (field instanceof HTMLElement && field !== b) field.blur();
      run();
    });
  };

  for (const first of all()) {
    let slot = first; // o campo com foco sobrevive à gravação
    const same = (s: Slot) => s.start === slot.start && s.end === slot.end;
    const line = box.createDiv({ cls: "wi-slot" });
    const change = (next: Slot) => {
      if (!all().some(same) || !write(all().map((s) => (same(s) ? next : s)))) return false;
      slot = next;
      show();
      return true;
    };
    const start = propertyDate(app, line, { type: "datetime-local", value: () => slot.start, save: (v) => !!v && change(moveSlot(slot, v)) });
    start.el.setAttr("aria-label", "Início do horário");
    line.createSpan({ cls: "wi-slot-sep", text: "–" });
    const end = propertyDate(app, line, { type: "datetime-local", value: () => slot.end, save: (v) => !!v && change({ ...slot, end: v }) });
    end.el.setAttr("aria-label", "Fim do horário");
    const remove = line.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": "Remover horário" } });
    setIcon(remove, "x");
    onPress(remove, () => {
      if (all().some(same)) write(all().filter((s) => !same(s)));
    });
    // a chave é o próprio horário: mudar o início pode mudar a posição na lista
    const show = () => {
      start.show(slot.start);
      end.show(slot.end);
      for (const [el, part] of [[start.el, "start"], [end.el, "end"], [remove, "remove"]] as const) el.setAttr("data-wi-key", `slot:${slot.start}/${slot.end}:${part}`);
    };
    show();
  }

  const add = box.createDiv({ cls: "text-icon-button wi-slot-add", attr: { role: "button", tabindex: "0", "data-wi-key": "slot:add" } });
  setIcon(add.createSpan({ cls: "text-button-icon" }), "plus");
  add.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      add.click();
    }
  });
  add.createSpan({ cls: "text-button-label", text: "Adicionar horário" });
  onPress(add, () => {
    write([...all(), suggestSlot(new Date(), (store.get(item.id) ?? item).start, all())]);
  });
}

const PROPERTY_ICONS = { type: "shapes", status: "circle-dot", category: "text", start: "calendar", end: "calendar", slots: "clock", depends: "link" };

/**
 * Uma linha com a estrutura das propriedades de uma nota: o desenho é o do Obsidian e do tema. O teclado também:
 * com a linha em foco, as setas trocam de linha, Enter entra no valor e Esc sai dele. Devolve o lugar do valor.
 */
function propertyRow(list: HTMLElement, key: keyof typeof PROPERTY_ICONS, label: string): HTMLElement {
  const line = list.createDiv({ cls: "metadata-property", attr: { tabindex: "0", "data-property-key": key, "data-wi-key": `prop:${key}` } });
  const name = line.createDiv({ cls: "metadata-property-key" });
  setIcon(name.createSpan({ cls: "metadata-property-icon" }), PROPERTY_ICONS[key]);
  name.createEl("input", { cls: "metadata-property-key-input", type: "text", value: label, attr: { readonly: "", tabindex: "-1" } });
  // o nome não se edita: clicar nele põe a linha em foco
  name.addEventListener("mousedown", (e) => {
    e.preventDefault();
    line.focus();
  });
  const value = line.createDiv({ cls: "metadata-property-value" });
  line.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.target !== line) {
      if (e.key === "Escape") {
        e.stopPropagation();
        line.focus();
      }
      return;
    }
    const go = (to: Element | null) => {
      if (!to) return;
      e.preventDefault();
      (to as HTMLElement).focus();
    };
    if (["Enter", " ", "ArrowRight"].includes(e.key)) go(value.querySelector("input, select, button, [tabindex]"));
    else if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) go(line.nextElementSibling);
    else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) go(line.previousElementSibling);
  });
  return value;
}

/** O que o painel lateral põe entre os campos. */
interface FieldSlots {
  besideTitle?: (row: HTMLElement) => void;
  /** Onde ficam os campos; ausente = logo abaixo do título. */
  props?: (parent: HTMLElement) => HTMLElement;
  /** O que dizer ao lado do valor de uma propriedade. */
  beside?: (key: NoticePlace, value: HTMLElement) => void;
  aboveDescription?: (parent: HTMLElement) => void;
}

/** `owner`: vive até o próximo desenho; é quem desmonta o editor da descrição. */
export function renderItemFields(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin, owner: Component, slots: FieldSlots = {}): void {
  const store = plugin.store;
  /** Valor atual no store (o painel continua aberto entre edições). */
  const cur = () => store.get(item.id) ?? item;

  // textarea: nome longo quebra linha em vez de ser cortado
  const head = parent.createDiv({ cls: "wi-panel-head" });
  if (item.type === "project") renderColor(head, item, plugin, owner);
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

  const grid = (slots.props?.(parent) ?? parent).createDiv({ cls: "metadata-properties wi-props" });
  const row = (key: keyof typeof PROPERTY_ICONS, label: string) => propertyRow(grid, key, label);

  const typeCell = row("type", "Tipo").createDiv({ cls: "wi-prop-text" });
  typeIcon(typeCell, item.type);
  typeCell.createSpan({ text: ` ${TYPE_LABEL[item.type]}` });

  const status = row("status", "Status");
  const sel = status.createEl("select", { cls: "wi-cell-input dropdown wi-status-select" });
  for (const s of plugin.statuses()) sel.createEl("option", { value: s, text: statusLabel(s) });
  sel.value = item.status;
  sel.addEventListener("change", () => {
    if (!guard(() => store.update(item.id, { status: sel.value as Item["status"] }))) sel.value = cur().status;
  });
  slots.beside?.("status", status);

  if (item.type === "project") renderCategory(row("category", "Categoria"), item, plugin);

  for (const [field, label] of [["start", "Início"], ["end", "Fim"]] as const) {
    const value = row(field, label);
    dateInput(value, item, field, store, plugin.app);
    slots.beside?.(field, value);
  }
  if (item.type === "task") renderSlots(row("slots", "Horários"), item, plugin);

  const depends = row("depends", "Depende de");
  renderDepends(depends, item, plugin, true);
  slots.beside?.("depends", depends);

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
