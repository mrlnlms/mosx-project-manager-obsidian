// O que o Cronograma diz do item, em frases. No painel, tudo num callout; no hub, os avisos do item ao lado das propriedades e os do que está dentro na Visão geral.
import { setIcon } from "obsidian";
import type WorkItemsPlugin from "../main";
import { insights, type Insight, type NoticePlace } from "../model/insights";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import { partTitle, type Fold } from "./item-summary";

export const INSIGHT_ICONS: Record<Insight["tone"], string> = { bad: "circle-alert", warn: "triangle-alert", good: "circle-check", info: "info" };
/** O tipo de callout, que dá a cor. */
const CALLOUTS: Record<Insight["tone"], string> = { bad: "error", warn: "warning", good: "success", info: "info" };

/** Os que falam do que está dentro do item; os dele ficam ao lado de cada propriedade. */
function insideOnly(list: Insight[]): Insight[] {
  return list.filter((i) => !i.own && !i.empty);
}

/** Na Visão geral: só o que é de dentro. */
export function renderInside(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin, today: string): void {
  const list = insideOnly(insights(plugin.store.index, item, today));
  if (!list.length) return;
  partTitle(parent, "Leitura do cronograma");
  fillInsights(parent.createEl("ul", { cls: "wi-insight-list" }), list, plugin);
}

const isProblem = (i: Insight) => i.tone === "bad" || i.tone === "warn";

/** Quantos problemas há dentro do item. */
export function problemsInside(plugin: WorkItemsPlugin, item: Item, today: string): number {
  return insideOnly(insights(plugin.store.index, item, today)).filter(isProblem).length;
}

/** Os avisos do próprio item, cada um ao lado da propriedade de que fala. `brief`: o problema mais urgente, para quando elas estão recolhidas. */
export function propertyNotices(item: Item, plugin: WorkItemsPlugin, today: string): { beside(at: NoticePlace, value: HTMLElement): void; brief(parent: HTMLElement): void } {
  const list = insights(plugin.store.index, item, today).filter((i) => i.own);
  const line = (box: HTMLElement, { tone, text, own }: Insight, links: boolean) => {
    const el = box.createSpan({ cls: `wi-insight wi-prop-notice mod-${tone}`, attr: { "aria-label": text.map((t) => (typeof t === "string" ? t : t.title)).join("") } });
    setIcon(el.createSpan({ cls: "wi-insight-icon" }), INSIGHT_ICONS[tone]);
    fillWords(el.createSpan(), own?.text ?? text, links ? plugin : null);
  };
  return {
    beside: (at, value) => {
      const here = list.filter((i) => i.own?.at === at);
      if (!here.length) return;
      const box = value.createDiv({ cls: "wi-prop-notices" });
      for (const i of here) line(box, i, true);
    },
    brief: (parent) => {
      const worst = list.find(isProblem);
      if (worst) line(parent, worst, false);
    },
  };
}

/** Num callout que recolhe, com tudo: os do item e os do que está dentro. */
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
