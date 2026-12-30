// O que o Cronograma diz do item, em frases, no painel lateral.
import { setIcon } from "obsidian";
import type WorkItemsPlugin from "../main";
import { insights, type Insight } from "../model/insights";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";

export const INSIGHT_ICONS: Record<Insight["tone"], string> = { bad: "circle-alert", warn: "triangle-alert", good: "circle-check", info: "info" };

export function renderInsights(parent: HTMLElement, item: Item, plugin: WorkItemsPlugin, today: string): void {
  const list = insights(plugin.store.index, item, today);
  if (!list.length) return;
  const box = parent.createEl("ul", { cls: "wi-insights", attr: { "aria-label": "Leitura do cronograma" } });
  for (const { tone, text } of list) {
    const line = box.createEl("li", { cls: `wi-insight mod-${tone}` });
    setIcon(line.createSpan({ cls: "wi-insight-icon" }), INSIGHT_ICONS[tone]);
    const words = line.createSpan();
    for (const part of text) {
      if (typeof part === "string") {
        words.appendText(part);
        continue;
      }
      const link = words.createEl("a", { text: part.title, href: "#", attr: { "data-id": part.id } });
      link.addEventListener("click", (e) => {
        e.preventDefault();
        void editItem(plugin, part);
      });
    }
  }
}
