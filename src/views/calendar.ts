// Calendário: cabeçalho com os modos, e o mês, com barras de vários dias. Horas, ano e lista estão em calendar-*.ts.
import { setIcon } from "obsidian";
import { CALENDAR_MODES, type CalendarMode } from "../blocks/config";
import { calendarDays, calendarDrag, calendarRange, isWeekend, monthGrid, periodDays, placeOnCalendar, shiftMonth, shiftPeriod, slotParts, startOfWeek, weekNumber, weekSegments, type DragMode, type WeekPiece } from "../model/calendar";
import { addDays, dayOf, diffDays, parseDate, timeOf } from "../model/dates";
import { planOf, planParts } from "../model/plan";
import { at, timeBlocks } from "../model/timegrid";
import type { Item, Slot } from "../model/types";
import { editItem, undoNotice } from "../ui/actions";
import { DayListModal } from "../ui/day-list";
import { NewItemModal } from "../ui/new-item";
import { renderList } from "./calendar-list";
import { fmtSlot, renderHours, saveSlot, type Hours } from "./calendar-time";
import { renderYear } from "./calendar-year";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft, toolbarButton } from "./draft";
import { planTip, undatedLabel } from "./gantt";
import { mark, markable } from "./mark";
import { DRAG_THRESHOLD, edgeScroll } from "./pointer";
import { barColor, creatableTypes, fmtDate, fmtRange, guard, itemMark, shortPath, typeIcon, type ViewContext, statusKey, statusLabel } from "./shared";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** Faixas de barras por semana, no mínimo. Numa aba própria, quantas couberem; o resto vai para "+N". */
const MIN_LANES = 3;
/** Numa nota a página rola, e a semana cresce com o que tem, até aqui. */
const NOTE_LANES = 8;
/** A faixa "dia todo" cresce até aqui: abaixo dela ainda têm de caber as horas. */
const BAND_LANES = { min: 1, max: 5 };
/** Numa aba própria as semanas rolam sem fim, na altura da janela (bases.css). */
const FILLS = '.workspace-leaf-content[data-type="bases"] .bases-view';
/** Alturas do CSS: cada faixa, e o número do dia mais o "+N"; em em, com 2 px entre elas. */
const LANE_EM = 1.5;
const EDGES_EM = 3;
const LANE_GAP = 2;
/** Semanas na altura da tela, no calendário contínuo, e a altura mínima de cada uma (cabem MIN_LANES). */
const ROWS = 5;
const MIN_WEEK_EM = 8.5;
/** Semanas para trás e para a frente de hoje: 50 anos. */
const REACH = 2600;
/** Semanas prontas além da tela, de cada lado, e a partir de quantas uma é descartada. */
const AHEAD = 2;
const KEEP = 4;
/** Até esta distância o calendário desliza; mais longe, pula. */
const GLIDE_WEEKS = 30;

export const MODE_LABEL: Record<CalendarMode, string> = { day: "Dia", days: "Dias", week: "Semana", month: "Mês", year: "Ano", list: "Lista" };
/** Teclas dos modos: a inicial, menos "Dias", que divide a dela com "Dia". */
const MODE_KEY: Record<CalendarMode, string> = { day: "d", days: "n", week: "s", month: "m", year: "a", list: "l" };
const STEP_LABEL: Record<CalendarMode, [string, string]> = {
  day: ["Dia anterior", "Próximo dia"],
  days: ["Dias anteriores", "Próximos dias"],
  week: ["Semana anterior", "Próxima semana"],
  month: ["Mês anterior", "Próximo mês"],
  year: ["Ano anterior", "Próximo ano"],
  list: ["Uma semana antes", "Uma semana depois"],
};

interface Week {
  el: HTMLElement;
  days: string[];
}

/** As semanas que existem agora, em ordem, e a área em que aparecem. */
interface Grid {
  weeks: Week[];
  view: HTMLElement;
  scrolls: boolean;
  /** A grade de horas embaixo da faixa "dia todo": soltar uma tarefa ali reserva um horário. */
  hours?: Hours;
}

/** A altura da tela mudou desde o desenho? */
export function calendarOutgrown(el: HTMLElement): boolean {
  const view = el.querySelector<HTMLElement>(".wi-cal-scroll");
  return !!view?.clientHeight && String(view.clientHeight) !== view.dataset.height;
}

const monthName = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;

function periodName(mode: Exclude<CalendarMode, "month">, day: string, days: string[]): string {
  if (mode === "year") return day.slice(0, 4);
  const long = (d: string) => `${Number(d.slice(8))} de ${monthName(d)}`;
  if (mode === "list") return `a partir de ${long(day)}`;
  if (mode === "day") return `${WEEKDAYS[parseDate(day).getDay()]}, ${long(day)}`;
  const [a, z] = [days[0], days[days.length - 1]];
  const start = a.slice(0, 7) === z.slice(0, 7) ? String(Number(a.slice(8))) : a.slice(0, 4) === z.slice(0, 4) ? long(a).replace(/ de \d+$/, "") : long(a);
  return `${start} – ${long(z)}`;
}

