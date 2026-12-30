// Início: cartões com o que pede atenção. Só mostra e abre; editar é no painel lateral, e criar é numa janela.
import { addDays } from "../model/dates";
import { WEEK_DAYS, dashboard, dateWithin, relativeDay, type Progress } from "../model/dashboard";
import { isOverdue } from "../model/query";
import type { Item } from "../model/types";
import { DayListModal } from "../ui/day-list";
import { NewItemModal } from "../ui/new-item";
import { addButton, toolbarButton } from "./draft";
import { creatableTypes, opensInPanel, orphanMark, shortPath, statusBadge, typeIcon, visibleType, type ViewContext } from "./shared";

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
    b.addEventListener("click", () => new DayListModal(plugin.app, plugin, name, items).open());
  };
  const date = (parent: HTMLElement, value: string | null, late: boolean) => {
    if (value) parent.createSpan({ cls: `wi-dash-date${late ? " wi-late" : ""}`, text: relativeDay(value, today) });
  };

  const listCard = (key: string, name: string, items: Item[], empty: string, dateOf: (i: Item) => string | null) => {
    const { box, head, list } = card(key, name, items.length);
    for (const item of items.slice(0, MAX_ROWS)) {
      const row = list.createDiv({ cls: "wi-dash-row" });
      typeIcon(row, item.type);
      const text = row.createDiv({ cls: "wi-dash-text" });
      text.createDiv({ cls: "wi-dash-title", text: item.title });
      const path = shortPath(index, item);
      if (path) text.createDiv({ cls: "wi-dash-path", text: path });
      orphanMark(row, index, item);
      date(row, dateOf(item), isOverdue(item, today));
      opensInPanel(row, item, ctx);
    }
    if (!items.length) list.createDiv({ cls: "wi-dash-empty", text: empty });
    more(box, name, items);
    return { head };
  };

  if (rootId === null || data.groups.length) {
    const name = rootId === null ? "Projetos" : "Atividades";
    const { box, list } = card("groups", name, data.groups.length);
    box.addClass("wi-dash-wide");
    for (const g of data.groups.slice(0, MAX_ROWS)) groupRow(list.createDiv({ cls: "wi-dash-group" }), g);
    if (!data.groups.length) list.createDiv({ cls: "wi-dash-empty", text: "Nenhum projeto em aberto." });
    more(box, name, data.groups.map((g) => g.item));
  }

  function groupRow(row: HTMLElement, { item, done, total, overdue }: Progress): void {
    const top = row.createDiv({ cls: "wi-dash-group-top" });
    typeIcon(top, item.type);
    top.createSpan({ cls: "wi-dash-title", text: item.title });
    orphanMark(top, index, item);
    date(top, item.end, isOverdue(item, today));
    const bar = row.createDiv({ cls: "wi-dash-bar" });
    bar.createDiv({ cls: "wi-dash-fill" }).style.width = `${total ? (done / total) * 100 : 0}%`;
    const foot = row.createDiv({ cls: "wi-dash-group-foot" });
    foot.createSpan({ text: total ? `${done} de ${total} feitos` : "Sem tarefas" });
    if (item.status === "blocked") statusBadge(foot, item.status);
    if (overdue) foot.createSpan({ cls: "wi-late", text: `${overdue} ${overdue === 1 ? "atrasado" : "atrasados"}` });
    opensInPanel(row, item, ctx);
  }

  const { head } = listCard("today", "Hoje", data.today, "Nada para hoje.", (i) => dateWithin(i, today, today));
  if (types.length && !inBar) addButton(head, add).addClass("wi-add-top");
  listCard("overdue", "Atrasados", data.overdue, "Nada atrasado.", (i) => i.end);
  listCard("week", `Próximos ${WEEK_DAYS} dias`, data.week, "Nada marcado.", (i) => dateWithin(i, addDays(today, 1), addDays(today, WEEK_DAYS)));
  listCard("doing", "Fazendo", data.doing, "Nada em andamento.", (i) => i.end);
  listCard("blocked", "Bloqueados", data.blocked, "Nada bloqueado.", (i) => i.end);
  listCard("openEnded", "Sem prazo", data.openEnded, "Tudo tem prazo.", (i) => i.start);
}
