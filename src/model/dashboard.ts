// O que cada cartão do Início mostra. Puro.
import { addDays, dayOf, diffDays, parseDate, timeOf } from "./dates";
import { isOverdue } from "./query";
import { isWork, type ItemIndex } from "./tree";
import { insights, type Insight } from "./insights";
import type { Item, Status } from "./types";

export const WEEK_DAYS = 7;
/** Em andamento ou bloqueado sem nenhuma alteração por este tempo: parado. */
export const STALE_DAYS = 10;

export interface Progress {
  item: Item;
  /** Tarefas e reuniões em qualquer nível, sem as canceladas. */
  done: number;
  total: number;
  overdue: number;
}

export interface Group extends Progress {
  /** O que a leitura do cronograma diz que pede ação, do mais urgente ao menos; vazio = em dia. */
  alerts: Insight[];
}

export interface Dashboard {
  /** Projetos em aberto, dos que mais precisam de atenção aos em dia; dentro de um item, as atividades dele. */
  groups: Group[];
  /** Tarefas e reuniões por status, só os que têm alguma. */
  byStatus: Map<Status, Item[]>;
  overdue: Item[];
  today: Item[];
  week: Item[];
  doing: Item[];
  /** Já começaram e ninguém mexe há dias, do mais esquecido ao menos. */
  stale: { item: Item; touched: string }[];
  /** Feitos nos últimos dias, o mais recente primeiro. */
  finished: Item[];
  /** Sem fim, com ou sem início: nada diz quando cobrar. */
  openEnded: Item[];
}

/** Primeira data do item (início ou fim) entre dois dias, inclusive. */
export function dateWithin(item: Item, from: string, to: string): string | null {
  return [item.start, item.end].find((d): d is string => !!d && dayOf(d) >= from && dayOf(d) <= to) ?? null;
}

export function progress(index: ItemIndex, item: Item, today: string): Progress {
  const inside = index.subtree(item.id).filter(isWork);
  return { item, done: inside.filter((i) => index.isDone(i.status)).length, total: inside.length, overdue: inside.filter((i) => isOverdue(index, i, today)).length };
}

export function dashboard(index: ItemIndex, items: Item[], rootId: string | null, today: string): Dashboard {
  const open = items.filter((i) => index.isOpen(i.status));
  const work = open.filter((i) => i.type !== "project");
  const tomorrow = addDays(today, 1);
  const limit = addDays(today, WEEK_DAYS);
  const byDate = (date: (i: Item) => string | null) => (a: Item, b: Item) =>
    (date(a) ?? "9").localeCompare(date(b) ?? "9") || a.title.localeCompare(b.title, "pt");

  const overdue = work.filter((i) => isOverdue(index, i, today));
  const rest = work.filter((i) => !isOverdue(index, i, today));
  const byStatus = new Map<Status, Item[]>();
  for (const i of items)
    if (i.type === "task" || i.type === "meeting") {
      const same = byStatus.get(i.status);
      if (same) same.push(i);
      else byStatus.set(i.status, [i]);
    }
  // prazo vencido vem antes de tudo, do mais antigo ao mais novo
  const expired = ({ item }: Group) => (isOverdue(index, item, today) && item.end ? dayOf(item.end) : "9");
  const urgency = ({ alerts }: Group) => alerts.reduce((n, a) => n + (a.tone === "bad" ? 100 : 1), 0);
  const isToday = (i: Item) => dateWithin(i, today, today) !== null;
  // atividade não está parada se algo dentro dela andou
  const touchedAt = (i: Item) => index.subtree(i.id).reduce((d, x) => (x.updated > d ? x.updated : d), i.updated);
  const since = addDays(today, 1 - WEEK_DAYS);
  return {
    byStatus,
    groups: open
      .filter((i) => i.id !== rootId && i.type === (rootId === null ? "project" : "activity"))
      .map((i): Group => ({ ...progress(index, i, today), alerts: insights(index, i, today).filter((a) => a.tone === "bad" || a.tone === "warn") }))
      .sort((a, b) => expired(a).localeCompare(expired(b)) || urgency(b) - urgency(a) || byDate((i) => i.end)(a.item, b.item)),
    overdue: overdue.sort(byDate((i) => i.end)),
    today: rest.filter(isToday).sort(byDate((i) => dateWithin(i, today, today))),
    week: rest.filter((i) => !isToday(i) && dateWithin(i, tomorrow, limit)).sort(byDate((i) => dateWithin(i, tomorrow, limit))),
    doing: work.filter((i) => i.status === "doing").sort(byDate((i) => i.end)),
    stale: work
      .filter((i) => i.type !== "meeting" && i.status !== "todo")
      .map((item) => ({ item, touched: touchedAt(item) }))
      .filter(({ touched }) => touched && diffDays(dayOf(touched), today) >= STALE_DAYS)
      .sort((a, b) => a.touched.localeCompare(b.touched)),
    finished: items
      .filter((i) => i.id !== rootId && index.isDone(i.status) && i.done_at && dayOf(i.done_at) >= since)
      .sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? "")),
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