export function renderCalendar(el: HTMLElement, ctx: ViewContext): void {
  const { plugin, state } = ctx;
  const { mode, days: count, weekends, date_field: field } = ctx.config;
  const weekStart = plugin.settings.weekStart;
  const fills = !!el.closest(FILLS);
  /** O mês do título: o escolhido ou, no contínuo, o que está no meio da tela. */
  let month = (!fills && state.month) || ctx.today.slice(0, 7);
  const day = state.day ?? ctx.today;
  const timed = mode === "day" || mode === "days" || mode === "week";
  const shown = timed ? periodDays(mode, day, weekStart, count, weekends) : [];
  const items = ctx.rows.map((r) => r.item);
  // a tarefa sem datas que já tem horário reservado está no calendário
  const isUndated = (i: Item) => !calendarRange(i, field) && !(i.type === "task" && i.slots.length);
  const undated = mode === "year" || mode === "list" ? 0 : items.filter(isUndated).length;

  const redraw = () => {
    const inside = el.contains(el.doc.activeElement);
    el.empty();
    renderCalendar(el, ctx);
    if (inside) el.querySelector<HTMLElement>(".wi-cal-main")?.focus({ preventScroll: true });
  };
  /** Vai para um dia, no mesmo modo ou em outro. */
  const go = (next: CalendarMode, to: string) => {
    if (state.draft) saveDraft(ctx, state.draft);
    state.draft = null;
    if (next === "month") {
      state.month = to.slice(0, 7);
      // no mês de hoje o contínuo sabe onde abrir
      state.week = state.month === ctx.today.slice(0, 7) ? null : { day: `${state.month}-01`, part: 0 };
    } else state.day = to === ctx.today ? null : to;
    state.listDays = undefined;
    if (next === mode) redraw();
    else ctx.saveMode(next);
  };
  /** O dia que continua à vista ao trocar de modo. */
  const anchor = () => (mode !== "month" ? day : ctx.today.startsWith(month) ? ctx.today : `${month}-01`);

  const types = creatableTypes(ctx);
  if (state.draft && !types.includes(state.draft.type)) state.draft = null;
  const openDraft = (where: { day: string } | { time: Slot }) => {
    const old = state.draft;
    if ("time" in where || old?.day !== where.day) {
      if (old) saveDraft(ctx, old);
      state.draft = newDraft(ctx, types, where);
      if ("time" in where) state.draft.type = types.includes("meeting") ? "meeting" : "task";
      redraw();
    }
    focusDraft(el);
  };
  /** Trocar de período pelos botões: 0 = hoje. O mês contínuo desliza até lá. */
  let turn = (delta: number) => {
    if (mode !== "month") {
      if (!delta) state.hours = null;
      go(mode, delta ? shiftPeriod(mode, day, delta, count, weekends) : ctx.today);
      return;
    }
    state.month = delta ? shiftMonth(month, delta) : null;
    redraw();
  };

  const head = el.createDiv({ cls: "wi-cal-head" });
  const period = head.createDiv({ cls: "wi-cal-period" });
  const nav = (icon: string, label: string, fn: () => void) => {
    const b = period.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label, "data-wi-key": `cal:${icon}` } });
    setIcon(b, icon);
    b.addEventListener("click", fn);
  };
  nav("chevron-left", STEP_LABEL[mode][0], () => turn(-1));
  const title = period.createEl("button", { cls: "wi-cal-title", text: mode === "month" ? monthName(month) : periodName(mode, day, shown), attr: { "aria-label": "Ir para data (G)" } });
  const picker = period.createEl("input", { type: "date", cls: "wi-cal-pick", attr: { tabindex: "-1", "aria-hidden": "true" } });
  picker.addEventListener("change", () => {
    // digitando, o ano passa por 0002 e 0020
    if (picker.value < "1900") return;
    const to = picker.value;
    picker.blur(); // com ele em foco, o bloco não se redesenharia
    go(mode, to);
  });
  const pickDate = () => {
    picker.value = anchor();
    picker.showPicker();
  };
  title.addEventListener("click", pickDate);
  nav("chevron-right", STEP_LABEL[mode][1], () => turn(1));
  const todayBtn = head.createEl("button", { cls: "wi-cal-today", text: "Hoje", attr: { "aria-label": "Hoje (H)" } });
  todayBtn.addEventListener("click", () => turn(0));
  const modes = head.createDiv({ cls: "wi-cal-modes", attr: { role: "group", "aria-label": "Mostrar" } });
  for (const m of CALENDAR_MODES) {
    const b = modes.createEl("button", { text: m === "days" ? `${count} dias` : MODE_LABEL[m], attr: { "aria-pressed": String(m === mode), "aria-label": `${m === "days" ? `${count} dias` : MODE_LABEL[m]} (${MODE_KEY[m].toUpperCase()})`, "data-mode": m, "data-wi-key": `cal-mode:${m}` } });
    b.toggleClass("is-active", m === mode);
    b.addEventListener("click", () => m !== mode && go(m, anchor()));
  }
  const add = () => {
    if (timed) {
      const now = new Date();
      const here = shown.includes(ctx.today) && now.getHours() < 23;
      const on = here ? ctx.today : shown[0];
      const from = here ? (now.getHours() + 1) * 60 : 9 * 60;
      if (hourTypes.length) openDraft({ time: { start: at(on, from), end: at(on, from + 60) } });
      else openDraft({ day: on });
      return;
    }
    if (mode !== "month") {
      // no ano e na lista não há um lugar onde escrever
      const { config, rootId } = ctx;
      new NewItemModal(plugin, {
        types,
        type: types.includes(config.new_type) ? config.new_type : types[0],
        rootId,
        status: config.status && !config.status.includes("todo") ? config.status[0] : undefined,
        category: config.category[0],
        onCreate: (item) => {
          state.filtered.fresh.add(item.id);
          plugin.emitChange();
        },
      }).open();
      return;
    }
    // no mês de hoje, abre hoje; em outro, no primeiro dia
    let on = anchor();
    while (!weekends && isWeekend(on)) on = addDays(on, 1);
    reveal(on);
    openDraft({ day: on });
  };
  const hourTypes = types.filter((t) => t === "meeting" || t === "task");
  /** Põe o dia à vista antes de abrir o rascunho nele. */
  let reveal = (_day: string) => {};
  const inBar = toolbarButton(ctx, types.length ? add : null);
  const trayOpen = undated > 0 && (state.tray ?? undated === items.length);
  const side = head.createDiv({ cls: "wi-cal-side" });
  /** Sem sábado e domingo na tela, o que só está neles aparece aqui. */
  const weekendBtn = side.createEl("button", { cls: "wi-cal-undated" });
  const showWeekend = (from: string, to: string) => {
    const off = weekends || mode === "day" || mode === "year" || mode === "list";
    const list = off ? [] : items.filter((i) => {
      const own = calendarRange(i, field);
      const inside = (a: string, z: string) => a <= to && z >= from && isWeekend(a) && isWeekend(z) && diffDays(a, z) < 2;
      return (own && inside(own.from, own.to)) || slotParts(i, own).some((p) => inside(p.from, p.to));
    });
    weekendBtn.toggle(list.length > 0);
    weekendBtn.setText(`${list.length} no fim de semana`);
    weekendBtn.onclick = () => new DayListModal(plugin.app, plugin, "No fim de semana", list).open();
  };
  if (undated) {
    const b = side.createEl("button", { cls: "wi-cal-undated", text: `${undated} sem data`, attr: { "aria-expanded": String(trayOpen) } });
    b.toggleClass("is-active", trayOpen);
    b.addEventListener("click", () => {
      state.tray = !trayOpen;
      redraw();
    });
  }
  if (types.length && !inBar) addButton(side, add).addClass("wi-add-top");

  // o foco volta para cá depois de um redesenho, e as teclas continuam valendo
  const main = el.createDiv({ cls: "wi-cal-main", attr: { tabindex: "-1", "data-wi-key": "cal" } });
  main.addEventListener("click", () => main.contains(main.doc.activeElement) || main.focus({ preventScroll: true }));
  const keys: Record<string, () => void> = { h: () => turn(0), g: pickDate, j: () => turn(1), k: () => turn(-1), arrowright: () => turn(1), arrowleft: () => turn(-1) };
  for (const m of CALENDAR_MODES) keys[MODE_KEY[m]] = () => m !== mode && go(m, anchor());
  for (const box of [head, main])
    box.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (e.target as HTMLElement).matches("input, select, textarea")) return;
      const run = keys[e.key.toLowerCase()];
      if (!run) return;
      e.preventDefault();
      e.stopPropagation();
      run();
    });

  if (mode === "days") {
    // o fim de semana logo depois do último dia não está em nenhum outro período
    let to = shown[shown.length - 1];
    while (isWeekend(addDays(to, 1))) to = addDays(to, 1);
    showWeekend(day, to);
  } else showWeekend(shown[0] ?? `${month}-01`, timed ? addDays(startOfWeek(day, weekStart), 6) : `${month}-31`);
  if (mode === "year" || mode === "list") {
    const box = main.createDiv({ cls: "wi-cal-page", attr: { "data-wi-scroll": mode } });
    const openDay = (to: string) => go("day", to);
    if (mode === "year") renderYear(box, ctx, { year: Number(day.slice(0, 4)), weekStart, openDay, openMonth: (to) => go("month", `${to}-01`) });
    else renderList(box, ctx, { from: day, openDay });
    return;
  }
  const cal = main.createDiv({ cls: "wi-cal" });
  const weekOf = (all: string[]) => (weekends ? all : all.filter((d) => !isWeekend(d)));
  if (!timed) {
    cal.style.setProperty("--wi-cols", weekends ? "7" : "5");
    const names = cal.createDiv({ cls: "wi-cal-weekdays" });
    for (let i = 0; i < 7; i++) if (weekends || (weekStart + i) % 7 % 6) names.createDiv({ cls: "wi-cal-weekday", text: WEEKDAYS[(weekStart + i) % 7] });
  }

  const view = timed ? cal : fills ? cal.createDiv({ cls: "wi-cal-scroll" }) : cal;
  const body = fills && !timed ? view.createDiv({ cls: "wi-cal-body" }) : cal;
  const grid: Grid = { weeks: [], view, scrolls: fills && !timed };
  // a diferença só se vê quando a barra é o período inteiro; na tarefa com subitens, a cor pesaria no meio das outras
  const planned = (item: Item) => (field === "span" && (item.type === "project" || item.type === "activity") ? planOf(plugin.store.index, item) : null);
  // o período de cada item é visto uma vez só: cada semana que entra na tela pega os dela
  const blocks = timed ? timeBlocks(items) : [];
  // reunião com hora fica só na grade; a de dia inteiro, ou com datas que não fecham, na faixa
  const inHours = new Set(blocks.filter((b) => b.slot === null).map((b) => b.item));
  const dated = items.flatMap((item) => {
    if (inHours.has(item)) return [];
    const plan = planned(item);
    const own = calendarRange(item, field);
    const parts = [...planParts(item, plan), ...(timed ? [] : slotParts(item, own))];
    const all = own ? [own, ...parts] : parts;
    if (!all.length) return [];
    return [{ item, plan, parts, from: all.reduce((d, p) => (p.from < d ? p.from : d), all[0].from), to: all.reduce((d, p) => (p.to > d ? p.to : d), all[0].to) }];
  });

  /** `fit`: quantas faixas cabem, ou entre quantas a semana cresce com o que tem. */
  const drawWeek = (days: string[], fit: number | { min: number; max: number }): Week => {
    const lastDay = days[days.length - 1];
    const row = createDiv({ cls: "wi-cal-week" });
    days.forEach((day, i) => {
      const cell = row.createDiv({ cls: "wi-cal-day", attr: { "data-day": day } });
      cell.style.gridColumn = String(i + 1);
      cell.toggleClass("wi-cal-out", !timed && day.slice(0, 7) !== month);
      if (day === ctx.today) cell.addClass("wi-cal-is-today");
      const first = day.endsWith("-01");
      cell.createDiv({ cls: `wi-cal-num${first ? " mod-first" : ""}`, text: first ? `1 ${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)}` : String(Number(day.slice(8))) });
      if (!i && !timed && ctx.config.week_numbers) cell.createDiv({ cls: "wi-cal-weekno", text: `S${weekNumber(day)}` });
      if (!types.length) return;
      cell.addClass("wi-cal-can-add");
      // mesmo motivo do addButton: não fechar o rascunho aberto antes do clique
      cell.addEventListener("mousedown", (e) => e.preventDefault());
      cell.addEventListener("click", () => openDraft({ day }));
    });

    const near = new Map(dated.filter((d) => d.from <= lastDay && d.to >= days[0]).map((d) => [d.item, d]));
    const segments = weekSegments(days, [...near.keys()], field, (i) => near.get(i)?.parts ?? [], (s) => plugin.store.index.isDone(s));
    const needed = segments.reduce((n, sg) => Math.max(n, sg.lane + 1), typeof fit === "number" ? fit : fit.min);
    const maxLanes = typeof fit === "number" ? fit : Math.min(needed, fit.max);
    row.dataset.lanes = String(maxLanes);
    row.style.setProperty("--wi-lanes", String(maxLanes));
    const draftAt = state.draft?.day ? days.indexOf(state.draft.day) : -1;
    if (state.draft && draftAt >= 0) {
      const box = row.createDiv({ cls: "wi-cal-draft wi-draft" });
      box.style.gridColumn = String(draftAt + 1);
      if (draftAt >= days.length / 2) box.addClass("wi-cal-draft-end");
      const title = draftTitle(box, state.draft);
      const foot = box.createDiv({ cls: "wi-cal-draft-foot" });
      const type = draftType(foot, state.draft, types);
      foot.createSpan({ cls: "wi-muted", text: fmtDate(state.draft.day ?? null) });
      bindDraft(box, title, type, ctx);
    }

    const hidden = new Array<number>(days.length).fill(0);
    // se falta só uma faixa, ela entra no lugar do "+1"
    const lanes = segments.every((sg) => sg.lane <= maxLanes) ? maxLanes + 1 : maxLanes;
    for (const { item, pieces, lane } of segments) {
      if (lane >= lanes) {
        for (let c = 0; c < days.length; c++) if (covers(pieces, c)) hidden[c]++;
        continue;
      }
      const plan = near.get(item)?.plan ?? null;
      const tip = [plugin.store.index.pathOf(item.id).text, [statusLabel(item.status), fmtRange(item)].filter(Boolean).join(" — "), plan && planTip(item, plan)].filter(Boolean).join("\n");
      const own = pieces.find((p) => p.kind === "own");
      const note = plan?.undated ? ` · ${undatedLabel(plan)}` : "";
      const place = (piece: WeekPiece, cls: string) => {
        const part = row.createDiv({ cls, attr: { "data-id": item.id } });
        part.style.gridColumn = `${piece.from + 1} / ${piece.to + 2}`;
        part.style.gridRow = String(lane + 2);
        part.toggleClass("mod-last", lane === maxLanes);
        part.toggleClass("wi-cont-before", piece.before);
        part.toggleClass("wi-cont-after", piece.after);
        part.title = tip;
        const time = piece.slot === undefined ? null : item.slots[piece.slot];
        if (time)
          markable(part, item, ctx, {
            key: `${item.id}:${time.start}`,
            clear: () => saveSlot(ctx, item.id, time, null) && undoNotice(plugin, `Horário de "${item.title}" retirado.`),
          });
        else if (item.start || item.end) markable(part, item, ctx);
        return part;
      };
      pieces.filter((p) => p.kind === "over" || p.kind === "only").forEach((piece, i) => {
        const part = place(piece, `wi-cal-plan mod-${piece.kind} ${barColor(ctx, item)}`);
        // o nome fica na barra; sem ela nesta semana, no primeiro trecho
        if (!own && !i) {
          itemMark(part, item);
          part.createSpan({ cls: "wi-chip-title", text: item.title + note });
        }
        part.addEventListener("click", () => {
          mark(part);
          void editItem(plugin, item);
        });
      });
      for (const piece of pieces) {
        if (piece.slot === undefined) continue;
        const part = place(piece, `wi-cal-bar mod-slot ${barColor(ctx, item)} wi-status-${statusKey(plugin, item.status)} wi-type-${item.type}`);
        itemMark(part, item);
        part.createSpan({ cls: "wi-chip-time", text: timeOf(item.slots[piece.slot].start) ?? "" });
        part.createSpan({ cls: "wi-chip-title", text: item.title });
        part.title = `${tip}\nHorário reservado: ${fmtSlot(item.slots[piece.slot])}`;
        part.addEventListener("pointerdown", (e) => startDrag(e, part, item, grid, ctx, item.slots[piece.slot as number]));
      }
      if (!own) continue;
      const bar = place(own, `wi-cal-bar ${barColor(ctx, item)} wi-status-${statusKey(plugin, item.status)} wi-type-${item.type}`);
      if (plan?.start) {
        const width = own.to - own.from + 1;
        for (const p of pieces)
          if (p.kind === "slack") bar.createDiv({ cls: "wi-cal-slack" }).setCssStyles({ left: `${((p.from - own.from) / width) * 100}%`, width: `${((p.to - p.from + 1) / width) * 100}%` });
      }
      itemMark(bar, item);
      const t = item.type === "meeting" && item.start && !own.before ? timeOf(item.start) : null;
      if (t) bar.createSpan({ cls: "wi-chip-time", text: t });
      bar.createSpan({ cls: "wi-chip-title", text: item.title });
      if (note) bar.createSpan({ cls: "wi-chip-time", text: note });
      // esticar pelas bordas só faz sentido quando o calendário mostra o intervalo inteiro
      if (field === "span") {
        if (!own.before) bar.createDiv({ cls: "wi-cal-handle wi-handle-start", attr: { "data-mode": "start" } });
        if (!own.after) bar.createDiv({ cls: "wi-cal-handle wi-handle-end", attr: { "data-mode": "end" } });
      }
      bar.addEventListener("pointerdown", (e) => startDrag(e, bar, item, grid, ctx));
    }
    hidden.forEach((n, c) => {
      if (!n) return;
      const day = days[c];
      const more = row.createEl("button", { cls: "wi-cal-more", text: `+${n}` });
      more.style.gridColumn = String(c + 1);
      more.style.gridRow = String(maxLanes + 2);
      more.addEventListener("click", () => {
        const [yy, mm, dd] = day.split("-");
        // o que passa do prazo não está entre as datas do próprio item
        const own = placeOnCalendar([...near.keys()], field).byDay.get(day) ?? [];
        const listed = [...own, ...segments.filter((sg) => covers(sg.pieces, c) && !own.includes(sg.item)).map((sg) => sg.item)];
        new DayListModal(plugin.app, plugin, `${dd}/${mm}/${yy}`, listed).open();
      });
    });
    return { el: row, days };
  };

  if (timed) {
    const week = drawWeek(shown, BAND_LANES);
    grid.view = week.el;
    grid.weeks.push(week);
    grid.hours = renderHours(cal, ctx, {
      days: shown,
      blocks: blocks.filter((b) => dayOf(b.start) <= shown[shown.length - 1] && dayOf(b.end) >= shown[0]),
      band: week.el,
      types: hourTypes,
      corner: ctx.config.week_numbers ? `S${weekNumber(shown[0])}` : "",
      weekdays: shown.map((d) => WEEKDAYS[parseDate(d).getDay()]),
      openDay: (to) => go("day", to),
      openDraft: (time) => openDraft({ time }),
    });
  } else if (fills) {
    const setMonth = (next: string) => {
      if (next === month) return;
      month = next;
      title.setText(monthName(month));
      showWeekend(`${month}-01`, `${month}-31`);
      for (const w of grid.weeks) w.el.findAll(".wi-cal-day").forEach((cell) => cell.toggleClass("wi-cal-out", !cell.dataset.day?.startsWith(month)));
    };
    ({ turn, reveal } = endless(grid, body, ctx, weekStart, (days, fit) => drawWeek(weekOf(days), fit), setMonth, () => month));
  } else
    for (const days of monthGrid(Number(month.slice(0, 4)), Number(month.slice(5)), weekStart)) {
      const week = drawWeek(weekOf(days), { min: MIN_LANES, max: NOTE_LANES });
      cal.append(week.el);
      grid.weeks.push(week);
    }

  if (!trayOpen) return;
  const tray = main.createDiv({ cls: "wi-cal-tray" });
  tray.createDiv({ cls: "wi-cal-tray-head", text: timed ? "Arraste para um dia ou uma hora" : "Arraste para um dia" });
  const list = tray.createDiv({ cls: "wi-cal-tray-list", attr: { "data-wi-scroll": "tray" } });
  for (const item of items) {
    if (!isUndated(item)) continue;
    const chip = list.createDiv({ cls: `wi-cal-chip wi-status-${statusKey(plugin, item.status)}`, attr: { "data-id": item.id } });
    typeIcon(chip, item.type);
    const text = chip.createDiv({ cls: "wi-cal-chip-text" });
    text.createDiv({ cls: "wi-cal-chip-title", text: item.title });
    const path = shortPath(plugin.store.index, item);
    if (path) text.createDiv({ cls: "wi-cal-chip-path", text: path });
    chip.addEventListener("pointerdown", (e) => startTrayDrag(e, chip, item, grid, ctx));
  }
}

