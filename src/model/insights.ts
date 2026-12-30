// O que o Cronograma mostra de um item, em frases: prazo, folga, buracos, atrasos, dependências e ritmo. Só leitura. Puro.
import { dependencyConflict } from "./calendar";
import { addDays, dayOf, diffDays } from "./dates";
import { planOf, slackDays } from "./plan";
import { isOverdue } from "./query";
import { slotDays } from "./slots";
import { isWork, type ItemIndex } from "./tree";
import type { Item } from "./types";

/** Do mais urgente ao que é só informação. */
const TONES = ["bad", "warn", "good", "info"] as const;

export interface Insight {
  tone: (typeof TONES)[number];
  /** Texto e, no meio dele, os itens citados. */
  text: (string | Item)[];
  /** Só diz que não há nada dentro. */
  empty?: boolean;
}

/** Menor intervalo sem nada marcado que vale dizer, em dias. */
const GAP_DAYS = 7;
/** Diferença entre o tempo passado e o que está feito que vale dizer. */
const PACE_GAP = 0.2;
/** Com menos itens, a porcentagem feita não diz nada. */
const PACE_MIN = 4;
/** Mais curto que isso, terminar junto é normal. */
const CRUNCH_SPAN = 21;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const days = (n: number) => count(n, "dia", "dias");
const percent = (n: number) => `${Math.round(n * 100)}%`;

