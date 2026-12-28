// Índices e regras de hierarquia (SPEC §4 Leitura, §5). Puro.
import type { Item, ItemType } from "./types";

export interface PathInfo {
  /** Ancestrais da raiz até o pai (sem o próprio item). */
  ancestors: Item[];
  /** Títulos da raiz até o item, unidos por " / ". */
  text: string;
  /** O item (ou algum ancestral) aponta para um pai inexistente. */
  orphan: boolean;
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

  constructor(items: Iterable<Item>) {
    for (const it of items) if (!it.deleted) this.byId.set(it.id, it);
    for (const it of this.byId.values()) {
      const key = this.effectiveParent(it);
      let list = this.kids.get(key);
      if (!list) this.kids.set(key, (list = []));
      list.push(it);
    }
    for (const list of this.kids.values()) list.sort(siblingOrder);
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

  /** Pai que existe na base; órfão vira raiz. */
  private effectiveParent(it: Item): string | null {
    return it.parent_id !== null && this.byId.has(it.parent_id) ? it.parent_id : null;
  }

  isOrphan(it: Item): boolean {
    return it.parent_id !== null && !this.byId.has(it.parent_id);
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
    if (!it) return { ancestors: [], text: "", orphan: false };
    const ancestors: Item[] = [];
    let orphan = this.isOrphan(it);
    let cur = it.parent_id !== null ? this.byId.get(it.parent_id) : undefined;
    const seen = new Set<string>([it.id]);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      ancestors.unshift(cur);
      if (this.isOrphan(cur)) orphan = true;
      cur = cur.parent_id !== null ? this.byId.get(cur.parent_id) : undefined;
    }
    const info: PathInfo = {
      ancestors,
      text: [...ancestors.map((a) => a.title), it.title].join(" / "),
      orphan,
    };
    this.pathCache.set(id, info);
    return info;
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
    let cur = this.byId.get(id);
    const seen = new Set<string>();
    while (cur && cur.parent_id !== null && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.parent_id === maybeAncestor) return true;
      cur = this.byId.get(cur.parent_id);
    }
    return false;
  }

  /** Regras de hierarquia da SPEC §3 para um item do tipo `type` sob `parentId`. */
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
