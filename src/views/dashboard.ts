// Início: cartões com o que pede atenção. Só mostra e abre; editar é no painel lateral, e criar é numa janela.
import { setIcon } from "obsidian";
import { addDays, dayOf } from "../model/dates";
import { STALE_DAYS, WEEK_DAYS, dashboard, dateWithin, relativeDay, type Group } from "../model/dashboard";
import type { Insight } from "../model/insights";
import { isOverdue } from "../model/query";
import type { Item } from "../model/types";
import { DayListModal } from "../ui/day-list";
import { NewItemModal } from "../ui/new-item";
import { StatusesModal } from "../ui/statuses";
import { INSIGHT_ICONS } from "./item-insights";
import { addButton, toolbarButton } from "./draft";
import { creatableTypes, opensInPanel, orphanMark, shortPath, statusBadge, statusKey, statusLabel, typeIcon, visibleType, type ViewContext } from "./shared";

/** Linhas por cartão; o resto abre numa lista. */
const MAX_ROWS = 6;

export function renderDashboard(el: HTMLElement, ctx: ViewContext): void {
  const { plugin, config, state, today, rootId } = ctx;
  const { index } = plugin.store;
  const data = dashboard(index, ctx.rows.map((r) => r.item), rootId, today);

  // na janela dá para escolher o projeto dela
  const here = creatableTypes(ctx);
  const types = (["task", "meeting", "activity", "project"] as const).filter((t) => here.includes(t) || (t === "activity" && rootId === null && visibleType(ctx, t, "")));
  const add = () =>
    new NewItemModal(plugin, {
      types,
      type: types.includes(config.new_type) ? config.new_type : types[0],
      rootId,
      // com filtro de status sem "A fazer", o item nasce no primeiro status do filtro
      status: config.status && !config.status.includes("todo") ? config.status[0] : undefined,
      category: config.category[0],
      onCreate: (item) => {
        // aparece mesmo que o filtro não o mostrasse
        state.filtered.fresh.add(item.id);
        plugin.emitChange();
      },
    }).open();
  const inBar = toolbarButton(ctx, types.length ? add : null);

  const grid = el.createDiv({ cls: "wi-dash" });
  const card = (key: string, name: string, count: number) => {
    const box = grid.createDiv({ cls: "wi-dash-card", attr: { "data-card": key } });
    const head = box.createDiv({ cls: "wi-dash-head" });
    head.createSpan({ cls: "wi-dash-name", text: name });
    head.createSpan({ cls: "wi-dash-count", text: String(count) });
    return { box, head, list: box.createDiv({ cls: "wi-dash-list" }) };
  };
  const more = (box: HTMLElement, name: string, items: Item[]) => {
    if (items.length <= MAX_ROWS) return;
    const b = box.createEl("button", { cls: "wi-dash-more", text: `Mais ${items.length - MAX_ROWS}` });
    b.addEventListener("click", () => open(name, items));
  };
  const date = (parent: HTMLElement, value: string | null, late: boolean) => {
    if (value) parent.createSpan({ cls: `wi-dash-date${late ? " wi-late" : ""}`, text: relativeDay(value, today) });
  };

  const listCard = (key: string, name: string, items: Item[], empty: string, dateOf: (i: Item) => string | null, late = (i: Item) => isOverdue(index, i, today)) => {
    const { box, head, list } = card(key, name, items.length);
    for (const item of items.slice(0, MAX_ROWS)) {
      const row = list.createDiv({ cls: "wi-dash-row" });
      typeIcon(row, item.type);
      const text = row.createDiv({ cls: "wi-dash-text" });
      text.createDiv({ cls: "wi-dash-title", text: item.title });
      const path = shortPath(index, item);
      if (path) text.createDiv({ cls: "wi-dash-path", text: path });
      orphanMark(row, index, item);
      date(row, dateOf(item), late(item));
      opensInPanel(row, item, ctx);
    }
    if (!items.length) list.createDiv({ cls: "wi-dash-empty", text: empty });
    more(box, name, items);
    return { box, head };
  };

  const open = (name: string, items: Item[]) => new DayListModal(plugin.app, plugin, name, items).open();
  drawStatuses(grid.createDiv({ cls: "wi-dash-card wi-dash-statuses", attr: { "data-card": "statuses" } }));

  if (rootId === null || data.groups.length) {
    const name = rootId === null ? "Projetos" : "Atividades";
    const { box, head, list } = card("groups", name, data.groups.length);
    box.addClass("wi-dash-wide");
    const urgent = data.groups.filter((g) => g.alerts.length);
    const bad = urgent.filter((g) => g.alerts[0].tone === "bad");
    for (const [key, text, groups] of [
      ["bad", "com problema", bad],
      ["warn", "para olhar", urgent.filter((g) => !bad.includes(g))],
      ["good", "em dia", data.groups.filter((g) => !g.alerts.length)],
    ] as const) {
      if (!groups.length) continue;
      const b = head.createEl("button", { cls: `wi-dash-chip mod-${key}`, text: `${groups.length} ${text}` });
      b.addEventListener("click", () => open(`${name}: ${text}`, groups.map((g) => g.item)));
    }
    for (const g of urgent.slice(0, MAX_ROWS)) groupRow(list.createDiv({ cls: "wi-dash-group" }), g);
    if (!urgent.length) list.createDiv({ cls: "wi-dash-empty", text: data.groups.length ? "Tudo em dia." : "Nenhum projeto em aberto." });
    more(box, name, urgent.map((g) => g.item));
  }

  /** Quantas tarefas e reuniões há em cada status: a barra dá a proporção, e o nome abre a lista. */
  function drawStatuses(box: HTMLElement): void {
    const head = box.createDiv({ cls: "wi-dash-head" });
    head.createSpan({ cls: "wi-dash-name", text: "Tarefas e reuniões" });
    head.createSpan({ cls: "wi-dash-count", text: String([...data.byStatus.values()].reduce((n, l) => n + l.length, 0)) });
    const manage = head.createEl("button", { cls: "clickable-icon wi-dash-manage", attr: { "aria-label": "Gerenciar status" } });
    setIcon(manage, "settings-2");
    manage.addEventListener("click", () => new StatusesModal(plugin).open());
    const bar = box.createDiv({ cls: "wi-dash-share", attr: { "aria-hidden": "true" } });
    const names = box.createDiv({ cls: "wi-dash-legend" });
    for (const status of plugin.statuses()) {
      const items = data.byStatus.get(status);
      if (!items) continue;
      const key = statusKey(plugin, status);
      const label = statusLabel(status);
      bar.createSpan({ cls: `wi-bar-${key}`, title: `${label}: ${items.length}` }).style.flexGrow = String(items.length);
      const b = names.createEl("button", { cls: "wi-dash-status", attr: { "data-status": status } });
      b.createSpan({ cls: `wi-board-dot wi-badge-${key}` });
      b.createSpan({ text: label });
      b.createSpan({ cls: "wi-dash-count", text: String(items.length) });
      b.addEventListener("click", () => open(label, items));
    }
    if (!data.byStatus.size) names.createDiv({ cls: "wi-dash-empty", text: "Nenhuma tarefa nem reunião." });
  }

  function groupRow(row: HTMLElement, { item, done, total, overdue, alerts }: Group): void {
    const top = row.createDiv({ cls: "wi-dash-group-top" });
    typeIcon(top, item.type);
    top.createSpan({ cls: "wi-dash-title", text: item.title });
    orphanMark(top, index, item);
    date(top, item.end, isOverdue(index, item, today));
    // a frase mais urgente; as outras, na dica e no painel
    const say = ({ text }: Insight) => text.map((t) => (typeof t === "string" ? t : t.title)).join("");
    const line = row.createDiv({ cls: `wi-insight wi-dash-alert mod-${alerts[0].tone}`, title: alerts.map(say).join("\n") });
    setIcon(line.createSpan({ cls: "wi-insight-icon" }), INSIGHT_ICONS[alerts[0].tone]);
    line.createSpan({ text: say(alerts[0]) });
    if (alerts.length > 1) line.createSpan({ cls: "wi-dash-count", text: `+${alerts.length - 1}` });
    const bar = row.createDiv({ cls: "wi-dash-bar" });
    bar.createDiv({ cls: "wi-dash-fill" }).style.width = `${total ? (done / total) * 100 : 0}%`;
    const foot = row.createDiv({ cls: "wi-dash-group-foot" });
    foot.createSpan({ text: total ? `${done} de ${total} feitos` : "Sem tarefas" });
    if (item.status === "blocked") statusBadge(foot, plugin, item.status);
    if (overdue) foot.createSpan({ cls: "wi-late", text: `${overdue} ${overdue === 1 ? "atrasado" : "atrasados"}` });
    opensInPanel(row, item, ctx);
  }

  const { head } = listCard("today", "Hoje", data.today, "Nada para hoje.", (i) => dateWithin(i, today, today));
  if (types.length && !inBar) addButton(head, add).addClass("wi-add-top");
  listCard("overdue", "Atrasados", data.overdue, "Nada atrasado.", (i) => i.end);
  listCard("week", `Próximos ${WEEK_DAYS} dias`, data.week, "Nada marcado.", (i) => dateWithin(i, addDays(today, 1), addDays(today, WEEK_DAYS)));
  listCard("doing", "Fazendo", data.doing, "Nada em andamento.", (i) => i.end);
  // a data é a da última alteração: não é atraso
  const touched = new Map(data.stale.map((s) => [s.item, s.touched]));
  const { box: stale } = listCard("stale", "Parados", data.stale.map((s) => s.item), "Nada parado.", (i) => dayOf(touched.get(i) ?? i.updated), () => false);
  stale.title = `Já começaram, e nada mudou neles há ${STALE_DAYS} dias ou mais. A data é a da última alteração.`;
  listCard("openEnded", "Sem prazo", data.openEnded, "Tudo tem prazo.", (i) => i.start);
  const { box: finished } = listCard("finished", `Feitos nos últimos ${WEEK_DAYS} dias`, data.finished, "Nada concluído no período.", (i) => i.done_at && dayOf(i.done_at));
  finished.addClass("wi-dash-wide");
}
