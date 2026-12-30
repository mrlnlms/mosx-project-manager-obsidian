// Calendário mensal, com barras de vários dias e arrastar como nos apps de calendário.
import { setIcon } from "obsidian";
import { calendarDays, calendarDrag, monthGrid, placeOnCalendar, weekSegments, type DragMode, type WeekPiece } from "../model/calendar";
import { diffDays, timeOf } from "../model/dates";
import { planOf, planParts } from "../model/plan";
import type { Item } from "../model/types";
import { editItem } from "../ui/actions";
import { DayListModal } from "../ui/day-list";
import { addButton, bindDraft, draftTitle, draftType, focusDraft, newDraft, saveDraft, toolbarButton } from "./draft";
import { planTip, undatedLabel } from "./gantt";
import { barColor, creatableTypes, fmtDate, fmtRange, guard, itemMark, shortPath, typeIcon, type ViewContext } from "./shared";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** Faixas de barras por semana, no mínimo. Numa aba própria, quantas couberem; o resto vai para "+N". */
const MIN_LANES = 3;
/** Numa nota a página rola, e a semana cresce com o que tem, até aqui. */
const NOTE_LANES = 8;
/** Onde as semanas dividem a altura da janela (bases.css). */
const FILLS = '.workspace-leaf-content[data-type="bases"] .bases-view';
/** Alturas do CSS: cada faixa, e o número do dia mais o "+N"; em em, com 2 px entre elas. */
const LANE_EM = 1.5;
const EDGES_EM = 3;
const LANE_GAP = 2;
const DRAG_THRESHOLD = 3;

interface Week {
  el: HTMLElement;
  days: string[];
}

function lanesFor(week: HTMLElement): number {
  const em = parseFloat(getComputedStyle(week).fontSize) || 13;
  return Math.max(MIN_LANES, Math.floor((week.clientHeight - EDGES_EM * em - LANE_GAP) / (LANE_EM * em + LANE_GAP)));
}

/** A altura das semanas pede outro número de faixas? */
export function calendarOutgrown(el: HTMLElement): boolean {
  const week = el.querySelector<HTMLElement>(".wi-cal-week");
  return !!week?.clientHeight && !!week.closest(FILLS) && String(lanesFor(week)) !== week.dataset.lanes;
}

export function renderCalendar(el: HTMLElement, ctx: ViewContext): void {
  const { plugin, state } = ctx;
  const field = ctx.config.date_field;
  const weekStart = plugin.settings.weekStart;
  const month = state.month ?? ctx.today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const items = ctx.rows.map((r) => r.item);
  const { byDay, undated } = placeOnCalendar(items, field);

  const redraw = (next = state.month) => {
    state.month = next;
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
  const shiftMonth = (delta: number) => {
    const d = new Date(y, m - 1 + delta, 1);
    redraw(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const head = el.createDiv({ cls: "wi-cal-head" });
  const nav = (icon: string, label: string, fn: () => void) => {
    const b = head.createEl("button", { cls: "wi-icon-btn clickable-icon", attr: { "aria-label": label } });
    setIcon(b, icon);
    b.addEventListener("click", fn);
  };
  nav("chevron-left", "Mês anterior", () => shiftMonth(-1));
  head.createSpan({ cls: "wi-cal-title", text: `${MONTHS[m - 1]} de ${y}` });
  nav("chevron-right", "Próximo mês", () => shiftMonth(1));
  const todayBtn = head.createEl("button", { cls: "wi-cal-today", text: "Hoje" });
  todayBtn.addEventListener("click", () => redraw(null));
  // no mês de hoje, abre hoje; em outro, no primeiro dia
  const add = () => openDraft(ctx.today.startsWith(month) ? ctx.today : `${month}-01`);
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

  const weeks: Week[] = [];
  for (const days of monthGrid(y, m, weekStart)) {
    const row = cal.createDiv({ cls: "wi-cal-week" });
    weeks.push({ el: row, days });
    days.forEach((day, i) => {
      const cell = row.createDiv({ cls: "wi-cal-day", attr: { "data-day": day } });
      cell.style.gridColumn = String(i + 1);
      if (day.slice(0, 7) !== month) cell.addClass("wi-cal-out");
      if (day === ctx.today) cell.addClass("wi-cal-is-today");
      cell.createDiv({ cls: "wi-cal-num", text: String(Number(day.slice(8))) });
      if (!types.length) return;
      cell.addClass("wi-cal-can-add");
      // mesmo motivo do addButton: não fechar o rascunho aberto antes do clique
      cell.addEventListener("mousedown", (e) => e.preventDefault());
      cell.addEventListener("click", () => openDraft(day));
    });
  }

  // com a grade pronta dá para saber quantas faixas cabem; as semanas têm todas a mesma altura
  const fit = el.closest(FILLS) ? lanesFor(weeks[0].el) : null;
  // a diferença só se vê quando a barra é o período inteiro; na tarefa com subitens, a cor pesaria no meio das outras
  const planned = (item: Item) => (field === "span" && (item.type === "project" || item.type === "activity") ? planOf(plugin.store.index, item) : null);
  for (const { el: row, days } of weeks) {
    const segments = weekSegments(days, items, field, (i) => planParts(i, planned(i)));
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
      const plan = planned(item);
      const tip = [plugin.store.index.pathOf(item.id).text, fmtRange(item), plan && planTip(item, plan)].filter(Boolean).join("\n");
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
        return part;
      };
      pieces.filter((p) => p.kind === "over" || p.kind === "only").forEach((piece, i) => {
        const part = place(piece, `wi-cal-plan mod-${piece.kind} ${barColor(ctx, item)}`);
        // o nome fica na barra; sem ela nesta semana, no primeiro trecho
        if (!own && !i) {
          itemMark(part, item);
          part.createSpan({ cls: "wi-chip-title", text: item.title + note });
        }
        part.addEventListener("click", () => void editItem(plugin, item));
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
      bar.addEventListener("pointerdown", (e) => startDrag(e, bar, item, weeks, ctx));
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
        const own = byDay.get(day) ?? [];
        const listed = [...own, ...segments.filter((sg) => covers(sg.pieces, c) && !own.includes(sg.item)).map((sg) => sg.item)];
        new DayListModal(plugin.app, plugin, `${dd}/${mm}/${yy}`, listed).open();
      });
    });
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
    chip.addEventListener("pointerdown", (e) => startTrayDrag(e, chip, item, cal, weeks, ctx));
  }
}

