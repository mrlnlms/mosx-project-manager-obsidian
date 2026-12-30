// O que cada cartão do Início mostra. Puro.
import { addDays, dayOf, diffDays, parseDate, timeOf } from "./dates";
import { isOverdue } from "./query";
import { isWork, type ItemIndex } from "./tree";
import type { Item } from "./types";

export const WEEK_DAYS = 7;

export interface Progress {
  item: Item;
  /** Tarefas e reuniões em qualquer nível, sem as canceladas. */
  done: number;
  total: number;
  overdue: number;
}

export interface Dashboard {
  /** Projetos em aberto; dentro de um item, as atividades dele. */
  groups: Progress[];
  overdue: Item[];
  today: Item[];
  week: Item[];
  doing: Item[];
  blocked: Item[];
  /** Sem fim, com ou sem início: nada diz quando cobrar. */
  openEnded: Item[];
}

const isOpen = (i: Item) => i.status === "todo" || i.status === "doing" || i.status === "blocked";

/** Primeira data do item (início ou fim) entre dois dias, inclusive. */
export function dateWithin(item: Item, from: string, to: string): string | null {
  return [item.start, item.end].find((d): d is string => !!d && dayOf(d) >= from && dayOf(d) <= to) ?? null;
}

export function progress(index: ItemIndex, item: Item, today: string): Progress {
  const inside = index.subtree(item.id).filter(isWork);
  return { item, done: inside.filter((i) => i.status === "done").length, total: inside.length, overdue: inside.filter((i) => isOverdue(i, today)).length };
}

export function dashboard(index: ItemIndex, items: Item[], rootId: string | null, today: string): Dashboard {
  const open = items.filter(isOpen);
  const work = open.filter((i) => i.type !== "project");
  const tomorrow = addDays(today, 1);
  const limit = addDays(today, WEEK_DAYS);
  const byDate = (date: (i: Item) => string | null) => (a: Item, b: Item) =>
    (date(a) ?? "9").localeCompare(date(b) ?? "9") || a.title.localeCompare(b.title, "pt");

  const overdue = work.filter((i) => isOverdue(i, today));
  const rest = work.filter((i) => !isOverdue(i, today));
  const isToday = (i: Item) => dateWithin(i, today, today) !== null;
  return {
    groups: open
      .filter((i) => i.id !== rootId && i.type === (rootId === null ? "project" : "activity"))
      .map((i) => progress(index, i, today))
      .sort((a, b) => byDate((i) => i.end)(a.item, b.item)),
    overdue: overdue.sort(byDate((i) => i.end)),
    today: rest.filter(isToday).sort(byDate((i) => dateWithin(i, today, today))),
    week: rest.filter((i) => !isToday(i) && dateWithin(i, tomorrow, limit)).sort(byDate((i) => dateWithin(i, tomorrow, limit))),
    doing: work.filter((i) => i.status === "doing").sort(byDate((i) => i.end)),
    blocked: work.filter((i) => i.status === "blocked").sort(byDate((i) => i.end)),
    openEnded: work.filter((i) => !i.end).sort(byDate((i) => i.start)),
  };
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "hoje 09:00", "amanhã", "há 3 dias", "qua 30/12". */
export function relativeDay(date: string, today: string): string {
  const n = diffDays(today, date);
  const [y, m, d] = dayOf(date).split("-");
  const time = timeOf(date);
  if (n < -1) return `há ${-n} dias`;
  const year = y === today.slice(0, 4) || n <= WEEK_DAYS ? "" : `/${y}`;
  const day = n === -1 ? "ontem" : n === 0 ? "hoje" : n === 1 ? "amanhã" : `${WEEKDAYS[parseDate(date).getDay()]} ${d}/${m}${year}`;
  return time ? `${day} ${time}` : day;
}
