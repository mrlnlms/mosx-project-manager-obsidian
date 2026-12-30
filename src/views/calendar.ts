// Calendário mensal, com barras de vários dias e arrastar como nos apps de calendário.
import { setIcon } from "obsidian";
import { calendarDays, calendarDrag, calendarRange, monthGrid, placeOnCalendar, shiftMonth, startOfWeek, weekSegments, type DragMode, type WeekPiece } from "../model/calendar";
import { addDays, diffDays, timeOf } from "../model/dates";
import { planOf, planParts } from "../model/plan";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import { DayListModal } from "../ui/day-list";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft, toolbarButton } from "./draft";
import { planTip, undatedLabel } from "./gantt";
import { mark, markable } from "./mark";
import { STATUS_LABEL, barColor, creatableTypes, fmtDate, fmtRange, guard, itemMark, shortPath, typeIcon, type ViewContext } from "./shared";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** Faixas de barras por semana, no mínimo. Numa aba própria, quantas couberem; o resto vai para "+N". */
const MIN_LANES = 3;
/** Numa nota a página rola, e a semana cresce com o que tem, até aqui. */
const NOTE_LANES = 8;
/** Numa aba própria as semanas rolam sem fim, na altura da janela (bases.css). */
const FILLS = '.workspace-leaf-content[data-type="bases"] .bases-view';
/** Alturas do CSS: cada faixa, e o número do dia mais o "+N"; em em, com 2 px entre elas. */
const LANE_EM = 1.5;
const EDGES_EM = 3;
const LANE_GAP = 2;
const DRAG_THRESHOLD = 3;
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
/** Arrastar um item até aqui perto da borda rola o calendário. */
const EDGE_PX = 36;
const EDGE_SPEED = 14;

interface Week {
  el: HTMLElement;
  days: string[];
}

/** As semanas que existem agora, em ordem, e a área em que aparecem. */
interface Grid {
  weeks: Week[];
  view: HTMLElement;
  scrolls: boolean;
}

/** A altura da tela mudou desde o desenho? */
export function calendarOutgrown(el: HTMLElement): boolean {
  const view = el.querySelector<HTMLElement>(".wi-cal-scroll");
  return !!view?.clientHeight && String(view.clientHeight) !== view.dataset.height;
}

const monthName = (month: string) => `${MONTHS[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`;

