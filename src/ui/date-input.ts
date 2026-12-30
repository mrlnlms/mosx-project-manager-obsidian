// Campos de data: o de um item, nas propriedades e na tabela dos blocos, e o genérico, usado também nos horários.
import type { App } from "obsidian";
import type { Item } from "../model/types";
import type { Store } from "../store/store";
import { guard } from "../views/shared";
import { nativeDate } from "./native-date";

interface DateField {
  type: "date" | "datetime-local";
  /** O que está gravado. */
  value: () => string | null;
  /** Só é chamado com valor diferente do gravado (null = apagado). false: o campo volta ao gravado. */
  save: (v: string | null) => boolean;
}

/** Um campo já na tela. */
export interface DateHandle {
  el: HTMLElement;
  show(value: string): void;
}

/** O campo das propriedades do Obsidian ou, sem ele, o nosso. */
export function propertyDate(app: App, parent: HTMLElement, field: DateField): DateHandle {
  const { type, value: cur, save } = field;
  const native = nativeDate(
    app,
    parent,
    type === "date" ? "date" : "datetime",
    cur(),
    (v) => {
      // o modelo não guarda segundos
      const next = v.slice(0, type === "date" ? 10 : 16) || null;
      if (next !== cur() && !save(next)) native?.setValue(cur() ?? "");
    },
    () => parent.closest<HTMLElement>(".metadata-property")?.focus(),
  );
  if (native) return { el: native.dateInput.containerEl, show: (v) => native.setValue(v) };
  const input = dateField(parent, field);
  return { el: input, show: (v) => (input.value = v) };
}

/**
 * Escolher no calendário do campo grava na hora. Digitando, só ao sair ou com Enter: o navegador avisa
 * a cada tecla, e o ano passa por 0002, 0020 e 0202 até chegar em 2027.
 */
export function dateField(parent: HTMLElement, { type, value: cur, save: write }: DateField): HTMLInputElement {
  const input = parent.createEl("input", { type, cls: "wi-cell-input wi-date-input" });
  input.value = cur() ?? "";
  let typing = false;
  const save = () => {
    typing = false;
    const v = input.value || null;
    // data pela metade não é data apagada: volta a que estava
    if (input.validity.badInput || (v !== cur() && !write(v))) {
      input.value = "";
      input.value = cur() ?? "";
    }
  };
  input.addEventListener("pointerdown", () => (typing = false));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") save();
    else if (e.key !== "Tab") typing = true;
  });
  input.addEventListener("change", () => {
    if (!typing) save();
  });
  input.addEventListener("blur", save);
  return input;
}

/** `app`: nas propriedades. */
export function dateInput(parent: HTMLElement, item: Item, field: "start" | "end", store: Store, app?: App): void {
  const options: DateField = {
    type: item.type === "meeting" ? "datetime-local" : "date",
    value: () => (store.get(item.id) ?? item)[field],
    save: (v) => !!guard(() => store.update(item.id, { [field]: v })),
  };
  if (app) propertyDate(app, parent, options);
  else dateField(parent, options);
}
