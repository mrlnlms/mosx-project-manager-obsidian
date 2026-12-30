// Janela de status: criar, renomear, cor, o que conta como feito e excluir. Os de fábrica só aparecem.
import { Modal, setIcon } from "obsidian";
import type WorkItemsPlugin from "../main";
import { isBuiltIn } from "../model/types";
import { statusKey, statusLabel } from "../views/shared";
import { colorPicker } from "./fields";

export class StatusesModal extends Modal {
  constructor(private readonly plugin: WorkItemsPlugin) {
    super(plugin.app);
  }

  override onOpen(): void {
    this.titleEl.setText("Status");
    this.modalEl.addClass("wi-statuses");
    this.draw();
  }

  private draw(): void {
    const { plugin, contentEl } = this;
    const { index } = plugin.store;
    contentEl.empty();
    const list = contentEl.createDiv({ cls: "wi-statuses-list" });
    for (const s of plugin.statuses()) {
      const count = index.all().filter((i) => i.status === s).length;
      const own = !isBuiltIn(s);
      const row = list.createDiv({ cls: "wi-statuses-row", attr: { "data-status": s } });
      row.createSpan({ cls: `wi-board-dot wi-badge-${statusKey(plugin, s)}` });
      const used = count === 1 ? "1 item" : `${count} itens`;
      if (!own) {
        row.createSpan({ cls: "wi-statuses-name", text: statusLabel(s) });
        row.createSpan({ cls: "wi-statuses-count", text: used });
        continue;
      }
      const name = row.createEl("input", { type: "text", cls: "wi-statuses-name", value: s, attr: { "aria-label": "Nome do status" } });
      name.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) name.blur();
      });
      name.addEventListener("change", () => {
        if (!plugin.renameStatus(s, name.value)) name.value = s;
        else this.draw();
      });
      row.createSpan({ cls: "wi-statuses-count", text: used });
      const look = plugin.statusLook(s);
      const more = row.createDiv({ cls: "wi-statuses-more" });
      colorPicker(more, false, () => look.color, (color) => {
        if (color) plugin.setStatusLook(s, { color });
        this.draw();
      });
      const kind = more.createEl("select", { cls: "dropdown", attr: { "aria-label": "Conta como" } });
      kind.createEl("option", { value: "open", text: "Em aberto" });
      kind.createEl("option", { value: "done", text: "Feito" });
      kind.value = look.done ? "done" : "open";
      kind.addEventListener("change", () => {
        plugin.setStatusLook(s, { done: kind.value === "done" });
        this.draw();
      });
      const remove = more.createEl("button", { cls: "clickable-icon", attr: { "aria-label": `Excluir ${s}` } });
      setIcon(remove, "trash-2");
      remove.addEventListener("click", () => {
        if (plugin.removeStatus(s)) this.draw();
      });
    }

    const add = contentEl.createEl("form", { cls: "wi-statuses-add" });
    const input = add.createEl("input", { type: "text", attr: { placeholder: "Novo status", "aria-label": "Novo status" } });
    add.createEl("button", { cls: "mod-cta", text: "Criar", attr: { type: "submit" } });
    add.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!plugin.addStatus(input.value, true)) return;
      this.draw();
      contentEl.querySelector<HTMLElement>(".wi-statuses-add input")?.focus();
    });
    contentEl.createDiv({ cls: "wi-muted wi-statuses-note", text: "“Conta como Feito” vale para o andamento e os atrasos. Os de fábrica não mudam." });
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
