// Índices e regras de hierarquia. Puro.
import { dayOf } from "./dates";
import { slotDays } from "./slots";
import { isBuiltIn, type Item, type ItemType, type Status } from "./types";

/** O que está dentro de um item, em todos os níveis. */
export interface Inside {
  /** Do primeiro ao último dia; null se nada tem data. */
  start: string | null;
  end: string | null;
  total: number;
  done: number;
  /** Quantos, ainda não feitos, não têm data nenhuma. */
  undated: number;
}

/** O que conta no andamento e no planejado de quem está acima. */
export function isWork(i: Item): boolean {
  return (i.type === "task" || i.type === "meeting") && i.status !== "cancelled";
}

export interface PathInfo {
  /** Ancestrais da raiz até o pai (sem o próprio item). */
  ancestors: Item[];
  /** Títulos da raiz até o item, unidos por " / ". */
  text: string;
  /** O item (ou algum ancestral) aponta para um pai inexistente. */
  orphan: boolean;
  /** O item (ou algum ancestral) foi tirado de um ciclo de pais. */
  cycle: boolean;
}

export type MoveCheck = { ok: true } | { ok: false; reason: string };

/**
 * Ordem de irmãos: posição manual (`order`) primeiro; quem não tem vem depois,
 * por start (sem data por último), depois created.
 */
