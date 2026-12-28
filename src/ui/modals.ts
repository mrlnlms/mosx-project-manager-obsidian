import { App, Modal, Setting, SuggestModal } from "obsidian";
import type { Item } from "../model/types";
import type { ItemIndex } from "../model/tree";

/** Busca sem acento e sem caixa. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export class PromptModal extends Modal {
  private value = "";
  constructor(
    app: App,
    private readonly heading: string,
    private readonly placeholder: string,
    private readonly onSubmit: (value: string) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.heading);
    const input = this.contentEl.createEl("input", { type: "text", cls: "wi-prompt-input", attr: { placeholder: this.placeholder } });
    input.addEventListener("input", () => (this.value = input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        this.submit();
      }
    });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancelar").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Criar").setCta().onClick(() => this.submit()));
    window.setTimeout(() => input.focus(), 0);
  }

  private submit(): void {
    const v = this.value.trim();
    if (!v) return;
    this.close();
    this.onSubmit(v);
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

export class ConfirmModal extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly message: string,
    private readonly confirmText: string,
    private readonly onConfirm: () => void,
    private readonly destructive = true,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.heading);
    for (const p of this.message.split("\n")) this.contentEl.createEl("p", { text: p });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancelar").onClick(() => this.close()))
      .addButton((b) =>
        (this.destructive ? b.setWarning() : b.setCta()).setButtonText(this.confirmText).onClick(() => {
          this.close();
          this.onConfirm();
        }),
      );
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

/** Pergunta com uma ação por botão; a primeira é a sugerida. Fechar não faz nada. */
export class ChoiceModal extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly message: string,
    private readonly choices: { text: string; run: () => void }[],
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.heading);
    this.contentEl.createEl("p", { text: this.message });
    const row = new Setting(this.contentEl);
    this.choices.forEach((c, i) =>
      row.addButton((b) => {
        b.setButtonText(c.text).onClick(() => {
          this.close();
          c.run();
        });
        if (i === 0) b.setCta();
      }),
    );
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

export interface ItemChoice {
  item: Item | null;
  label: string;
}

/** Busca itens por caminho e título. Lista fornecida pelo chamador (já filtrada). */
export class ItemSuggestModal extends SuggestModal<ItemChoice> {
  constructor(
    app: App,
    private readonly choices: () => ItemChoice[],
    placeholder: string,
    private readonly onChoose: (choice: ItemChoice) => void,
  ) {
    super(app);
    this.setPlaceholder(placeholder);
    this.limit = 200;
  }

  getSuggestions(query: string): ItemChoice[] {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return this.choices().filter((c) => {
      const hay = fold(c.label);
      return words.every((w) => hay.includes(w));
    });
  }

  renderSuggestion(choice: ItemChoice, el: HTMLElement): void {
    const parts = choice.label.split(" / ");
    el.createDiv({ text: parts[parts.length - 1], cls: "wi-suggest-title" });
    if (parts.length > 1) el.createDiv({ text: parts.slice(0, -1).join(" / "), cls: "wi-suggest-path" });
  }

  onChooseSuggestion(choice: ItemChoice): void {
    this.onChoose(choice);
  }
}

/** Escolhas de "Mover para…": pais que servem para todos os itens, segundo canMove, mais "sem pai" se permitido. */
export function moveChoices(index: ItemIndex, ids: string[]): ItemChoice[] {
  const fits = (parent: string | null) => ids.every((id) => index.canMove(id, parent).ok);
  const out: ItemChoice[] = [];
  if (fits(null)) out.push({ item: null, label: "(sem pai — caixa de entrada)" });
  for (const it of index.all()) {
    if (ids.every((id) => index.get(id)?.parent_id === it.id)) continue;
    if (fits(it.id)) out.push({ item: it, label: index.pathOf(it.id).text });
  }
  return out.sort((a, b) => (a.item === null ? -1 : b.item === null ? 1 : a.label.localeCompare(b.label, "pt")));
}
