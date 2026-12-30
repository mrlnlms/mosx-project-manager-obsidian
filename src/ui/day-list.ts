// Lista de itens de um dia (o "+N" do calendário).
import { App, Modal } from "obsidian";
import type { Item } from "../model/types";
import type WorkItemsPlugin from "../main";
import { fmtRange, typeIcon, statusKey, statusLabel } from "../views/shared";
import { editItem } from "./actions";

export class DayListModal extends Modal {
  constructor(
    app: App,
    private readonly plugin: WorkItemsPlugin,
    private readonly heading: string,
    private readonly items: Item[],
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.heading);
    const list = this.contentEl.createDiv({ cls: "wi-day-list" });
    for (const it of this.items) {
      const row = list.createDiv({ cls: `wi-day-list-row wi-status-${statusKey(this.plugin, it.status)}` });
      typeIcon(row, it.type);
      row.createSpan({ cls: "wi-day-list-title", text: it.title });
      row.createSpan({ cls: `wi-badge wi-badge-${statusKey(this.plugin, it.status)}`, text: statusLabel(it.status) });
      row.createSpan({ cls: "wi-tree-dates", text: fmtRange(it) });
      row.addEventListener("click", () => {
        this.close();
        void editItem(this.plugin, it);
      });
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