const covers = (pieces: WeekPiece[], column: number) => pieces.some((p) => p.from <= column && column <= p.to);

/**
 * O calendário contínuo: a página tem a altura de todas as semanas, cada uma num lugar fixo, mas
 * só existem as que estão à vista e umas poucas em volta.
 */
function endless(
  grid: Grid,
  body: HTMLElement,
  ctx: ViewContext,
  weekStart: 0 | 1,
  drawWeek: (days: string[], fit: number) => Week,
  setMonth: (month: string) => void,
  shown: () => string,
): { turn: (delta: number) => void; reveal: (day: string) => void } {
  const { view, weeks } = grid;
  const { state, today } = ctx;
  const origin = addDays(startOfWeek(today, weekStart), -REACH * 7);
  const indexOf = (day: string) => Math.floor(diffDays(origin, day) / 7);
  const em = parseFloat(getComputedStyle(body).fontSize) || 13;
  const height = Math.max(Math.ceil(MIN_WEEK_EM * em), Math.floor(view.clientHeight / ROWS));
  const fit = Math.max(MIN_LANES, Math.floor((height - EDGES_EM * em - LANE_GAP) / (LANE_EM * em + LANE_GAP)));
  view.dataset.height = String(view.clientHeight);
  body.style.height = `${(2 * REACH + 1) * height}px`;
  const rows = () => Math.max(1, Math.floor(view.clientHeight / height));
  const drawn = new Map<number, Week>();

  /** Para onde os botões estão levando: cliques seguidos somam, e um redesenho no caminho vai direto. */
  let aim: string | null = null;
  let goal: number | null = null;

  const update = () => {
    // fora da tela a rolagem é sempre 0, e o evento de rolagem pode chegar depois de um redesenho já ter trocado
    // este calendário por outro: guardar essa posição levaria o próximo para o começo da página
    if (!view.clientHeight) return;
    const top = view.scrollTop / height;
    const bottom = top + view.clientHeight / height;
    const first = Math.floor(top);
    state.week = goal === null ? { day: addDays(origin, first * 7), part: top - first } : { day: addDays(origin, goal * 7), part: 0 };
    setMonth(addDays(origin, Math.floor((top + bottom) / 2) * 7 + 3).slice(0, 7));
    for (const [i, week] of drawn) {
      if (i >= first - KEEP && i <= bottom + KEEP) continue;
      // a barra que está sendo arrastada e o campo em uso continuam existindo
      if (week.el.querySelector(".wi-dragging") || week.el.contains(week.el.doc.activeElement)) continue;
      week.el.remove();
      drawn.delete(i);
    }
    for (let i = Math.max(0, first - AHEAD); i <= Math.min(2 * REACH, Math.floor(bottom) + AHEAD); i++) {
      if (drawn.has(i)) continue;
      const week = drawWeek(Array.from({ length: 7 }, (_, d) => addDays(origin, i * 7 + d)), fit);
      week.el.setCssStyles({ top: `${i * height}px`, height: `${height}px` });
      body.append(week.el);
      drawn.set(i, week);
    }
    weeks.splice(0, Infinity, ...[...drawn].sort(([a], [b]) => a - b).map(([, week]) => week));
  };

  const settle = () => {
    aim = goal = null;
  };
  for (const type of ["wheel", "pointerdown"] as const) view.addEventListener(type, settle, { passive: true });
  // o fim de uma rolagem anterior pode chegar com o deslize já começado
  view.addEventListener("scrollend", () => goal !== null && Math.abs(view.scrollTop - goal * height) < 2 && settle());
  view.addEventListener("scroll", update);

  // o mês começa no alto; se hoje não couber nele, sobe até caber
  const home = () => Math.max(indexOf(`${today.slice(0, 7)}-01`), indexOf(today) - rows() + 1);
  const goTo = (index: number) => {
    const top = index * height;
    const far = Math.abs(top - view.scrollTop) > GLIDE_WEEKS * height || view.win.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (Math.abs(top - view.scrollTop) < 1) return settle();
    goal = index;
    state.week = { day: addDays(origin, goal * 7), part: 0 };
    view.scrollTo({ top, behavior: far ? "instant" : "smooth" });
  };
  const { week } = state;
  view.scrollTop = week ? (indexOf(week.day) + week.part) * height : home() * height;
  update();

  return {
    turn: (delta) => {
      aim = delta ? shiftMonth(aim ?? shown(), delta) : today.slice(0, 7);
      goTo(delta ? indexOf(`${aim}-01`) : home());
    },
    reveal: (day) => {
      const i = indexOf(day);
      const top = view.scrollTop / height;
      if (i < top) view.scrollTop = i * height;
      else if (i + 1 > top + view.clientHeight / height) view.scrollTop = (i + 1) * height - view.clientHeight;
      update();
    },
  };
}