export function siblingOrder(a: Item, b: Item): number {
  if (a.order !== b.order) {
    if (a.order === null) return 1;
    if (b.order === null) return -1;
    return a.order - b.order;
  }
  if (a.start !== b.start) {
    if (a.start === null) return 1;
    if (b.start === null) return -1;
    return a.start < b.start ? -1 : 1;
  }
  if (a.created !== b.created) return a.created < b.created ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Índice imutável sobre os itens não excluídos. Reconstruído a cada mudança do store,
 * o que também invalida o cache de caminhos.
 */
export class ItemIndex {
  readonly byId = new Map<string, Item>();
  /** Filhos por pai; chave null = raízes (inclui órfãos). */
  private readonly kids = new Map<string | null, Item[]>();
  private readonly pathCache = new Map<string, PathInfo>();
  private readonly insideCache = new Map<string, Inside>();
  /** Um item de cada ciclo de pais (edição externa, sincronização), mostrado como raiz para o resto não sumir. */
  private readonly cut = new Set<string>();

  /** Status criados pelo usuário que algum item tem. */
  readonly ownStatuses: readonly string[];

  /** `finished`: os status criados pelo usuário que contam como feito. */
  constructor(
    items: Iterable<Item>,
    private readonly finished: ReadonlySet<Status> = new Set(),
  ) {
    for (const it of items) if (!it.deleted) this.byId.set(it.id, it);
    this.ownStatuses = [...new Set([...this.byId.values()].map((i) => i.status).filter((s) => !isBuiltIn(s)))];
    this.cutCycles();
    for (const it of this.byId.values()) {
      const key = this.effectiveParent(it);
      let list = this.kids.get(key);
      if (!list) this.kids.set(key, (list = []));
      list.push(it);
    }
    for (const list of this.kids.values()) list.sort(siblingOrder);
  }

  isDone(s: Status): boolean {
    return s === "done" || this.finished.has(s);
  }

  /** Falta fazer. */
  isOpen(s: Status): boolean {
    return s !== "paused" && s !== "cancelled" && !this.isDone(s);
  }

  get size(): number {
    return this.byId.size;
  }

  all(): Item[] {
    return [...this.byId.values()];
  }

  get(id: string): Item | undefined {
    return this.byId.get(id);
  }

  /** Pai que existe na base; órfão e item tirado de ciclo viram raiz. */
  private effectiveParent(it: Item): string | null {
    return it.parent_id !== null && !this.cut.has(it.id) && this.byId.has(it.parent_id) ? it.parent_id : null;
  }

  /** Em cada ciclo, solta o de menor id: o mesmo em qualquer aparelho e ordem de linhas. */
  private cutCycles(): void {
    const safe = new Set<string>();
    for (const start of this.byId.values()) {
      const trail: string[] = [];
      const seen = new Set<string>();
      let cur: Item | undefined = start;
      while (cur && !safe.has(cur.id) && !seen.has(cur.id)) {
        seen.add(cur.id);
        trail.push(cur.id);
        cur = cur.parent_id !== null ? this.byId.get(cur.parent_id) : undefined;
      }
      if (cur && seen.has(cur.id)) this.cut.add(trail.slice(trail.indexOf(cur.id)).reduce((a, b) => (a < b ? a : b)));
      for (const id of trail) safe.add(id);
    }
  }

  isOrphan(it: Item): boolean {
    return it.parent_id !== null && !this.byId.has(it.parent_id);
  }

  /** Pai na árvore mostrada (undefined em raiz, órfão ou item tirado de ciclo). */
  parentOf(it: Item): Item | undefined {
    const id = this.effectiveParent(it);
    return id === null ? undefined : this.byId.get(id);
  }

  children(id: string | null): Item[] {
    return this.kids.get(id) ?? [];
  }

  roots(): Item[] {
    return this.children(null);
  }

  /** Descendentes em ordem de árvore (profundidade primeiro). */
  subtree(id: string, opts: { includeSelf?: boolean } = {}): Item[] {
    const root = this.byId.get(id);
    if (!root) return [];
    const out: Item[] = opts.includeSelf ? [root] : [];
    const walk = (pid: string) => {
      for (const c of this.children(pid)) {
        out.push(c);
        walk(c.id);
      }
    };
    walk(id);
    return out;
  }

  /** Igual a subtree, com a profundidade relativa (filhos diretos = 1). */
  subtreeWithDepth(id: string | null, includeSelf = false): { item: Item; depth: number }[] {
    const out: { item: Item; depth: number }[] = [];
    if (id !== null) {
      const root = this.byId.get(id);
      if (!root) return out;
      if (includeSelf) out.push({ item: root, depth: 0 });
    }
    const walk = (pid: string | null, depth: number) => {
      for (const c of this.children(pid)) {
        out.push({ item: c, depth });
        walk(c.id, depth + 1);
      }
    };
    walk(id, 1);
    return out;
  }

  pathOf(id: string): PathInfo {
    const cached = this.pathCache.get(id);
    if (cached) return cached;
    const it = this.byId.get(id);
    if (!it) return { ancestors: [], text: "", orphan: false, cycle: false };
    const ancestors: Item[] = [];
    let orphan = this.isOrphan(it);
    let cycle = this.cut.has(id);
    let cur = this.parentOf(it);
    while (cur) {
      ancestors.unshift(cur);
      if (this.isOrphan(cur)) orphan = true;
      if (this.cut.has(cur.id)) cycle = true;
      cur = this.parentOf(cur);
    }
    const info: PathInfo = {
      ancestors,
      text: [...ancestors.map((a) => a.title), it.title].join(" / "),
      orphan,
      cycle,
    };
    this.pathCache.set(id, info);
    return info;
  }

  inside(id: string): Inside {
    const cached = this.insideCache.get(id);
    if (cached) return cached;
    const sum: Inside = { start: null, end: null, total: 0, done: 0, undated: 0 };
    const add = (from: string | null, to: string | null) => {
      if (from && (!sum.start || from < sum.start)) sum.start = from;
      if (to && (!sum.end || to > sum.end)) sum.end = to;
    };
    for (const c of this.children(id)) {
      const below = this.inside(c.id);
      add(below.start, below.end);
      sum.total += below.total;
      sum.done += below.done;
      sum.undated += below.undated;
      if (!isWork(c)) continue;
      sum.total++;
      if (this.isDone(c.status)) sum.done++;
      const from = c.start ?? c.end;
      const to = c.end ?? c.start;
      const reserved = slotDays(c);
      if (from && to) add(dayOf(from), dayOf(to));
      else if (reserved.length) for (const d of reserved) add(d.from, d.to);
      else if (!this.isDone(c.status)) sum.undated++;
    }
    this.insideCache.set(id, sum);
    return sum;
  }

  /** Projeto a que o item pertence (ele mesmo, se for projeto). */
  projectOf(id: string): Item | undefined {
    const it = this.byId.get(id);
    return it?.type === "project" ? it : this.pathOf(id).ancestors.find((a) => a.type === "project");
  }

  /** Tira da lista o que já está dentro de outro item dela (excluir ou mover o de cima leva o resto). */
  topmost(ids: string[]): Item[] {
    return ids.map((id) => this.byId.get(id)).filter((i): i is Item => !!i && !ids.some((o) => this.isDescendant(i.id, o)));
  }

  isDescendant(id: string, maybeAncestor: string): boolean {
    const it = this.byId.get(id);
    for (let cur = it && this.parentOf(it); cur; cur = this.parentOf(cur)) if (cur.id === maybeAncestor) return true;
    return false;
  }

  /** Regras de hierarquia para um item do tipo `type` sob `parentId`. */
  canAttach(type: ItemType, parentId: string | null): MoveCheck {
    if (parentId === null) {
      if (type === "activity") return { ok: false, reason: "Atividade precisa estar dentro de um projeto." };
      return { ok: true };
    }
    if (type === "project") return { ok: false, reason: "Projeto não pode ter pai." };
    const parent = this.byId.get(parentId);
    if (!parent) return { ok: false, reason: "Pai não encontrado." };
    if (type === "activity" && parent.type !== "project")
      return { ok: false, reason: "O pai de uma atividade precisa ser um projeto." };
    return { ok: true };
  }

  /** canAttach + proibição de ciclos. `as` testa o movimento como se o item fosse de outro tipo. */
  canMove(id: string, newParentId: string | null, as?: ItemType): MoveCheck {
    const it = this.byId.get(id);
    if (!it) return { ok: false, reason: "Item não encontrado." };
    if (newParentId === id) return { ok: false, reason: "Um item não pode ser pai de si mesmo." };
    const r = this.canAttach(as ?? it.type, newParentId);
    if (!r.ok) return r;
    if (newParentId !== null && this.isDescendant(newParentId, id))
      return { ok: false, reason: "Não é possível mover um item para dentro de um descendente." };
    if (this.cut.size && newParentId !== null) {
      // com um ciclo nos dados, a árvore mostrada não tem todos os pais gravados
      const seen = new Set<string>();
      for (let cur = this.byId.get(newParentId); cur && !seen.has(cur.id); cur = this.byId.get(cur.parent_id ?? "")) {
        if (cur.id === id) return { ok: false, reason: "Há um ciclo de pais nos dados: mova antes o item marcado com ⚠." };
        seen.add(cur.id);
      }
    }
    return { ok: true };
  }

  /** Pré-requisitos existentes (ignora ids excluídos ou desconhecidos). */
  dependencies(id: string): Item[] {
    const it = this.byId.get(id);
    if (!it) return [];
    return it.depends_on.map((d) => this.byId.get(d)).filter((d): d is Item => !!d);
  }

  /** Tipos que `id` pode assumir onde está: respeita o pai e os filhos (atividade dentro → só projeto). */
  typeChoices(id: string): ItemType[] {
    const it = this.byId.get(id);
    if (!it) return [];
    const kids = this.children(id);
    return (["project", "activity", "meeting", "task"] as const).filter(
      (t) => t === it.type || (this.canAttach(t, it.parent_id).ok && kids.every((k) => k.type !== "activity" || t === "project")),
    );
  }

  /** `id` pode passar a depender de `onId`? Sem auto-dependência, sem ancestral/descendente, sem ciclo. */
  canDepend(id: string, onId: string): MoveCheck {
    const it = this.byId.get(id);
    const on = this.byId.get(onId);
    if (!it || !on) return { ok: false, reason: "Item não encontrado." };
    if (id === onId) return { ok: false, reason: "Um item não pode depender de si mesmo." };
    if (it.depends_on.includes(onId)) return { ok: false, reason: "Essa dependência já existe." };
    if (this.isDescendant(id, onId) || this.isDescendant(onId, id))
      return { ok: false, reason: "Não dá para criar dependência entre um item e seu ancestral ou descendente." };
    // ciclo: onId já depende (direta ou indiretamente) de id?
    const seen = new Set<string>();
    const stack = [onId];
    while (stack.length) {
      const cur = stack.pop() as string;
      if (cur === id) return { ok: false, reason: "Essa dependência criaria um ciclo." };
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const d of this.byId.get(cur)?.depends_on ?? []) stack.push(d);
    }
    return { ok: true };
  }
}
