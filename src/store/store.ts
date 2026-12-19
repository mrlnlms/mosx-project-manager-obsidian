// Store em memória sobre o JSONL (SPEC §4, §8). Puro: disco só via Storage.
import { formatDate, formatStamp } from "../model/dates";
import { ItemIndex } from "../model/tree";
import type { Item, ItemType, Status } from "../model/types";
import { fieldErrors, serializeItem } from "../model/validate";
import { newId } from "./ids";
import { joinJsonl, parseJsonl, winners, type Line } from "./jsonl";
import type { Storage } from "./storage";

export interface NewItem {
  type: ItemType;
  title: string;
  parent_id?: string | null;
  status?: Status;
  start?: string | null;
  end?: string | null;
  tags?: string[];
}

export type ItemPatch = Partial<Pick<Item, "title" | "status" | "start" | "end" | "tags" | "note" | "description">>;

export interface StoreOptions {
  /** Caminho do arquivo no vault, ex.: "_data/items.jsonl". */
  path: string;
  now?: () => Date;
  debounceMs?: number;
  random?: () => number;
  warn?: (msg: string) => void;
  /** Falha de escrita (o store continua sujo e tenta de novo na próxima mutação/flush). */
  onWriteError?: (err: unknown) => void;
}

export class Store {
  private lines: Line[] = [];
  /** id → índice da linha vencedora em `lines`. */
  private pos = new Map<string, number>();
  index = new ItemIndex([]);

  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private dirty = false;
  private writing = false;
  private knownMtime: number | null = null;

  private readonly now: () => Date;
  private readonly debounceMs: number;
  private readonly random: () => number;
  private readonly warn: (msg: string) => void;

  constructor(
    private readonly storage: Storage,
    private readonly opts: StoreOptions,
  ) {
    this.now = opts.now ?? (() => new Date());
    this.debounceMs = opts.debounceMs ?? 300;
    this.random = opts.random ?? Math.random;
    this.warn = opts.warn ?? ((m) => console.warn(`[work-items] ${m}`));
  }

  get path(): string {
    return this.opts.path;
  }

  // ---------- leitura ----------

  async load(): Promise<void> {
    const path = this.opts.path;
    if (!(await this.storage.exists(path))) {
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (dir && !(await this.storage.exists(dir))) await this.storage.mkdir(dir);
      await this.storage.write(path, "");
    }
    const text = await this.storage.read(path);
    const parsed = parseJsonl(text);
    for (const w of parsed.warnings) this.warn(`${path}: ${w} (ignorada)`);
    this.lines = parsed.lines;
    this.rebuild();
    this.knownMtime = (await this.storage.stat(path))?.mtime ?? null;
  }

  /** Recarrega do disco (descarta nada: só chamar sem escrita pendente) e notifica. */
  async reload(): Promise<void> {
    await this.flush();
    await this.load();
    this.emit();
  }

  /**
   * Compara o mtime com o da última leitura/escrita nossa. Se mudou por fora,
   * recarrega e notifica. Ignora enquanto houver escrita pendente ou em curso.
   */
  async checkExternal(): Promise<boolean> {
    if (this.dirty || this.writing || this.timer) return false;
    const st = await this.storage.stat(this.opts.path);
    if (!st || st.mtime === this.knownMtime) return false;
    if (this.dirty || this.writing || this.timer) return false;
    await this.load();
    this.emit();
    return true;
  }

  get(id: string): Item | undefined {
    return this.index.get(id);
  }

  children(id: string | null): Item[] {
    return this.index.children(id);
  }

