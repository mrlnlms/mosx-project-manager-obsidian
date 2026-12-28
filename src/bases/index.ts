// Integração experimental com o Bases, isolada do resto: os blocos `items` e o hub não dependem dela.
import { BasesView, Notice, type BasesViewFactory, type Editor, type QueryController } from "obsidian";
import type WorkItemsPlugin from "../main";
import { BOARDS, boardView } from "./boards";
import { canRememberView, nativeTableClass, nativeTableRegistration, openControllers, type NativeController, type NativeTableClass } from "./internals";
import { rememberView } from "./last-view";
import type { BaseStates } from "./source";
import { TABLE_VIEW, itemsTableClass } from "./table";
import { newBase, projectBase } from "./templates";

export function registerBases(plugin: WorkItemsPlugin): void {
  const { app } = plugin;
  // Obsidian anterior ao 1.10, ou Bases desligado
  if (typeof plugin.registerBasesView !== "function") return;
  const native = nativeTableRegistration(app);
  let Table: NativeTableClass | null = null;

  const states: BaseStates = new WeakMap();
  const own = new Set([TABLE_VIEW, ...BOARDS.map((b) => b.type)]);

  const remembered = new Map<QueryController, () => void>();
  const remember = (controller: QueryController) => {
    // bases fechadas não avisam: saem quando outra abre
    for (const [c, stop] of remembered)
      if (c !== controller && !(c as NativeController).viewHeaderEl.isConnected) {
        stop();
        remembered.delete(c);
      }
    const c = controller as NativeController;
    if (!remembered.has(c) && canRememberView(c)) remembered.set(c, rememberView(plugin, c));
  };
  plugin.register(() => remembered.forEach((stop) => stop()));

  const factoryOf =
    (type: string, create: (...args: Parameters<BasesViewFactory>) => BasesView): BasesViewFactory =>
    (controller, el) => {
      try {
        const view = create(controller, el);
        remember(controller);
        return view;
      } catch (e) {
        console.error("[work-items]", e);
        el.empty();
        return unavailable(type, controller, el, e instanceof Error ? e.message : String(e));
      }
    };
  const table = factoryOf(TABLE_VIEW, (controller, el) => {
    if (!native) throw new Error("a tabela nativa do Bases não foi encontrada.");
    Table ??= itemsTableClass(nativeTableClass(native.factory, controller), plugin, states);
    return new Table(controller, el);
  });
  if (!plugin.registerBasesView(TABLE_VIEW, { name: "Itens (Work Items)", icon: "folder-kanban", factory: table, options: native?.options })) return;
  for (const board of BOARDS)
    plugin.registerBasesView(board.type, {
      name: board.name,
      icon: board.icon,
      factory: factoryOf(board.type, (controller, el) => boardView(plugin, states, board, controller, el)),
      options: () => board.options,
    });

  // bases já abertas: ao ligar, trocam o aviso de "tipo desconhecido" pela visualização; ao desligar, soltam a view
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
      if (c.view && own.has(c.view.type)) {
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

function unavailable(type: string, controller: QueryController, el: HTMLElement, reason: string): BasesView {
  class Unavailable extends BasesView {
    type = type;
    constructor() {
      super(controller);
      el.createDiv({ cls: "wi-bases-error", text: `Visualização de itens indisponível: ${reason} Os blocos items e o hub continuam funcionando.` });
    }
    onDataUpdated(): void {}
  }
  return new Unavailable();
}