export function insights(index: ItemIndex, item: Item, today: string): Insight[] {
  const stopped = [item, ...index.pathOf(item.id).ancestors].some((i) => i.status === "paused" || i.status === "cancelled");
  if (stopped) return [];
  const out: Insight[] = [];
  const add = (tone: Insight["tone"], ...text: Insight["text"]) => out.push({ tone, text });
  const work = index.subtree(item.id).filter(isWork);
  const left = work.filter((i) => !index.isDone(i.status));
  if (index.isDone(item.status)) {
    if (left.length) add("warn", `Está como feito, mas há ${count(left.length, "item em aberto", "itens em aberto")} dentro.`);
    return out;
  }
  const date = (d: string) => {
    const [y, m, day] = dayOf(d).split("-");
    return `${day}/${m}${y === today.slice(0, 4) ? "" : `/${y}`}`;
  };
  const allDone = work.length > 0 && !left.length;
  if (allDone) add("good", "Tudo dentro está feito. Já dá para marcar como feito.");

  // o próprio item
  const late = isOverdue(index, item, today);
  if (late && item.end) {
    const ago = days(diffDays(dayOf(item.end), today));
    if (item.type === "meeting") add("bad", `A reunião foi há ${ago} e continua em aberto.`);
    else add("bad", `O prazo venceu há ${ago}${left.length ? `, com ${left.length} de ${count(work.length, "item", "itens")} em aberto` : ""}.`);
  } else if (item.type !== "meeting" && item.status === "todo" && item.start && dayOf(item.start) < today)
    add("warn", `Devia ter começado há ${days(diffDays(dayOf(item.start), today))} e continua em A fazer.`);
  for (const pre of index.dependencies(item.id)) {
    if (dependencyConflict(pre, item)) add("bad", "Começa antes de ", pre, " terminar.");
    else if (isOverdue(index, pre, today)) add("bad", "Depende de ", pre, ", que está atrasado.");
  }
  if (allDone) return out;

  const plan = planOf(index, item);
  if (!plan) {
    if (item.type === "project" || item.type === "activity") out.push({ tone: "info", empty: true, text: [item.end ? "Ainda não há nada planejado dentro." : "Sem prazo e sem nada planejado dentro."] });
    return sorted(out);
  }

  // prazo × planejado
  const slack = slackDays(item, plan);
  if (plan.end && slack !== null) {
    if (slack < 0) {
      const last = work.find((i) => dayOf(i.end ?? i.start ?? slotDays(i).pop()?.to ?? "") === plan.end);
      add("bad", `O planejado passa ${days(-slack)} do prazo${last ? ", por causa de " : ""}`, ...(last ? [last] : []), ".");
    } else if (!late) {
      if (slack) add("good", `Folga de ${days(slack)}: o planejado termina em ${date(plan.end)}.`);
      else add("info", "Sem folga: o planejado termina no dia do prazo.");
    }
  } else if (plan.end) add("info", `Sem prazo. O planejado termina em ${date(plan.end)}.`);
  else if (!item.end) add("info", "Sem prazo.");
  if (item.start && plan.start) {
    const early = diffDays(plan.start, dayOf(item.start));
    if (early > 0) add("warn", `O planejado começa ${days(early)} antes do início marcado.`);
    else if (-early >= GAP_DAYS && plan.start > today) add("info", `Nada planejado nos primeiros ${days(-early)}.`);
  }
  if (plan.undated) add("warn", `${count(plan.undated, "item sem data", "itens sem data")}: ${plan.undated === 1 ? "não entra" : "não entram"} nesta conta de prazo.`);

  // o que está dentro
  const overdue = left.filter((i) => isOverdue(index, i, today)).sort((a, b) => (a.end ?? "").localeCompare(b.end ?? ""));
  if (overdue.length) {
    const ago = days(diffDays(dayOf(overdue[0].end ?? today), today));
    if (overdue.length === 1) add("bad", overdue[0], ` está atrasado há ${ago}.`);
    else add("bad", `${overdue.length} itens atrasados. O mais antigo é `, overdue[0], `, há ${ago}.`);
  }
  const clashes = index.subtree(item.id).filter((i) => !index.isDone(i.status) && i.status !== "cancelled" && index.dependencies(i.id).some((pre) => dependencyConflict(pre, i)));
  if (clashes.length) {
    const pre = index.dependencies(clashes[0].id).find((p) => dependencyConflict(p, clashes[0]));
    if (clashes.length === 1 && pre) add("bad", clashes[0], " começa antes de ", pre, " terminar.");
    else add("bad", `${clashes.length} itens começam antes de terminar o que vem antes deles, como `, clashes[0], ".");
  }
  const blocked = left.filter((i) => i.status === "blocked");
  if (blocked.length === 1) add("warn", blocked[0], " está bloqueado.");
  else if (blocked.length) add("warn", `${blocked.length} itens bloqueados, como `, blocked[0], ".");
  const idle = left.filter((i) => i.type !== "meeting" && i.status === "todo" && i.start && dayOf(i.start) < today && !isOverdue(index, i, today));
  if (idle.length === 1) add("warn", idle[0], " já devia ter começado.");
  else if (idle.length) add("warn", `${idle.length} itens já deviam ter começado, como `, idle[0], ".");

  // ritmo
  if (item.start && item.end && !late && work.length >= PACE_MIN && dayOf(item.start) <= today) {
    const passed = diffDays(dayOf(item.start), today) / (diffDays(dayOf(item.start), dayOf(item.end)) + 1);
    const done = 1 - left.length / work.length;
    if (passed - done >= PACE_GAP) add("warn", `Passaram ${percent(passed)} do prazo, e ${percent(done)} dos itens estão feitos.`);
    else if (done - passed >= PACE_GAP) add("good", `Adiantado: ${percent(done)} dos itens feitos com ${percent(passed)} do prazo.`);
  }

  // o que falta, de hoje em diante
  const ahead = left
    .flatMap((i) => {
      const reserved = slotDays(i);
      return reserved.length ? reserved : [{ from: dayOf(i.start ?? i.end ?? ""), to: dayOf(i.end ?? i.start ?? "") }];
    })
    .filter(({ to }) => to && to >= today)
    .sort((a, b) => a.from.localeCompare(b.from));
  let free: { from: string; to: string; length: number } | null = null;
  let last = "";
  for (const { from, to } of ahead) {
    const start = last ? addDays(last, 1) : today;
    const length = diffDays(start, from);
    // antes do início do item, o intervalo não é buraco
    if (length >= GAP_DAYS && length > (free?.length ?? 0) && (last || (plan.start && plan.start <= today))) free = { from: start, to: addDays(from, -1), length };
    if (to > last) last = to;
  }
  if (free) add("info", `Nada marcado de ${date(free.from)} a ${date(free.to)} (${days(free.length)}).`);
  if (ahead.length >= PACE_MIN) {
    const first = ahead[0].from > today ? ahead[0].from : today;
    const week = addDays(last, -6);
    const ending = ahead.filter(({ to }) => to >= week).length;
    if (diffDays(first, last) >= CRUNCH_SPAN && ending * 2 >= ahead.length) add("warn", `${ending} dos ${ahead.length} itens que faltam terminam na última semana, de ${date(week)} a ${date(last)}.`);
  }
  return sorted(out);
}

function sorted(list: Insight[]): Insight[] {
  return list.sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone));
}