/** Dia sob o ponto, o mais próximo se estiver fora da grade. */
function dayAt({ weeks, view }: Grid, x: number, pointY: number): string {
  const area = view.getBoundingClientRect();
  const y = Math.max(area.top, Math.min(area.bottom - 1, pointY));
  const w = weeks.find((wk) => y < wk.el.getBoundingClientRect().bottom) ?? weeks[weeks.length - 1];
  const r = w.el.getBoundingClientRect();
  return w.days[Math.max(0, Math.min(w.days.length - 1, Math.floor(((x - r.left) / r.width) * w.days.length)))];
}

/** Barra de pré-visualização: um pedaço por semana que o intervalo cobre, já com as datas novas. */
function drawPreview({ weeks }: Grid, next: Item, ctx: ViewContext, gridRow: string): HTMLElement[] {
  const days = calendarDays(next, ctx.config.date_field);
  const out: HTMLElement[] = [];
  for (const wk of weeks) {
    const cols = wk.days.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
    if (!cols.length) continue;
    const p = wk.el.createDiv({ cls: `wi-cal-bar wi-cal-preview wi-bar-${statusKey(ctx.plugin, next.status)} wi-status-${statusKey(ctx.plugin, next.status)} wi-type-${next.type}` });
    p.style.gridColumn = `${cols[0] + 1} / ${cols[cols.length - 1] + 2}`;
    p.style.gridRow = gridRow;
    if (wk.days[0] > days[0]) p.addClass("wi-cont-before");
    if (wk.days[wk.days.length - 1] < days[days.length - 1]) p.addClass("wi-cont-after");
    p.createSpan({ cls: "wi-chip-title", text: next.title });
    p.createSpan({ cls: "wi-cal-preview-dates", text: fmtRange(next) });
    out.push(p);
  }
  return out;
}

