// Arrastar com o ponteiro nos calendários: rolagem perto da borda e o segurar do toque.

/** Arrastar um item até aqui perto da borda rola o calendário. */
const EDGE_PX = 36;
const EDGE_SPEED = 14;
export const DRAG_THRESHOLD = 3;
/** No toque, o arraste começa depois de segurar: antes disso o dedo rola a página. */
const HOLD_MS = 350;
const HOLD_SLOP = 8;

export interface ScrollArea {
  view: HTMLElement;
  scrolls: boolean;
  /** O que fica preso no alto, por cima do que rola. */
  header?: HTMLElement;
}

/** Durante um arraste: perto da borda o calendário rola, e a cada rolagem `moved` refaz a prévia. */
export function edgeScroll({ view, scrolls, header }: ScrollArea, moved: () => void): { at: (y: number) => void; stop: () => void } {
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
      const top = header?.getBoundingClientRect().bottom ?? r.top;
      const inside = Math.min(y - top, r.bottom - y);
      // sobre o cabeçalho preso não rola: ali também se solta
      const still = inside >= EDGE_PX || (header && y < top);
      speed = still ? 0 : Math.ceil(EDGE_SPEED * Math.min(1, 1 - inside / EDGE_PX)) * (y - top < r.bottom - y ? -1 : 1);
      if (speed && !frame) frame = view.win.requestAnimationFrame(step);
    },
    stop: () => {
      view.removeEventListener("scroll", moved);
      view.win.cancelAnimationFrame(frame);
    },
  };
}

/**
 * Acompanha o ponteiro desde `down`. `move` só é chamado depois que o arraste começa; `end` sempre, com
 * `started` falso num clique e `dropped` falso se foi cancelado. O bloco não se redesenha até lá.
 */
export function trackPointer(down: PointerEvent, el: HTMLElement, on: { move: (e: PointerEvent) => void; end: (how: { started: boolean; dropped: boolean }) => void }): void {
  const doc = el.ownerDocument;
  const block = el.closest(".wi-block");
  const touch = down.pointerType === "touch";
  let started = false;
  let held = !touch;
  block?.addClass("wi-drag-active");
  const hold = touch
    ? el.win.setTimeout(() => {
        held = started = true;
        on.move(down);
      }, HOLD_MS)
    : 0;
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    if (!started) {
      const far = Math.max(Math.abs(e.clientX - down.clientX), Math.abs(e.clientY - down.clientY));
      if (!held) {
        if (far > HOLD_SLOP) finish(false);
        return;
      }
      if (far < DRAG_THRESHOLD) return;
      started = true;
    }
    on.move(e);
  };
  // com o arraste em curso, o dedo não rola a página
  const onTouch = (e: TouchEvent) => {
    if (started) e.preventDefault();
  };
  const finish = (dropped: boolean) => {
    el.win.clearTimeout(hold);
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", onEnd);
    doc.removeEventListener("pointercancel", onEnd);
    doc.removeEventListener("touchmove", onTouch);
    block?.removeClass("wi-drag-active");
    on.end({ started, dropped });
  };
  const onEnd = (e: PointerEvent) => {
    if (e.pointerId === down.pointerId) finish(e.type === "pointerup");
  };
  // no documento: o soltar chega mesmo se o bloco for redesenhado no meio
  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", onEnd);
  doc.addEventListener("pointercancel", onEnd);
  if (touch) doc.addEventListener("touchmove", onTouch, { passive: false });
}
