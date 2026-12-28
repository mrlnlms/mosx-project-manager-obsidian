// Numa aba própria o Obsidian já lembra a visualização da base; dentro de uma nota ele volta sempre à primeira.
import type WorkItemsPlugin from "../main";
import type { NativeController } from "./internals";

/** Reabre a base de uma nota na última visualização usada. Devolve como parar. */
export function rememberView(plugin: WorkItemsPlugin, c: NativeController): () => void {
  const key = () => `base:${c.getCurrentFile()?.path ?? ""}#${c.getQueryViewNames().join("|")}`;
  const save = () => {
    const i = c.getQueryViewNames().indexOf(c.viewName);
    if (i >= 0 && i !== plugin.getTab(key())) plugin.setTab(key(), i);
  };
  // depois que o Bases terminar de montar a visualização que nos criou
  const start = window.setTimeout(() => {
    if (!c.viewHeaderEl.closest(".block-language-base, .bases-embed")) return;
    const names = c.getQueryViewNames();
    const last = names[plugin.getTab(key())];
    if (last && c.viewName === names[0]) c.selectView(last);
    c.events.on("view-changed", save);
  }, 0);
  return () => {
    window.clearTimeout(start);
    c.events.off("view-changed", save);
  };
}