/** Da lista "sem data" para um dia: o item fica com aquele dia e depois estica pelas bordas. */
function startTrayDrag(down: PointerEvent, chip: HTMLElement, item: Item, grid: Grid, ctx: ViewContext): void {
  if (down.button !== 0) return;
  down.preventDefault();
  const doc = chip.ownerDocument;
  const block = chip.closest(".wi-block");
  block?.addClass("wi-drag-active");
  const focused = doc.activeElement;
  if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();
  let ghost: HTMLElement | null = null;
  let day: string | null = null;
  let time: Slot | null = null;
  let previews: HTMLElement[] = [];
  const clear = () => {
    for (const p of previews) p.remove();
    previews = [];
    grid.hours?.preview(item, null);
  };

  let last = down;
  const preview = () => {
    clear();
    if (time) grid.hours?.preview(item, time);
    else if (day) previews = drawPreview(grid, { ...item, start: day, end: day }, ctx, "2");
  };
  const follow = () => {
    // no contínuo, os nomes dos dias ficam fora da área; na nota, dentro dela
    const top = grid.scrolls ? grid.view.getBoundingClientRect().top : grid.weeks[0].el.getBoundingClientRect().top;
    const r = grid.view.getBoundingClientRect();
    const over = item.type === "task" ? (grid.hours?.slotAt(last.clientX, last.clientY) ?? null) : null;
    const inside = last.clientX >= r.left && last.clientX <= r.right && last.clientY >= top && last.clientY <= r.bottom;
    edge.at(inside || over ? last.clientY : (r.top + r.bottom) / 2);
    const next = inside && !over ? dayAt(grid, last.clientX, last.clientY) : null;
    if (next === day && over?.start === time?.start) return;
    day = next;
    time = over;
    preview();
  };
  const edge = grid.hours?.edge(() => ghost && follow()) ?? edgeScroll(grid, () => ghost && follow());
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    last = e;
    if (!ghost) {
      if (Math.abs(e.clientX - down.clientX) < DRAG_THRESHOLD && Math.abs(e.clientY - down.clientY) < DRAG_THRESHOLD) return;
      chip.addClass("wi-dragging");
      ghost = doc.body.createDiv({ cls: "wi-drag-ghost" });
      typeIcon(ghost, item.type);
      ghost.createSpan({ text: item.title });
    }
    ghost.style.left = `${e.clientX + 14}px`;
    ghost.style.top = `${e.clientY + 10}px`;
    follow();
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    edge.stop();
    chip.removeClass("wi-dragging");
    block?.removeClass("wi-drag-active");
    const dropped = e.type === "pointerup";
    if (dropped && !ghost) void editItem(ctx.plugin, item);
    ghost?.remove();
    // quem está marcando datas continua com a lista aberta
    ctx.state.tray = true;
    // gravado: a prévia fica, com o foco, até o redesenho trocar pela barra
    if (dropped && previews.length) {
      markable(previews[0], item, ctx);
      mark(previews[0]);
    }
    if (dropped && time) {
      if (!saveSlot(ctx, item.id, null, time)) clear();
    } else if (!dropped || !day || !guard(() => ctx.plugin.store.update(item.id, { start: day, end: day }))) clear();
  };
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}

