// Campos de data: o de um item, no painel lateral e na tabela dos blocos, e o genérico, usado também nos horários.
import type { Item } from "../model/types";
import type { Store } from "../store/store";
import { guard } from "../views/shared";

interface DateField {
  type: "date" | "datetime-local";
  /** O que está gravado. */
  value: () => string | null;
  /** Só é chamado com valor diferente do gravado (null = apagado). false: o campo volta ao gravado. */
  save: (v: string | null) => boolean;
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

export function dateInput(parent: HTMLElement, item: Item, field: "start" | "end", store: Store): void {
  dateField(parent, {
    type: item.type === "meeting" ? "datetime-local" : "date",
    value: () => (store.get(item.id) ?? item)[field],
    save: (v) => !!guard(() => store.update(item.id, { [field]: v })),
  });
}