const covers = (pieces: WeekPiece[], column: number) => pieces.some((p) => p.from <= column && column <= p.to);

/** Dia sob o ponto, o mais próximo se estiver fora da grade. */
function dayAt(weeks: Week[], x: number, y: number): string {
  const w = weeks.find((wk) => y < wk.el.getBoundingClientRect().bottom) ?? weeks[weeks.length - 1];
  const r = w.el.getBoundingClientRect();
  return w.days[Math.max(0, Math.min(6, Math.floor(((x - r.left) / r.width) * 7)))];
}

/** Barra de pré-visualização: um pedaço por semana que o intervalo cobre, já com as datas novas. */
function drawPreview(weeks: Week[], next: Item, ctx: ViewContext, gridRow: string): HTMLElement[] {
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
function startTrayDrag(down: PointerEvent, chip: HTMLElement, item: Item, cal: HTMLElement, weeks: Week[], ctx: ViewContext): void {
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

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    if (!ghost) {
      if (Math.abs(e.clientX - down.clientX) < DRAG_THRESHOLD && Math.abs(e.clientY - down.clientY) < DRAG_THRESHOLD) return;
      chip.addClass("wi-dragging");
      ghost = doc.body.createDiv({ cls: "wi-drag-ghost" });
      typeIcon(ghost, item.type);
      ghost.createSpan({ text: item.title });
    }
    ghost.style.left = `${e.clientX + 14}px`;
    ghost.style.top = `${e.clientY + 10}px`;
    const top = weeks[0].el.getBoundingClientRect().top;
    const r = cal.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= top && e.clientY <= r.bottom;
    const next = inside ? dayAt(weeks, e.clientX, e.clientY) : null;
    if (next === day) return;
    day = next;
    clear();
    if (day) previews = drawPreview(weeks, { ...item, start: day, end: day }, ctx, "2");
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    chip.removeClass("wi-dragging");
    block?.removeClass("wi-drag-active");
    const dropped = e.type === "pointerup";
    if (dropped && !ghost) void editItem(ctx.plugin, item);
    ghost?.remove();
    // quem está marcando datas continua com a lista aberta
    ctx.state.tray = true;
    // gravado: a prévia fica até o redesenho trocar pela barra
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
  weeks: Week[],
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

  const from = dayAt(weeks, down.clientX, down.clientY);
  let started = false;
  let delta = -Infinity;
  let previews: HTMLElement[] = [];

  /** A barra acompanha o cursor. */
  const preview = (next: Item | null) => {
    for (const p of previews) p.remove();
    previews = next ? drawPreview(weeks, next, ctx, bar.style.gridRow || "2") : [];
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    if (!started) {
      if (Math.abs(e.clientX - down.clientX) < DRAG_THRESHOLD && Math.abs(e.clientY - down.clientY) < DRAG_THRESHOLD) return;
      started = true;
      bar.addClass("wi-dragging");
    }
    const d = diffDays(from, dayAt(weeks, e.clientX, e.clientY));
    if (d === delta) return;
    delta = d;
    preview({ ...item, ...calendarDrag(item, mode, delta) });
  };
  const finish = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    preview(null);
    bar.removeClass("wi-dragging");
    block?.removeClass("wi-drag-active");
    if (e.type !== "pointerup") return;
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
