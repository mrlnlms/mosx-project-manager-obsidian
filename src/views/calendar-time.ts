// A grade de horas do calendário (Dia, Dias e Semana): nomes dos dias e faixa "dia todo" presos no alto, horas embaixo.
import { dayOf, diffDays, formatDate, timeOf } from "../model/dates";
import { isWeekend } from "../model/calendar";
import { DAY_MINUTES, SNAP, at, dragBlock, drawnBlock, minutesOf, placeDay, snap, type PlacedBlock, type TimeBlock } from "../model/timegrid";
import type { DragMode } from "../model/calendar";
import type { Item, ItemType, Slot } from "../model/types";
import { editItem, undoNotice } from "../ui/actions";
import { bindDraft, draftTitle, draftType } from "./draft";
import { mark, markable } from "./mark";
import { edgeScroll, trackPointer } from "./pointer";
import { barColor, fmtDate, fmtRange, guard, itemMark, shortPath, type ViewContext, statusKey, statusLabel } from "./shared";

/** Altura mínima de um bloco no CSS (1,5em de 3,4em por hora), em minutos: é com ela que se vê quem cobre quem. */
const MIN_MINUTES = 27;
/** A partir de quantos minutos cabem a segunda linha, com a hora, e a terceira, com o caminho. */
const TWO_LINES = 50;
const THREE_LINES = 75;
/** Clique no vazio, ou item solto na grade: quanto dura, e em que ponto da hora começa. */
const DEFAULT_MINUTES = 60;
const CLICK_STEP = 30;
/** Onde a grade abre num período sem hoje; com hoje à vista, um pouco antes de agora. */
const MORNING = 7.5 * 60;
const BEFORE_NOW = 90;

interface HoursOptions {
  days: string[];
  blocks: TimeBlock[];
  /** A faixa "dia todo", já desenhada. */
  band: HTMLElement;
  /** Tipos que podem nascer com hora. */
  types: ItemType[];
  /** No canto, acima das horas. */
  corner: string;
  weekdays: string[];
  openDay: (day: string) => void;
  openDraft: (time: Slot) => void;
}

/** O que os arrastes da faixa e da lista "sem data" usam para soltar uma tarefa numa hora. */
export interface Hours {
  /** O horário sob o ponto; null fora da grade. */
  slotAt: (x: number, y: number) => Slot | null;
  /** Mostra onde o item vai cair; null tira. */
  preview: (item: Item, time: Slot | null) => void;
  /** Perto das bordas de cima e de baixo, rola. */
  edge: (moved: () => void) => ReturnType<typeof edgeScroll>;
}

export const fmtSlot = ({ start, end }: Slot) => `${timeOf(start)}–${timeOf(end)}`;

/** Troca, põe ou tira um horário da tarefa, sem tocar nas datas dela. */
export function saveSlot({ plugin }: ViewContext, id: string, old: Slot | null, next: Slot | null): boolean {
  const { store } = plugin;
  const cur = store.get(id);
  if (!cur) return false;
  const rest = old ? cur.slots.filter((s) => s.start !== old.start || s.end !== old.end) : cur.slots;
  return !!guard(() => store.update(id, { slots: next ? [...rest, next] : rest }));
}

