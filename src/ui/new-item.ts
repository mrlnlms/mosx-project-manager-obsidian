// Janela de item novo, usada no Início: ali não há uma linha ou célula onde escrever o item.
import { Modal, Setting } from "obsidian";
import type WorkItemsPlugin from "../main";
import { formatDate } from "../model/dates";
import { STATUSES, type Item, type ItemType, type Status } from "../model/types";
import type { NewItem } from "../store/store";
import { STATUS_LABEL, TYPE_LABEL, guard } from "../views/shared";
import { ItemSuggestModal, type ItemChoice } from "./modals";

interface NewItemOptions {
  types: ItemType[];
  type: ItemType;
  /** Só cria dentro deste item; null: em qualquer lugar. */
  rootId: string | null;
  status?: Status;
  category?: string;
  onCreate: (item: Item) => void;
}

export class NewItemModal extends Modal {
  private readonly draft: NewItem & { parent_id: string | null; status: Status; start: string | null; end: string | null };

  constructor(
    private readonly plugin: WorkItemsPlugin,
    private readonly options: NewItemOptions,
  ) {
    super(plugin.app);
    const { type, rootId, status, category } = options;
    this.draft = { type, title: "", parent_id: rootId, status: status ?? "todo", start: null, end: null, category };
  }

  override onOpen(): void {
    const { contentEl, draft } = this;
    this.titleEl.setText("Novo item");
    this.modalEl.addClass("wi-new-item");

    const title = contentEl.createEl("input", { type: "text", cls: "wi-prompt-input", attr: { placeholder: "Nome", "aria-label": "Nome" } });
    title.addEventListener("input", () => {
      draft.title = title.value;
      title.removeClass("wi-invalid");
    });

    new Setting(contentEl).setName("Tipo").addDropdown((d) => {
      for (const t of this.options.types) d.addOption(t, TYPE_LABEL[t]);
      d.setValue(draft.type).onChange((v) => {
        draft.type = v as ItemType;
        sync();
      });
    });

    const parent = new Setting(contentEl).setName("Dentro de");
    const parentButton = parent.controlEl.createEl("button", { cls: "wi-new-item-parent" });
    parentButton.addEventListener("click", () =>
      new ItemSuggestModal(this.app, () => this.parents(), "Dentro de qual item?", ({ item }) => {
        draft.parent_id = item?.id ?? null;
        sync();
      }).open(),
    );

    new Setting(contentEl).setName("Status").addDropdown((d) => {
      for (const s of STATUSES) d.addOption(s, STATUS_LABEL[s]);
      d.setValue(draft.status).onChange((v) => (draft.status = v as Status));
    });

    const dates = (["start", "end"] as const).map((field) => {
      const input = new Setting(contentEl).setName(field === "start" ? "Início" : "Fim").controlEl.createEl("input", { type: "date" });
      input.addEventListener("change", () => (draft[field] = input.value || null));
      return { field, input };
    });

    const text = contentEl.createEl("textarea", { cls: "wi-new-item-text", attr: { rows: "4", placeholder: "Descrição (opcional)", "aria-label": "Descrição" } });
    text.addEventListener("input", () => (draft.description = text.value));

    const submit = () => {
      if (!draft.title.trim()) {
        title.addClass("wi-invalid");
        title.focus();
        return;
      }
      // recusado (atividade fora de projeto, fim antes do início): o aviso diz por quê, e a janela fica como estava
      const item = guard(() => this.plugin.store.create(draft));
      if (!item) return;
      this.close();
      this.options.onCreate(item);
    };
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancelar").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Criar").setCta().onClick(submit));
    contentEl.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      const inText = e.target === text && !e.metaKey && !e.ctrlKey;
      if (inText || e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      submit();
    });

    /** Lugar e datas dependem do tipo. */
    const sync = () => {
      const { index } = this.plugin.store;
      if (!index.canAttach(draft.type, draft.parent_id).ok) draft.parent_id = this.options.rootId;
      parent.settingEl.toggle(draft.type !== "project");
      const at = draft.parent_id ? index.pathOf(draft.parent_id).text : "";
      parentButton.setText(at || (draft.type === "activity" ? "Escolher projeto…" : "Nenhum"));
      parentButton.title = at;
      const timed = draft.type === "meeting";
      for (const { field, input } of dates) {
        // reunião precisa de dia e hora: sem escolha, hoje das 9 às 10; em outro tipo, a sugestão sai
        const time = field === "start" ? "T09:00" : "T10:00";
        const suggested = formatDate(new Date()) + time;
        const value = draft[field];
        if (timed) draft[field] = !value ? suggested : value.length > 10 ? value : value + time;
        else draft[field] = value === suggested ? null : (value?.slice(0, 10) ?? null);
        input.type = timed ? "datetime-local" : "date";
        input.value = draft[field] ?? "";
      }
    };
    sync();
    window.setTimeout(() => title.focus(), 0);
  }

  private parents(): ItemChoice[] {
    const { index } = this.plugin.store;
    const { rootId } = this.options;
    const { type } = this.draft;
    const items = (rootId ? index.subtree(rootId, { includeSelf: true }) : index.all()).filter((i) => index.canAttach(type, i.id).ok);
    const out = items.map((item): ItemChoice => ({ item, label: index.pathOf(item.id).text })).sort((a, b) => a.label.localeCompare(b.label, "pt"));
    if (!rootId && index.canAttach(type, null).ok) out.unshift({ item: null, label: "Nenhum" });
    return out;
  }

  override onClose(): void {
    this.contentEl.empty();
  }
}
