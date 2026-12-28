// Integração experimental com o Bases, isolada do resto: os blocos `items` e o hub não dependem dela.
import { BasesView, Notice, type BasesViewFactory, type Editor, type QueryController } from "obsidian";
import type WorkItemsPlugin from "../main";
import { nativeTableClass, nativeTableRegistration, openControllers, type NativeTableClass } from "./internals";
import { TABLE_VIEW, itemsTableClass } from "./table";
import { newBase, projectBase } from "./templates";

export function registerBases(plugin: WorkItemsPlugin): void {
  const { app } = plugin;
  // Obsidian anterior ao 1.10, ou Bases desligado
  if (typeof plugin.registerBasesView !== "function") return;
  const native = nativeTableRegistration(app);
  let Table: NativeTableClass | null = null;

  const factory: BasesViewFactory = (controller, el) => {
    try {
      if (!native) throw new Error("a tabela nativa do Bases não foi encontrada.");
      Table ??= itemsTableClass(nativeTableClass(native.factory, controller), plugin);
      return new Table(controller, el);
    } catch (e) {
      console.error("[work-items]", e);
      return unavailable(controller, el, e instanceof Error ? e.message : String(e));
    }
  };
  if (!plugin.registerBasesView(TABLE_VIEW, { name: "Itens (Work Items)", icon: "folder-kanban", factory, options: native?.options })) return;

  // bases já abertas: ao ligar, trocam o aviso de "tipo desconhecido" pela tabela; ao desligar, soltam a view
  const refresh = () => {
    for (const c of openControllers(app))
      if (c.error === "view") {
        c.clearError();
        c.update();
      }
  };
  app.workspace.onLayoutReady(refresh);
  plugin.register(() => {
    for (const c of openControllers(app))
      if (c.view?.type === TABLE_VIEW) {
        c.removeChild(c.view);
        c.view = null;
        c.viewContainerEl.empty();
        // depois que o Obsidian tirar o registro deste plugin
        window.setTimeout(() => c.view === null && c.update(), 0);
      }
  });

  plugin.addCommand({
    id: "new-base",
    name: "Nova base de itens (experimental)",
    callback: async () => {
      try {
        let path = "Itens.base";
        for (let n = 2; app.vault.getAbstractFileByPath(path); n++) path = `Itens ${n}.base`;
        await app.workspace.getLeaf("tab").openFile(await app.vault.create(path, newBase()));
      } catch (e) {
        new Notice(`Não foi possível criar a base: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  });
  plugin.addCommand({
    id: "insert-base",
    name: "Inserir base com os itens deste projeto (experimental)",
    editorCallback: (editor: Editor) => editor.replaceSelection(projectBase()),
  });
}

function unavailable(controller: QueryController, el: HTMLElement, reason: string): BasesView {
  class Unavailable extends BasesView {
    type = TABLE_VIEW;
    constructor() {
      super(controller);
      el.createDiv({ cls: "wi-bases-error", text: `Tabela de itens indisponível: ${reason} Os blocos items e o hub continuam funcionando.` });
    }
    onDataUpdated(): void {}
  }
  return new Unavailable();
}
