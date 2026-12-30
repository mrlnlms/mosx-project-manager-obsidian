// O campo de data das propriedades de uma nota. API interna, conferida no Obsidian 1.16.2: se mudar, entra o nosso (date-input.ts).
import type { App } from "obsidian";

interface Widget {
  containerEl: HTMLElement;
  dateInput: { containerEl: HTMLElement; focus(): void };
  setValue(value: string): void;
}

interface Types {
  metadataTypeManager?: {
    registeredTypeWidgets?: Record<string, { render(el: HTMLElement, value: string | null, ctx: object): Partial<Widget> } | undefined>;
  };
}

/** `change` recebe o que ficou no campo ao sair dele; "" = apagado. `done`: Enter ou Esc. null: não dá para usar. */
export function nativeDate(app: App, parent: HTMLElement, type: "date" | "datetime", value: string | null, change: (value: string) => void, done: () => void): Widget | null {
  const box = parent.createDiv({ cls: "wi-native-date" });
  try {
    const widget = (app as unknown as Types).metadataTypeManager?.registeredTypeWidgets?.[type]?.render(box, value, { app, key: "", sourcePath: "", onChange: change, blur: done });
    if (widget?.setValue && widget.dateInput?.containerEl) return widget as Widget;
  } catch (e) {
    console.error("[work-items]", e);
  }
  box.remove();
  return null;
}
