// Integração experimental com o Bases, isolada do resto: os blocos `items` e o hub antigo não dependem dela.
import { BasesView, Component, Notice, type BasesViewConfig, type BasesViewFactory, type Editor, type QueryController } from "obsidian";
import type WorkItemsPlugin from "../main";
import { BOARDS, boardView, type Board } from "./boards";
import { basesEnabled, canRememberView, hideFromOtherBases, nativeTableClass, nativeTableRegistration, onBasesToggle, offerOnlyOurViews, openControllers, type NativeController, type NativeTableClass } from "./internals";
import { remountHubs } from "./hub";
import { rememberView } from "./last-view";
import type { BaseStates } from "./source";
import { TABLE_OPTION, TABLE_VIEW, itemsTableClass } from "./table";
import { GANTT_TYPE, newBase, newViewGroups, newViewOrder, projectBase } from "./templates";

/** Liga a integração e acompanha o Bases: ao ser desligado, ele esquece as nossas visualizações. */
export function registerBases(plugin: WorkItemsPlugin): void {
  const { app } = plugin;
  let part: Component | null = null;
  const sync = () => {
    if (part) plugin.removeChild(part);
    part = basesEnabled(app) ? plugin.addChild(new Component()) : null;
    if (part) integrate(plugin, part);
  };
  sync();
  plugin.register(
    onBasesToggle(app, () => {
      sync();
      remountHubs(plugin);
    }),
  );
}

/** Tudo o que só vale com o Bases ligado; `part` sai quando ele é desligado. */
function integrate(plugin: WorkItemsPlugin, part: Component): void {
  const { app } = plugin;
  // Obsidian anterior ao 1.10, ou Bases desligado
  if (typeof plugin.registerBasesView !== "function") return;
  const native = nativeTableRegistration(app);
  const states: BaseStates = new WeakMap();
  const own = new Set([TABLE_VIEW, ...BOARDS.map((b) => b.type)]);

  const prepared = new Map<QueryController, () => void>();
  /** O que vale para a base inteira, e não só para a visualização aberta. */
  const prepare = (controller: QueryController) => {
    // bases fechadas não avisam: saem quando outra abre
    for (const [c, stop] of prepared)
      if (c !== controller && !(c as NativeController).viewHeaderEl.isConnected) {
        stop();
        prepared.delete(c);
      }
    const c = controller as NativeController;
    if (prepared.has(c)) return;
    const stops = [offerOnlyOurViews(app, c, own, TABLE_VIEW, newViewOrder, (type) => newViewGroups(type, plugin.ownStatuses()))];
    if (canRememberView(c)) stops.push(rememberView(plugin, c));
    prepared.set(c, () => stops.forEach((stop) => stop()));
  };
  part.register(() => prepared.forEach((stop) => stop()));

  const factoryOf =
    (type: string, create: (...args: Parameters<BasesViewFactory>) => BasesView): BasesViewFactory =>
    (controller, el) => {
      try {
        const view = create(controller, el);
        prepare(controller);
        return view;
      } catch (e) {
        console.error("[work-items]", e);
        el.empty();
        return unavailable(type, controller, el, e instanceof Error ? e.message : String(e));
      }
    };
  const tableOf = (type: string, timeline: boolean) => {
    let Table: NativeTableClass | null = null;
    return factoryOf(type, (controller, el) => {
      if (!native) throw new Error("a tabela nativa do Bases não foi encontrada.");
      Table ??= itemsTableClass(nativeTableClass(native.factory, controller), plugin, states, type, timeline);
      return new Table(controller, el);
    });
  };
  if (!plugin.registerBasesView(TABLE_VIEW, { name: "Tabela", icon: "folder-kanban", factory: tableOf(TABLE_VIEW, false), options: native?.options })) return;
  const optionsOf = (board: Board) => (config: BasesViewConfig) => (board.type === GANTT_TYPE ? [...board.options, TABLE_OPTION, ...(native?.options?.(config) ?? [])] : board.options);
  for (const board of BOARDS)
    plugin.registerBasesView(board.type, {
      name: board.name,
      icon: board.icon,
      factory: board.type === GANTT_TYPE ? tableOf(board.type, true) : factoryOf(board.type, (controller, el) => boardView(plugin, states, board, controller, el)),
      options: optionsOf(board),
    });
  hideFromOtherBases(app, own);

  // bases já abertas: ao ligar, trocam o aviso de "tipo desconhecido" pela visualização; ao desligar, soltam a view
  const refresh = () => {
    for (const c of openControllers(app))
      if (c.error === "view") {
        c.clearError();
        c.update();
      }
  };
  app.workspace.onLayoutReady(refresh);
  part.register(() => {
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
    name: "Criar arquivo .base de itens (experimental)",
    callback: async () => {
      try {
        let path = "Itens.base";
        for (let n = 2; app.vault.getAbstractFileByPath(path); n++) path = `Itens ${n}.base`;
        await app.workspace.getLeaf("tab").openFile(await app.vault.create(path, newBase(plugin.ownStatuses())));
      } catch (e) {
        new Notice(`Não foi possível criar a base: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  });
  plugin.addCommand({
    id: "insert-base",
    name: "Inserir base com os itens deste projeto (experimental)",
    editorCallback: (editor: Editor) => editor.replaceSelection(projectBase(plugin.ownStatuses())),
  });
  part.register(() => ["new-base", "insert-base"].forEach((id) => plugin.removeCommand(id)));
}

function unavailable(type: string, controller: QueryController, el: HTMLElement, reason: string): BasesView {
  class Unavailable extends BasesView {
    type = type;
    constructor() {
      super(controller);
      el.createDiv({ cls: "wi-bases-error", text: `Visualização de itens indisponível: ${reason} Os blocos items e o hub antigo continuam funcionando.` });
    }
    onDataUpdated(): void {}
  }
  return new Unavailable();
}
