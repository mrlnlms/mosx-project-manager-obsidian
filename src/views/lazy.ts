// Linhas que só ganham conteúdo perto da tela. A linha em si existe sempre (arraste, seleção e ordem contam com ela).

/** Quanto antes de aparecer a linha é preenchida. */
const MARGIN = 600;

/** Alturas já vistas: a linha vazia ocupa o lugar que terá, e a rolagem não pula. */
export interface RowHeights {
  byId: Map<string, number>;
  typical: number;
}

export function newRowHeights(): RowHeights {
  return { byId: new Map(), typical: 28 };
}

export function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

export class LazyRows {
  private readonly pending = new Map<Element, { id: string; fill: () => void }>();
  /** Na exportação para PDF não há rolagem: tudo é preenchido. */
  private readonly all: boolean;

  constructor(
    private readonly el: HTMLElement,
    private readonly heights: RowHeights,
  ) {
    this.all = !!el.closest(".print");
    el.style.setProperty("--wi-row-h", `${heights.typical}px`);
  }

  add(row: HTMLElement, id: string, fill: () => void): void {
    if (this.all) {
      fill();
      return;
    }
    const known = this.heights.byId.get(id);
    row.style.height = known ? `${known}px` : "var(--wi-row-h)";
    this.pending.set(row, { id, fill });
  }

  /** Com todas as linhas no lugar: preenche já as que estão à vista e observa o resto. */
  start(): void {
    if (!this.pending.size) return;
    // a partir da linha: quem rola pode ser um elemento da própria view
    const [first] = this.pending.keys();
    const root = scrollParent(first as HTMLElement);
    const view = root?.getBoundingClientRect() ?? { top: 0, bottom: this.el.win.innerHeight };
    const near: Element[] = [];
    for (const row of this.pending.keys()) {
      const r = row.getBoundingClientRect();
      if (r.bottom > view.top - MARGIN && r.top < view.bottom + MARGIN) near.push(row);
    }
    this.fill(near);
    if (!this.pending.size) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // a view foi redesenhada: estas linhas não estão mais na tela
        if (!this.el.isConnected || entries.every((e) => !e.target.isConnected)) {
          observer.disconnect();
          return;
        }
        const rows = entries.filter((e) => e.isIntersecting).map((e) => e.target);
        for (const row of rows) observer.unobserve(row);
        this.fill(rows);
        if (!this.pending.size) observer.disconnect();
      },
      { root, rootMargin: `${MARGIN}px 0px` },
    );
    for (const row of this.pending.keys()) observer.observe(row);
  }

  private fill(rows: Element[]): void {
    const done: [HTMLElement, string][] = [];
    for (const row of rows) {
      const p = this.pending.get(row);
      if (!p) continue;
      this.pending.delete(row);
      (row as HTMLElement).style.height = "";
      p.fill();
      done.push([row as HTMLElement, p.id]);
    }
    const seen = done.map(([row, id]) => {
      const h = row.getBoundingClientRect().height;
      if (h) this.heights.byId.set(id, h);
      return h;
    });
    if (!seen.length) return;
    this.heights.typical = seen.sort((a, b) => a - b)[seen.length >> 1] || this.heights.typical;
    this.el.style.setProperty("--wi-row-h", `${this.heights.typical}px`);
  }
}