/** Arrastar a barra (move) ou uma borda (start/end), ou um horário reservado para outro dia. Clique sem arrastar abre o painel lateral. */
function startDrag(
  down: PointerEvent,
  bar: HTMLElement,
  item: Item,
  grid: Grid,
  ctx: ViewContext,
  slot: Slot | null = null,
): void {
  if (down.button !== 0) return;
  down.preventDefault();
  down.stopPropagation();
  // o que anda é o horário reservado, com a hora dele, e não as datas da tarefa
  const held: Item = slot ? { ...item, type: "meeting", ...slot } : item;
  const doc = bar.ownerDocument;
  const block = bar.closest(".wi-block");
  const handle = (down.target as HTMLElement).closest<HTMLElement>(".wi-cal-handle");
  const mode: DragMode = handle ? (handle.dataset.mode as DragMode) : "move";
  // trava o redesenho desde o clique e solta o campo focado (ver table.ts: startRowDrag)
  block?.addClass("wi-drag-active");
  const focused = doc.activeElement;
  if (focused instanceof HTMLElement && block?.contains(focused)) focused.blur();

  const from = dayAt(grid, down.clientX, down.clientY);
  let started = false;
  let delta = -Infinity;
  let previews: HTMLElement[] = [];

  /** A barra acompanha o cursor. */
  const preview = (next: Item | null) => {
    for (const p of previews) p.remove();
    previews = next ? drawPreview(grid, next, ctx, bar.style.gridRow || "2") : [];
  };

  let last = down;
  /** Sobre a grade de horas: soltar reserva este horário, e as datas ficam. */
  let time: Slot | null = null;
  /** `anyway`: o calendário rolou, e há semanas novas à vista. */
  const follow = (anyway: boolean) => {
    const over = mode === "move" && item.type === "task" ? (grid.hours?.slotAt(last.clientX, last.clientY) ?? null) : null;
    if (over || time) {
      grid.hours?.preview(item, over);
      time = over;
      delta = -Infinity;
      if (over) return preview(null);
    }
    const d = diffDays(from, dayAt(grid, last.clientX, last.clientY));
    if (d === delta && !anyway) return;
    delta = d;
    preview({ ...held, ...calendarDrag(held, mode, delta) });
  };
  const edge = grid.hours?.edge(() => started && follow(true)) ?? edgeScroll(grid, () => started && follow(true));
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    last = e;
    if (!started) {
      if (Math.abs(e.clientX - down.clientX) < DRAG_THRESHOLD && Math.abs(e.clientY - down.clientY) < DRAG_THRESHOLD) return;
      started = true;
      bar.addClass("wi-dragging");
    }
    edge.at(e.clientY);
    follow(false);
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    edge.stop();
    preview(null);
    grid.hours?.preview(item, null);
    bar.removeClass("wi-dragging");
    block?.removeClass("wi-drag-active");
    if (e.type !== "pointerup") return;
    mark(bar);
    if (!started) {
      void editItem(ctx.plugin, item);
      return;
    }
    if (time) saveSlot(ctx, item.id, null, time);
    else if (delta !== 0 && delta !== -Infinity) {
      const { start, end } = calendarDrag(held, mode, delta);
      if (slot && start && end) saveSlot(ctx, item.id, slot, { start, end });
      else guard(() => ctx.plugin.store.update(item.id, { start, end }));
    }
  };
  // no documento: o soltar chega mesmo se o bloco for redesenhado no meio
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}