  on(_event: "change", cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  // ---------- mutações ----------

  create(input: NewItem): Item {
    const parentId = input.parent_id ?? null;
    const check = this.index.canAttach(input.type, parentId);
    if (!check.ok) throw new Error(check.reason);
    const stamp = formatStamp(this.now());
    let start = input.start ?? null;
    let end = input.end ?? null;
    if (input.type === "meeting" && !start) {
      // reunião exige início e fim com hora: padrão hoje 09:00–10:00
      const today = formatDate(this.now());
      start = `${today}T09:00`;
      end = end ?? `${today}T10:00`;
    }
    if (input.type === "meeting" && start && !end) end = start;
    const item: Item = {
      id: newId(input.type, input.title, (id) => this.idTaken(id), this.random),
      type: input.type,
      parent_id: parentId,
      title: input.title.trim(),
      status: input.status ?? "todo",
      start,
      end,
      tags: input.tags ?? [],
      note: null,
      event_id: null,
      created: stamp,
      updated: stamp,
      deleted: false,
      depends_on: [],
      order: null,
      description: null,
    };
    this.assertValid(item);
    this.lines.push({ raw: serializeItem(item), item });
    this.commit();
    return item;
  }

  update(id: string, patch: ItemPatch): Item {
    const cur = this.requireItem(id);
    const next: Item = { ...cur, ...patch, updated: formatStamp(this.now()) };
    if (patch.title !== undefined) next.title = patch.title.trim();
    if (patch.description !== undefined) next.description = patch.description?.trim() || null;
    this.assertValid(next);
    this.replace(next);
    this.commit();
    return next;
  }

  move(id: string, parentId: string | null): Item {
    const cur = this.requireItem(id);
    const check = this.index.canMove(id, parentId);
    if (!check.ok) throw new Error(check.reason);
    const next: Item = { ...cur, parent_id: parentId, updated: formatStamp(this.now()) };
    this.replace(next);
    this.commit();
    return next;
  }

  /** Muda o tipo (projeto/atividade/tarefa), se for válido onde o item está. */
  changeType(id: string, type: ItemType): Item {
    const cur = this.requireItem(id);
    if (cur.type === type) return cur;
    if (!this.index.typeChoices(id).includes(type)) {
      const attach = this.index.canAttach(type, cur.parent_id);
      throw new Error(attach.ok ? "Um item com atividades dentro só pode ser projeto." : attach.reason);
    }
    const next: Item = { ...cur, type, updated: formatStamp(this.now()) };
    if (type === "meeting") {
      // reunião exige início e fim com hora: o dia do item (ou hoje), 09:00–10:00
      const day = (cur.start ?? cur.end ?? formatDate(this.now())).slice(0, 10);
      next.start = `${day}T09:00`;
      next.end = `${day}T10:00`;
    } else if (cur.type === "meeting") {
      next.start = cur.start?.slice(0, 10) ?? null;
      next.end = cur.end?.slice(0, 10) ?? null;
    }
    this.assertValid(next);
    this.replace(next);
    this.commit();
    return next;
  }

  /**
   * Coloca `id` como filho de `parentId` na posição `index` (entre os irmãos, sem contar ele mesmo).
   * Renumera `order` dos irmãos (1, 2, 3…); só as linhas cuja posição muda são reescritas.
   * Atividade levada para fora de um projeto vira tarefa (arrastar não deve esbarrar na regra de tipo).
   */
  reorder(id: string, parentId: string | null, index: number): { item: Item; converted: boolean } {
    const cur = this.requireItem(id);
    let type = cur.type;
    if (parentId !== cur.parent_id) {
      let check = this.index.canMove(id, parentId);
      if (!check.ok && cur.type === "activity" && this.index.canMove(id, parentId, "task").ok) {
        type = "task";
        check = { ok: true };
      }
      if (!check.ok) throw new Error(check.reason);
    }
    const siblings = this.index.children(parentId).filter((s) => s.id !== id);
    const at = Math.max(0, Math.min(index, siblings.length));
    siblings.splice(at, 0, cur);
    const stamp = formatStamp(this.now());
    siblings.forEach((s, i) => {
      const order = i + 1;
      if (s.id === id) this.replace({ ...s, type, parent_id: parentId, order, updated: stamp });
      else if (s.order !== order) this.replace({ ...s, order, updated: stamp });
    });
    this.commit();
    return { item: this.requireItem(id), converted: type !== cur.type };
  }

  /** `id` passa a depender de `onId` (onId termina antes de id começar). */
  addDependency(id: string, onId: string): Item {
    const cur = this.requireItem(id);
    const check = this.index.canDepend(id, onId);
    if (!check.ok) throw new Error(check.reason);
    const next: Item = { ...cur, depends_on: [...cur.depends_on, onId], updated: formatStamp(this.now()) };
    this.replace(next);
    this.commit();
    return next;
  }

  removeDependency(id: string, onId: string): Item {
    const cur = this.requireItem(id);
    if (!cur.depends_on.includes(onId)) return cur;
    const next: Item = { ...cur, depends_on: cur.depends_on.filter((d) => d !== onId), updated: formatStamp(this.now()) };
    this.replace(next);
    this.commit();
    return next;
  }

  /** Soft delete do item e de toda a subárvore, numa só escrita. Devolve os itens marcados. */
  remove(id: string): Item[] {
    this.requireItem(id);
    const stamp = formatStamp(this.now());
    const affected = this.index.subtree(id, { includeSelf: true });
    for (const it of affected) this.replace({ ...it, deleted: true, updated: stamp });
    this.commit();
    return affected;
  }

  /** Grava agora o que estiver pendente e espera a fila esvaziar. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      this.enqueueWrite();
    }
    return this.chain;
  }

  // ---------- internos ----------

  private idTaken(id: string): boolean {
    return this.lines.some((l) => l.item?.id === id);
  }

  private requireItem(id: string): Item {
    const it = this.index.get(id);
    if (!it) throw new Error(`Item não encontrado: ${id}`);
    return it;
  }

  private assertValid(item: Item): void {
    const errs = fieldErrors(item);
    if (errs.length) throw new Error(errs.join(" "));
  }

  /** Atualiza a linha vencedora do id no lugar. */
  private replace(item: Item): void {
    const i = this.pos.get(item.id);
    if (i === undefined) throw new Error(`Item não encontrado: ${item.id}`);
    this.lines[i] = { raw: serializeItem(item), item };
  }

  private rebuild(): void {
    this.pos = winners(this.lines);
    const items: Item[] = [];
    for (const i of this.pos.values()) items.push(this.lines[i].item as Item);
    this.index = new ItemIndex(items);
  }

  private commit(): void {
    this.rebuild();
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.enqueueWrite();
    }, this.debounceMs);
    this.emit();
  }

  private enqueueWrite(): void {
    this.chain = this.chain.then(async () => {
      if (!this.dirty) return;
      this.dirty = false;
      this.writing = true;
      try {
        await this.storage.write(this.opts.path, joinJsonl(this.lines));
        this.knownMtime = (await this.storage.stat(this.opts.path))?.mtime ?? null;
      } catch (e) {
        this.dirty = true;
        if (this.opts.onWriteError) this.opts.onWriteError(e);
        else this.warn(`falha ao gravar: ${String(e)}`);
      } finally {
        this.writing = false;
      }
    });
  }

  private emit(): void {
    for (const cb of [...this.listeners]) {
      try {
        cb();
      } catch (e) {
        console.error("[work-items] listener", e);
      }
    }
  }
}
