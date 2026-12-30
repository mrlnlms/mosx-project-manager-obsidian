// O que o Cronograma diz do item, em frases. No painel, num callout; no hub, na propriedade Avisos.
import { setIcon } from "obsidian";
import type WorkItemsPlugin from "../main";
import { insights, type Insight } from "../model/insights";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import type { Fold } from "./item-summary";

export const INSIGHT_ICONS: Record<Insight["tone"], string> = { bad: "circle-alert", warn: "triangle-alert", good: "circle-check", info: "info" };
/** O tipo de callout, que dá a cor. */
const CALLOUTS: Record<Insight["tone"], string> = { bad: "error", warn: "warning", good: "success", info: "info" };

/** Os avisos como uma propriedade do item. `brief`: o problema mais urgente, para quando elas estão recolhidas. null: nada a dizer. */
export function noticesProperty(item: Item, plugin: WorkItemsPlugin, today: string): { fill(value: HTMLElement): void; brief(parent: HTMLElement): void } | null {
  // a página já mostra que não há nada dentro
  const list = insights(plugin.store.index, item, today).filter((i) => !i.empty);
  if (!list.length) return null;
  return {
    fill: (value) => fillInsights(value.createEl("ul", { cls: "wi-insight-list" }), list, plugin),
    brief: (parent) => {
      const worst = list.find((i) => i.tone === "bad" || i.tone === "warn");
      if (!worst) return;
      const el = parent.createSpan({ cls: `wi-insight mod-${worst.tone}` });
      setIcon(el.createSpan({ cls: "wi-insight-icon" }), INSIGHT_ICONS[worst.tone]);
      fillWords(el.createSpan(), worst.text, null);
    },
  };
}

/** Num callout que recolhe. */
export function renderInsights(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin, today: string, state: Fold): void {
  const list = insights(plugin.store.index, item, today);
  if (!list.length) return;
  // vêm da mais urgente para a menos: a primeira diz a cor
  const { tone: worst } = list[0];
  const total = list.length === 1 ? "1 aviso" : `${list.length} avisos`;
  const callout = parent.createDiv({ cls: "callout is-collapsible wi-insights", attr: { "data-callout": CALLOUTS[worst] } });
  const head = callout.createDiv({ cls: "callout-title", attr: { role: "button", tabindex: "0", "data-wi-key": "fold:Cronograma" } });
  setIcon(head.createDiv({ cls: "callout-icon" }), INSIGHT_ICONS[worst]);
  head.createDiv({ cls: "callout-title-inner", text: "Cronograma" });
  const count = head.createSpan({ cls: "wi-insights-count", text: String(list.length), attr: { "aria-label": total } });
  const arrow = head.createDiv({ cls: "callout-fold" });
  setIcon(arrow, "chevron-down");
  const box = callout.createEl("ul", { cls: "callout-content wi-insight-list" });
  const show = () => {
    callout.toggleClass("is-collapsed", state.closed);
    arrow.toggleClass("is-collapsed", state.closed);
    head.setAttr("aria-expanded", String(!state.closed));
    count.toggleClass("wi-hidden", !state.closed);
    box.toggleClass("wi-hidden", state.closed);
  };
  const toggle = () => {
    state.closed = !state.closed;
    show();
    state.changed?.();
  };
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", (e) => {
    if (e.key === "Enter") toggle();
  });
  show();
  fillInsights(box, list, plugin);
}

function fillInsights(box: HTMLElement, list: Insight[], plugin: WorkItemsPlugin): void {
  for (const { tone, text } of list) {
    const line = box.createEl("li", { cls: `wi-insight mod-${tone}` });
    setIcon(line.createSpan({ cls: "wi-insight-icon" }), INSIGHT_ICONS[tone]);
    fillWords(line.createSpan(), text, plugin);
  }
}

/** Sem o plugin, os itens citados são só o nome. */
function fillWords(words: HTMLElement, text: Insight["text"], plugin: WorkItemsPlugin | null): void {
  for (const part of text) {
    if (typeof part === "string" || !plugin) {
      words.appendText(typeof part === "string" ? part : part.title);
      continue;
    }
    const link = words.createEl("a", { text: part.title, href: "#", attr: { "data-id": part.id } });
    link.addEventListener("click", (e) => {
      e.preventDefault();
      void editItem(plugin, part);
    });
  }
}
