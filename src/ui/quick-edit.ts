// Modal rápido de edição (views e botão do cabeçalho da nota de projeto).
import { App, Modal, setIcon } from "obsidian";
import type { Item } from "../model/types";
import { createNote, noteFile } from "../notes/promote";
import type WorkItemsPlugin from "../main";
import { addChildButtons, openNote, setArchived } from "./actions";
import { renderItemFields } from "./fields";
import { pickNote, unlinkNote } from "../notes/link";
import { STATUS_LABEL, fmtRange, typeIcon } from "../views/shared";

export class QuickEditModal extends Modal {
  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly item: Item,
  ) {
    super(plugin.app);
  }

  override onOpen(): void {
    const { store } = this.plugin;
    const item = store.get(this.item.id) ?? this.item;
    this.titleEl.setText(item.title);
    this.modalEl.addClass("wi-quick-edit");
    const path = store.index.pathOf(item.id).ancestors.map((a) => a.title).join(" / ");
    if (path) this.contentEl.createDiv({ cls: "wi-suggest-path", text: path });
    renderItemFields(this.contentEl, item, this.plugin);

    const actions = this.contentEl.createDiv({ cls: "wi-item-actions" });
    const has = !!item.note && !!noteFile(this.plugin, item);
    // aberta pelo cabeçalho da própria nota: "Abrir nota" não faria nada
    const here = has && this.plugin.app.workspace.getActiveFile()?.path === item.note;
    if (item.type === "project" && !has) {
      const b = actions.createEl("button");
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), "link");
      b.createSpan({ text: " Vincular nota…" });
      b.addEventListener("click", () => {
        this.close();
        pickNote(this.plugin, item);
      });
    } else if (!here) {
      const b = actions.createEl("button");
      setIcon(b.createSpan({ cls: "wi-btn-icon" }), has ? "file-text" : "file-plus");
      b.createSpan({ text: has ? " Abrir nota" : " Criar nota" });
      b.addEventListener("click", () => {
        this.close();
        const cur = store.get(item.id);
        if (!cur) return;
        if (cur.note) void openNote(this.plugin, cur);
        else void createNote(this.plugin, cur);
      });
    }
    if (item.type === "project") {
      addChildButtons(actions, this.plugin, item, () => this.close());
      if (has) {
        const u = actions.createEl("button");
        setIcon(u.createSpan({ cls: "wi-btn-icon" }), "unlink");
        u.createSpan({ text: " Desvincular nota" });
        u.addEventListener("click", () => {
          this.close();
          void unlinkNote(this.plugin, item);
        });
      }
      const b = actions.createEl("button", { text: item.archived ? "Desarquivar" : "Arquivar projeto" });
      b.addEventListener("click", () => {
        this.close();
        setArchived(this.plugin, item, !item.archived);
      });
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}

/** Lista de itens de um dia (o "+N" do calendário). */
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
      const row = list.createDiv({ cls: `wi-day-list-row wi-status-${it.status}` });
      typeIcon(row, it.type);
      row.createSpan({ cls: "wi-day-list-title", text: it.title });
      row.createSpan({ cls: `wi-badge wi-badge-${it.status}`, text: STATUS_LABEL[it.status] });
      row.createSpan({ cls: "wi-tree-dates", text: fmtRange(it) });
      row.addEventListener("click", () => {
        this.close();
        new QuickEditModal(this.plugin, it).open();
      });
    }
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