export function renderHours(cal: HTMLElement, ctx: ViewContext, { days, blocks, band, types, corner, weekdays, openDay, openDraft }: HoursOptions): Hours {
  const { plugin, state, today } = ctx;
  cal.addClass("wi-time");
  cal.style.setProperty("--wi-cols", String(days.length));
  const view = cal.createDiv({ cls: "wi-time-scroll", attr: { "data-wi-scroll": "hours" } });

  const top = view.createDiv({ cls: "wi-time-top" });
  const names = top.createDiv({ cls: "wi-time-row" });
  names.createDiv({ cls: "wi-time-gutter", text: corner });
  const heads = names.createDiv({ cls: "wi-time-cols" });
  days.forEach((day, i) => {
    const b = heads.createEl("button", { cls: `wi-time-name${day === today ? " mod-today" : ""}`, attr: { "aria-label": `Abrir ${fmtDate(day)}`, "data-day": day } });
    b.createSpan({ text: weekdays[i] });
    b.createSpan({ cls: "wi-time-num", text: String(Number(day.slice(8))) });
    b.addEventListener("click", () => openDay(day));
  });
  const allDay = top.createDiv({ cls: "wi-time-row" });
  allDay.createDiv({ cls: "wi-time-gutter", text: "dia todo" });
  allDay.append(band);

  const body = view.createDiv({ cls: "wi-time-row wi-time-body" });
  const gutter = body.createDiv({ cls: "wi-time-gutter" });
  for (let h = 1; h < 24; h++) gutter.createSpan({ cls: "wi-time-hour", text: `${String(h).padStart(2, "0")}:00` }).style.top = percent(h * 60);
  const cols = body.createDiv({ cls: "wi-time-cols" });

  const columnAt = (x: number) => {
    const r = cols.getBoundingClientRect();
    return Math.max(0, Math.min(days.length - 1, Math.floor(((x - r.left) / r.width) * days.length)));
  };
  /** Minuto sob o ponto, sem sair do que está à vista. */
  const minuteAt = (y: number) => {
    const r = cols.getBoundingClientRect();
    const seen = Math.max(top.getBoundingClientRect().bottom, Math.min(view.getBoundingClientRect().bottom, y));
    return Math.max(0, Math.min(DAY_MINUTES, ((seen - r.top) / r.height) * DAY_MINUTES));
  };
  const onBand = (y: number) => y < top.getBoundingClientRect().bottom;

  let previews: HTMLElement[] = [];
  const preview = (item: Item, time: Slot | null) => {
    for (const p of previews) p.remove();
    previews = [];
    if (!time) return;
    days.forEach((day, i) => {
      for (const b of placeDay(day, [{ item, slot: null, ...time }])) {
        const p = columns[i].createDiv({ cls: "wi-time-block wi-time-preview" });
        put(p, b);
        p.createSpan({ cls: "wi-chip-title", text: item.title });
        p.createSpan({ cls: "wi-chip-time", text: fmtSlot(time) });
        previews.push(p);
      }
    });
  };
  const edge: Hours["edge"] = (moved) => edgeScroll({ view, scrolls: true, header: top }, moved);

  const startBlockDrag = (down: PointerEvent, el: HTMLElement, block: TimeBlock) => {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    const { item } = block;
    const mode = ((down.target as HTMLElement).closest<HTMLElement>(".wi-time-handle")?.dataset.mode ?? "move") as DragMode;
    const focused = el.doc.activeElement;
    if (focused instanceof HTMLElement && focused.closest(".wi-block") === el.closest(".wi-block")) focused.blur();
    const from = { day: days[columnAt(down.clientX)], minute: minuteAt(down.clientY) };
    let next: Slot = block;
    let off = false;
    let last = down;
    const follow = () => {
      // o horário reservado sai da grade ao ser levado para a faixa de cima; a tarefa continua com as datas dela
      off = mode === "move" && block.slot !== null && onBand(last.clientY);
      band.toggleClass("wi-time-off", off);
      next = dragBlock(block, mode, diffDays(from.day, days[columnAt(last.clientX)]), snap(minuteAt(last.clientY) - from.minute));
      preview(item, off ? null : next);
    };
    const scroll = edge(() => el.hasClass("wi-dragging") && follow());
    trackPointer(down, el, {
      move: (e) => {
        last = e;
        el.addClass("wi-dragging");
        scroll.at(e.clientY);
        follow();
      },
      end: ({ started, dropped }) => {
        scroll.stop();
        band.removeClass("wi-time-off");
        const changed = started && dropped && (off || next.start !== block.start || next.end !== block.end);
        const save = () => {
          if (off) return removeSlot(block);
          if (block.slot !== null) return saveSlot(ctx, item.id, block, next);
          return !!guard(() => plugin.store.update(item.id, { start: next.start, end: next.end }));
        };
        // gravado: a prévia fica até o redesenho trocar pelo bloco
        if (!changed || !save() || off) {
          el.removeClass("wi-dragging");
          preview(item, null);
        }
        if (!dropped) return;
        mark(el);
        if (!started) void editItem(plugin, item);
      },
    });
  };

  const removeSlot = (block: TimeBlock) => {
    const done = saveSlot(ctx, block.item.id, block, null);
    if (done) undoNotice(plugin, `Horário de "${block.item.title}" retirado.`);
    return done;
  };

  const drawBlock = (column: HTMLElement, b: PlacedBlock) => {
    const { item } = b;
    const length = b.to - b.from;
    const el = column.createDiv({ cls: `wi-time-block ${barColor(ctx, item)} wi-status-${statusKey(plugin, item.status)} wi-type-${item.type}`, attr: { "data-id": item.id } });
    put(el, b);
    el.toggleClass("mod-slot", b.slot !== null);
    el.toggleClass("mod-line", length < TWO_LINES);
    el.toggleClass("wi-cont-before", b.before);
    el.toggleClass("wi-cont-after", b.after);
    const due = b.slot !== null && fmtRange(item);
    el.title = [plugin.store.index.pathOf(item.id).text, `${statusLabel(item.status)} — ${b.slot === null ? fmtRange(item) : fmtSlot(b)}`, due && `Datas da tarefa: ${due}`].filter(Boolean).join("\n");
    const name = el.createDiv({ cls: "wi-time-title" });
    itemMark(name, item);
    name.createSpan({ cls: "wi-chip-title", text: item.title });
    el.createDiv({ cls: "wi-chip-time", text: fmtSlot(b) });
    const path = length >= THREE_LINES && shortPath(plugin.store.index, item);
    if (path) el.createDiv({ cls: "wi-chip-time", text: path });
    if (!b.before) el.createDiv({ cls: "wi-time-handle wi-handle-start", attr: { "data-mode": "start" } });
    if (!b.after) el.createDiv({ cls: "wi-time-handle wi-handle-end", attr: { "data-mode": "end" } });
    markable(el, item, ctx, b.slot === null ? undefined : { key: `${item.id}:${b.start}`, clear: () => removeSlot(b) });
    el.addEventListener("pointerdown", (e) => startBlockDrag(e, el, b));
  };

  const columns = days.map((day) => {
    const column = cols.createDiv({ cls: "wi-time-day", attr: { "data-day": day } });
    column.toggleClass("mod-weekend", isWeekend(day));
    return column;
  });
  days.forEach((day, i) => {
    for (const b of placeDay(day, blocks, MIN_MINUTES)) drawBlock(columns[i], b);
  });

  const { draft } = state;
  const at0 = draft?.time ? days.indexOf(dayOf(draft.time.start)) : -1;
  if (draft?.time && at0 >= 0) {
    const column = columns[at0];
    for (const b of placeDay(days[at0], [{ item: { title: "" } as Item, slot: null, ...draft.time }])) put(column.createDiv({ cls: "wi-time-block wi-time-preview" }), b);
    const box = column.createDiv({ cls: "wi-cal-draft wi-draft" });
    box.style.top = percent(minutesOf(draft.time.end) || DAY_MINUTES);
    if (minutesOf(draft.time.end) > 20 * 60 || dayOf(draft.time.end) !== days[at0]) box.setCssStyles({ top: "auto", bottom: `${100 - (minutesOf(draft.time.start) / DAY_MINUTES) * 100}%` });
    if (at0 >= days.length / 2) box.addClass("wi-cal-draft-end");
    const title = draftTitle(box, draft);
    const foot = box.createDiv({ cls: "wi-cal-draft-foot" });
    const type = draftType(foot, draft, types);
    foot.createSpan({ cls: "wi-muted", text: fmtSlot(draft.time) });
    bindDraft(box, title, type, ctx, () => column.querySelector(".wi-time-preview")?.remove());
  }

  if (types.length) {
    // mesmo motivo do addButton: não fechar o rascunho aberto antes do clique
    cols.addEventListener("mousedown", (e) => (e.target as HTMLElement).closest(".wi-draft") || e.preventDefault());
    cols.addEventListener("pointerdown", (down) => {
      const column = down.target as HTMLElement;
      if (down.button !== 0 || !column.matches(".wi-time-day")) return;
      const day = column.dataset.day ?? days[0];
      const from = minuteAt(down.clientY);
      let time: Slot | null = null;
      let y = down.clientY;
      const fresh = { title: "" } as Item;
      const follow = () => {
        time = drawnBlock(day, from, minuteAt(y));
        preview(fresh, time);
      };
      const scroll = edge(() => time && follow());
      trackPointer(down, cols, {
        move: (e) => {
          y = e.clientY;
          scroll.at(y);
          follow();
        },
        end: ({ started, dropped }) => {
          scroll.stop();
          preview(fresh, null);
          // toque que virou rolagem não é clique
          if (!dropped) return;
          const start = Math.min(Math.floor(from / CLICK_STEP) * CLICK_STEP, DAY_MINUTES - DEFAULT_MINUTES);
          openDraft(started && time ? time : { start: at(day, start), end: at(day, start + DEFAULT_MINUTES) });
        },
      });
    });
  }

  const now = new Date();
  const minuteNow = now.getHours() * 60 + now.getMinutes();
  const here = columns[days.indexOf(today)];
  if (here) {
    const line = here.createDiv({ cls: "wi-time-now" });
    line.style.top = percent(minuteNow);
    const timer = view.win.setInterval(() => {
      // o desenho se refaz sozinho em algumas ações, sem trocar de dono
      if (!line.isConnected) return view.win.clearInterval(timer);
      const d = new Date();
      if (formatDate(d) !== today) plugin.emitChange();
      else line.style.top = percent(d.getHours() * 60 + d.getMinutes());
    }, 30000);
    ctx.owner.registerInterval(timer);
  }
  view.scrollTop = state.hours ?? ((here ? Math.max(0, minuteNow - BEFORE_NOW) : MORNING) / DAY_MINUTES) * body.offsetHeight;
  view.addEventListener("scroll", () => (state.hours = view.scrollTop));
  // em tela estreita as colunas passam da largura: hoje fica à vista
  if (here && view.scrollWidth > view.clientWidth) view.scrollLeft = here.offsetLeft - gutter.offsetWidth;

  return {
    slotAt: (x, y) => {
      const r = cols.getBoundingClientRect();
      const area = view.getBoundingClientRect();
      if (x < Math.max(r.left, area.left) || x > Math.min(r.right, area.right) || onBand(y) || y > area.bottom) return null;
      const start = Math.min(Math.floor(minuteAt(y) / SNAP) * SNAP, DAY_MINUTES - DEFAULT_MINUTES);
      const day = days[columnAt(x)];
      return { start: at(day, start), end: at(day, start + DEFAULT_MINUTES) };
    },
    preview,
    edge,
  };
}

const percent = (minutes: number) => `${(minutes / DAY_MINUTES) * 100}%`;

function put(el: HTMLElement, b: PlacedBlock): void {
  el.setCssStyles({
    top: percent(b.from),
    height: percent(b.to - b.from),
    left: `${(b.column / b.columns) * 100}%`,
    width: `${(b.span / b.columns) * 100}%`,
  });
}
