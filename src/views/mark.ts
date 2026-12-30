// Marcar uma barra do calendário ou do Cronograma: Delete apaga as datas dela, e o item continua.
import { Notice } from "obsidian";
import type { Item } from "../model/types";
import { undoNotice } from "../ui/actions";
import { guard, type ViewContext } from "./shared";

/**
 * Marcada é a barra com o foco: o contorno só aparece enquanto Delete vale para ela, e o redesenho
 * a devolve por `data-wi-key`. Um item em várias semanas tem um pedaço em cada, e todos acendem.
 */
export function markable(el: HTMLElement, item: Item, ctx: ViewContext): void {
  const key = `dates:${item.id}`;
  el.setAttrs({ tabindex: "-1", "data-wi-key": key });
  // semana que entra na tela com o item já marcado
  if (el.doc.activeElement?.getAttribute("data-wi-key") === key) el.addClass("wi-marked");
  const show = (on: boolean) => {
    for (const p of el.closest<HTMLElement>(".wi-cal, .wi-gantt")?.findAll(`[data-wi-key="${CSS.escape(key)}"]`) ?? [el]) p.toggleClass("wi-marked", on);
  };
  el.addEventListener("focus", () => show(true));
  el.addEventListener("blur", () => show(false));
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") el.blur();
    // no Mac, a tecla delete é Backspace
    else if (e.key === "Delete" || e.key === "Backspace") clearDates(item, ctx);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
}

export function mark(el: HTMLElement | null | undefined): void {
  el?.focus({ preventScroll: true });
}

function clearDates({ id, type, title }: Item, { plugin: { store }, state }: ViewContext): void {
  const cur = store.get(id);
  if (!cur || (!cur.start && !cur.end)) return;
  if (type === "meeting") {
    new Notice("Reunião precisa de dia e hora. Arraste para mudar, ou exclua a reunião.");
    return;
  }
  const { start, end } = cur;
  // o item continua à mão para receber datas novas: na lista "sem data" ou na linha dele
  state.tray = true;
  state.filtered.fresh.add(id);
  if (guard(() => store.update(id, { start: null, end: null }))) undoNotice(`Datas de "${title}" apagadas.`, () => guard(() => store.update(id, { start, end })));
}
