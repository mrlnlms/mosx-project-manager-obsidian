// Editor Markdown do Obsidian (Live Preview) fora de uma nota. Usa API interna, toda aqui; conferido no Obsidian 1.16.2.
import { Component, type App, type Editor, type TFile } from "obsidian";

interface NativeEditor extends Component {
  editor: Editor;
  editorEl: HTMLElement;
  set(text: string): void;
  destroy(): void;
  onUpdate(update: unknown, changed: boolean): void;
}

interface EditorOwner {
  app: App;
  file: TFile | null;
  editor?: Editor;
  editMode?: NativeEditor;
  getMode(): string;
  onMarkdownScroll(): void;
}

type NativeEditorClass = new (app: App, el: HTMLElement, owner: EditorOwner) => NativeEditor;

interface EmbedProbe extends Component {
  editable: boolean;
  showEditor(): void;
  editMode?: NativeEditor;
}

type InternalApp = App & {
  embedRegistry?: { embedByExtension?: { md?: (ctx: { app: App; containerEl: HTMLElement; state: object }, file: null, subpath: string) => EmbedProbe } };
};

/** A classe do editor não é exportada: vem de um embed editável que nunca vai para a tela. */
function editorClass(app: App): NativeEditorClass | null {
  const probe = (app as InternalApp).embedRegistry?.embedByExtension?.md?.({ app, containerEl: createDiv(), state: {} }, null, "");
  if (!probe) return null;
  try {
    probe.load();
    probe.editable = true;
    probe.showEditor();
    if (!probe.editMode) return null;
    // o editor do embed herda do genérico, que é o que serve sem um arquivo por trás
    const base = Object.getPrototypeOf(Object.getPrototypeOf(probe.editMode)) as { constructor: NativeEditorClass; set?: unknown; destroy?: unknown; onUpdate?: unknown };
    return [base.set, base.destroy, base.onUpdate].every((f) => typeof f === "function") ? base.constructor : null;
  } finally {
    probe.unload();
  }
}

export interface MarkdownField {
  value: string;
  placeholder: string;
  /** Ao sair do editor ou ao ele ser desmontado com texto novo. Devolve false se foi recusado. */
  save: (value: string) => boolean;
}

/** Põe o editor em `el`, enquanto `parent` viver. Devolve false se esta versão do Obsidian não permitir. */
export function markdownEditor(app: App, parent: Component, el: HTMLElement, field: MarkdownField): boolean {
  try {
    const Native = editorClass(app);
    if (!Native) return false;
    const owner: EditorOwner = { app, file: null, getMode: () => "source", onMarkdownScroll: () => {} };
    let saved = field.value;
    let text = field.value;
    const mark = () => el.toggleClass("is-empty", !text);

    class FieldEditor extends Native {
      override onUpdate(update: unknown, changed: boolean): void {
        super.onUpdate(update, changed);
        if (!changed) return;
        text = this.editor.getValue();
        mark();
      }
      override onunload(): void {
        commit();
        super.onunload();
        const active: unknown = app.workspace.activeEditor;
        if (active === owner) app.workspace.activeEditor = null;
        this.destroy();
      }
    }
    const commit = () => {
      if (text === saved) return;
      const next = text;
      if (field.save(next)) saved = next;
    };
    el.dataset.placeholder = field.placeholder;
    const editor = new FieldEditor(app, el, owner);
    owner.editMode = editor;
    owner.editor = editor.editor;
    editor.set(field.value);
    text = saved = field.value;
    mark();
    parent.addChild(editor);
    editor.registerDomEvent(el, "focusout", (e) => {
      if (!(e.relatedTarget instanceof Node) || !el.contains(e.relatedTarget)) commit();
    });
    return true;
  } catch (e) {
    console.warn("[work-items] editor Markdown indisponível; usando campo de texto.", e);
    el.empty();
    return false;
  }
}