export function renderCalendar(el: HTMLElement, ctx: ViewContext): void {
  const { plugin, state } = ctx;
  const field = ctx.config.date_field;
  const weekStart = plugin.settings.weekStart;
  const fills = !!el.closest(FILLS);
  /** O mês do título: o escolhido ou, no contínuo, o que está no meio da tela. */
  let month = (!fills && state.month) || ctx.today.slice(0, 7);
  const items = ctx.rows.map((r) => r.item);
  const undated = items.filter((i) => !calendarRange(i, field)).length;

  const redraw = () => {
    el.empty();
    renderCalendar(el, ctx);
  };
  const types = creatableTypes(ctx);
  if (state.draft && !types.includes(state.draft.type)) state.draft = null;
  const openDraft = (day: string) => {
    if (state.draft?.day !== day) {
      if (state.draft) saveDraft(ctx, state.draft);
      state.draft = newDraft(ctx, types, { day });
      redraw();
    }
    focusDraft(el);
  };
  /** Trocar de mês pelos botões: 0 = hoje. O contínuo desliza até lá. */
  let turn = (delta: number) => {
    state.month = delta ? shiftMonth(month, delta) : null;
    redraw();
  };

  const head = el.createDiv({ cls: "wi-cal-head" });
  const nav = (icon: string, label: string, fn: () => void) => {
    const b = head.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label } });
    setIcon(b, icon);
    b.addEventListener("click", fn);
  };
  nav("chevron-left", "Mês anterior", () => turn(-1));
  const title = head.createSpan({ cls: "wi-cal-title", text: monthName(month) });
  nav("chevron-right", "Próximo mês", () => turn(1));
  const todayBtn = head.createEl("button", { cls: "wi-cal-today", text: "Hoje" });
  todayBtn.addEventListener("click", () => turn(0));
  // no mês de hoje, abre hoje; em outro, no primeiro dia
  const add = () => {
    const day = ctx.today.startsWith(month) ? ctx.today : `${month}-01`;
    reveal(day);
    openDraft(day);
  };
  /** Põe o dia à vista antes de abrir o rascunho nele. */
  let reveal = (_day: string) => {};
  const inBar = toolbarButton(ctx, types.length ? add : null);
  const trayOpen = undated > 0 && (state.tray ?? undated === items.length);
  if (undated) {
    const b = head.createEl("button", { cls: "wi-cal-undated", text: `${undated} sem data`, attr: { "aria-expanded": String(trayOpen) } });
    b.toggleClass("is-active", trayOpen);
    b.addEventListener("click", () => {
      state.tray = !trayOpen;
      redraw();
    });
  }
  if (types.length && !inBar) addButton(head, add).addClass("wi-add-top");

  const main = el.createDiv({ cls: "wi-cal-main" });
  const cal = main.createDiv({ cls: "wi-cal" });
  const names = cal.createDiv({ cls: "wi-cal-weekdays" });
  for (let i = 0; i < 7; i++) names.createDiv({ cls: "wi-cal-weekday", text: WEEKDAYS[(weekStart + i) % 7] });

  const view = fills ? cal.createDiv({ cls: "wi-cal-scroll" }) : cal;
  const body = fills ? view.createDiv({ cls: "wi-cal-body" }) : cal;
  const grid: Grid = { weeks: [], view, scrolls: fills };
  // a diferença só se vê quando a barra é o período inteiro; na tarefa com subitens, a cor pesaria no meio das outras
  const planned = (item: Item) => (field === "span" && (item.type === "project" || item.type === "activity") ? planOf(plugin.store.index, item) : null);
  // o período de cada item é visto uma vez só: cada semana que entra na tela pega os dela
  const dated = items.flatMap((item) => {
    const plan = planned(item);
    const parts = planParts(item, plan);
    const own = calendarRange(item, field);
    const all = own ? [own, ...parts] : parts;
    if (!all.length) return [];
    return [{ item, plan, parts, from: all.reduce((d, p) => (p.from < d ? p.from : d), all[0].from), to: all.reduce((d, p) => (p.to > d ? p.to : d), all[0].to) }];
  });

  /** `fit`: quantas faixas cabem; null = a semana cresce com o que tem. */
  const drawWeek = (days: string[], fit: number | null): Week => {
    const row = createDiv({ cls: "wi-cal-week" });
    days.forEach((day, i) => {
      const cell = row.createDiv({ cls: "wi-cal-day", attr: { "data-day": day } });
      cell.style.gridColumn = String(i + 1);
      cell.toggleClass("wi-cal-out", day.slice(0, 7) !== month);
      if (day === ctx.today) cell.addClass("wi-cal-is-today");
      const first = day.endsWith("-01");
      cell.createDiv({ cls: `wi-cal-num${first ? " mod-first" : ""}`, text: first ? `1 ${MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3)}` : String(Number(day.slice(8))) });
      if (!types.length) return;
      cell.addClass("wi-cal-can-add");
      // mesmo motivo do addButton: não fechar o rascunho aberto antes do clique
      cell.addEventListener("mousedown", (e) => e.preventDefault());
      cell.addEventListener("click", () => openDraft(day));
    });

    const near = new Map(dated.filter((d) => d.from <= days[6] && d.to >= days[0]).map((d) => [d.item, d]));
    const segments = weekSegments(days, [...near.keys()], field, (i) => near.get(i)?.parts ?? []);
    const needed = segments.reduce((n, sg) => Math.max(n, sg.lane + 1), MIN_LANES);
    const maxLanes = fit ?? Math.min(needed, NOTE_LANES);
    row.dataset.lanes = String(maxLanes);
    row.style.setProperty("--wi-lanes", String(maxLanes));
    const at = state.draft?.day ? days.indexOf(state.draft.day) : -1;
    if (state.draft && at >= 0) {
      const box = row.createDiv({ cls: "wi-cal-draft wi-draft" });
      box.style.gridColumn = String(at + 1);
      if (at > 3) box.addClass("wi-cal-draft-end");
      const title = draftTitle(box, state.draft);
      const foot = box.createDiv({ cls: "wi-cal-draft-foot" });
      const type = draftType(foot, state.draft, types);
      foot.createSpan({ cls: "wi-muted", text: fmtDate(state.draft.day ?? null) });
      bindDraft(box, title, type, ctx);
    }

    const hidden = new Array<number>(7).fill(0);
    // se falta só uma faixa, ela entra no lugar do "+1"
    const lanes = segments.every((sg) => sg.lane <= maxLanes) ? maxLanes + 1 : maxLanes;
    for (const { item, pieces, lane } of segments) {
      if (lane >= lanes) {
        for (let c = 0; c < 7; c++) if (covers(pieces, c)) hidden[c]++;
        continue;
      }
      const plan = near.get(item)?.plan ?? null;
      const tip = [plugin.store.index.pathOf(item.id).text, [STATUS_LABEL[item.status], fmtRange(item)].filter(Boolean).join(" — "), plan && planTip(item, plan)].filter(Boolean).join("\n");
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
        if (item.start || item.end) markable(part, item, ctx);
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
      if (!own) continue;
      const bar = place(own, `wi-cal-bar ${barColor(ctx, item)} wi-status-${item.status} wi-type-${item.type}`);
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

  if (fills) {
    const setMonth = (next: string) => {
      if (next === month) return;
      month = next;
      title.setText(monthName(month));
      for (const w of grid.weeks) w.el.findAll(".wi-cal-day").forEach((cell) => cell.toggleClass("wi-cal-out", !cell.dataset.day?.startsWith(month)));
    };
    ({ turn, reveal } = endless(grid, body, ctx, weekStart, drawWeek, setMonth, () => month));
  } else
    for (const days of monthGrid(Number(month.slice(0, 4)), Number(month.slice(5)), weekStart)) {
      const week = drawWeek(days, null);
      cal.append(week.el);
      grid.weeks.push(week);
    }

  if (!trayOpen) return;
  const tray = main.createDiv({ cls: "wi-cal-tray" });
  tray.createDiv({ cls: "wi-cal-tray-head", text: "Arraste para um dia" });
  const list = tray.createDiv({ cls: "wi-cal-tray-list", attr: { "data-wi-scroll": "tray" } });
  for (const item of items) {
    if (calendarDays(item, field).length) continue;
    const chip = list.createDiv({ cls: `wi-cal-chip wi-status-${item.status}`, attr: { "data-id": item.id } });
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

/** Durante um arraste: perto da borda o calendário rola, e a cada rolagem `moved` refaz a prévia. */
function edgeScroll({ view, scrolls }: Grid, moved: () => void): { at: (y: number) => void; stop: () => void } {
  let speed = 0;
  let frame = 0;
  const step = () => {
    frame = 0;
    if (!speed) return;
    view.scrollTop += speed;
    frame = view.win.requestAnimationFrame(step);
  };
  view.addEventListener("scroll", moved);
  return {
    at: (y) => {
      if (!scrolls) return;
      const r = view.getBoundingClientRect();
      const inside = Math.min(y - r.top, r.bottom - y);
      speed = inside >= EDGE_PX ? 0 : Math.ceil(EDGE_SPEED * Math.min(1, 1 - inside / EDGE_PX)) * (y - r.top < r.bottom - y ? -1 : 1);
      if (speed && !frame) frame = view.win.requestAnimationFrame(step);
    },
    stop: () => {
      view.removeEventListener("scroll", moved);
      view.win.cancelAnimationFrame(frame);
    },
  };
}

/** Dia sob o ponto, o mais próximo se estiver fora da grade. */
function dayAt({ weeks, view }: Grid, x: number, pointY: number): string {
  const area = view.getBoundingClientRect();
  const y = Math.max(area.top, Math.min(area.bottom - 1, pointY));
  const w = weeks.find((wk) => y < wk.el.getBoundingClientRect().bottom) ?? weeks[weeks.length - 1];
  const r = w.el.getBoundingClientRect();
  return w.days[Math.max(0, Math.min(6, Math.floor(((x - r.left) / r.width) * 7)))];
}

/** Barra de pré-visualização: um pedaço por semana que o intervalo cobre, já com as datas novas. */
function drawPreview({ weeks }: Grid, next: Item, ctx: ViewContext, gridRow: string): HTMLElement[] {
  const days = calendarDays(next, ctx.config.date_field);
  const out: HTMLElement[] = [];
  for (const wk of weeks) {
    const cols = wk.days.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
    if (!cols.length) continue;
    const p = wk.el.createDiv({ cls: `wi-cal-bar wi-cal-preview wi-bar-${next.status} wi-status-${next.status} wi-type-${next.type}` });
    p.style.gridColumn = `${cols[0] + 1} / ${cols[cols.length - 1] + 2}`;
    p.style.gridRow = gridRow;
    if (wk.days[0] > days[0]) p.addClass("wi-cont-before");
    if (wk.days[6] < days[days.length - 1]) p.addClass("wi-cont-after");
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
  let previews: HTMLElement[] = [];
  const clear = () => {
    for (const p of previews) p.remove();
    previews = [];
  };

  let last = down;
  const preview = () => {
    clear();
    if (day) previews = drawPreview(grid, { ...item, start: day, end: day }, ctx, "2");
  };
  const follow = () => {
    // no contínuo, os nomes dos dias ficam fora da área; na nota, dentro dela
    const top = grid.scrolls ? grid.view.getBoundingClientRect().top : grid.weeks[0].el.getBoundingClientRect().top;
    const r = grid.view.getBoundingClientRect();
    const inside = last.clientX >= r.left && last.clientX <= r.right && last.clientY >= top && last.clientY <= r.bottom;
    edge.at(inside ? last.clientY : (r.top + r.bottom) / 2);
    const next = inside ? dayAt(grid, last.clientX, last.clientY) : null;
    if (next === day) return;
    day = next;
    preview();
  };
  const edge = edgeScroll(grid, () => ghost && follow());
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
    if (!dropped || !day || !guard(() => ctx.plugin.store.update(item.id, { start: day, end: day }))) clear();
  };
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}

/** Arrastar a barra (move) ou uma borda (start/end). Clique sem arrastar abre o painel lateral. */
function startDrag(
  down: PointerEvent,
  bar: HTMLElement,
  item: Item,
  grid: Grid,
  ctx: ViewContext,
): void {
  if (down.button !== 0) return;
  down.preventDefault();
  down.stopPropagation();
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
  /** `anyway`: o calendário rolou, e há semanas novas à vista. */
  const follow = (anyway: boolean) => {
    const d = diffDays(from, dayAt(grid, last.clientX, last.clientY));
    if (d === delta && !anyway) return;
    delta = d;
    preview({ ...item, ...calendarDrag(item, mode, delta) });
  };
  const edge = edgeScroll(grid, () => started && follow(true));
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
    bar.removeClass("wi-dragging");
    block?.removeClass("wi-drag-active");
    if (e.type !== "pointerup") return;
    mark(bar);
    if (!started) {
      void editItem(ctx.plugin, item);
      return;
    }
    if (delta !== 0 && delta !== -Infinity) guard(() => ctx.plugin.store.update(item.id, calendarDrag(item, mode, delta)));
  };
  // no documento: o soltar chega mesmo se o bloco for redesenhado no meio
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
}
