// Store em memória sobre o JSONL (SPEC §4, §8). Puro: disco só via Storage.
import { formatDate, formatStamp } from "../model/dates";
import { noteTitle } from "../model/project";
import { ItemIndex } from "../model/tree";
import { sanitizeFileName } from "../notes/paths";
import type { Item, ItemType, Status } from "../model/types";
import { fieldErrors, serializeItem } from "../model/validate";
import { newId } from "./ids";
import { joinJsonl, parseJsonl, winners, type Line } from "./jsonl";
import type { ProjectNotes } from "./projects";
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

export type ItemPatch = Partial<Pick<Item, "title" | "status" | "start" | "end" | "tags" | "note" | "description" | "category">>;

export interface StoreOptions {
  /** Caminho do arquivo no vault, ex.: "_data/items.jsonl". */
  path: string;
  now?: () => Date;
  debounceMs?: number;
  random?: () => number;
  warn?: (msg: string) => void;
  /** Falha de escrita (o store continua sujo e tenta de novo na próxima mutação/flush). */
  onWriteError?: (err: unknown) => void;
  /** Notas de projeto. Sem isto, projeto é uma linha do JSONL como qualquer item. */
  projects?: ProjectNotes;
  /** Falha ao gravar uma nota de projeto (a mudança em memória já foi desfeita). */
  onProjectError?: (err: unknown, item: Item) => void;
}

/** Igual, sem contar `updated` (muda a cada tecla no texto da nota). */
function sameProject(a: Item, b: Item): boolean {
  return JSON.stringify({ ...a, updated: "" }) === JSON.stringify({ ...b, updated: "" });
}

export class Store {
  private lines: Line[] = [];
  /** id → índice da linha vencedora em `lines`. */
  private pos = new Map<string, number>();
  index = new ItemIndex([]);
  /** Projetos que vivem em notas, por id. Linha do JSONL com o mesmo id tem precedência (projeto antigo). */
  private readonly projects = new Map<string, Item>();
  /** Notas com gravação na fila: id → último estado gravado (null = nota ainda não existe). */
  private readonly projectQueue = new Map<string, Item | null>();
  /** Notas sendo gravadas ou desligadas agora: a leitura do vault não sobrescreve. */
  private readonly projectBusy = new Set<string>();

  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private dirty = false;
  private writing = false;
  private knownMtime: number | null = null;
  /** Texto do arquivo como o conhecemos: editar só uma nota de projeto não regrava o JSONL. */
  private written = "";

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
    this.written = joinJsonl(this.lines);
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
      category: input.type === "project" ? "projeto" : null,
    };
    this.assertValid(item);
    if (item.type === "project" && this.opts.projects) {
      this.putProject(item, null);
      this.refresh();
      return item;
    }
    this.lines.push({ raw: serializeItem(item), item });
    this.commit();
    return item;
  }

  update(id: string, patch: ItemPatch): Item {
    const cur = this.requireItem(id);
    const next: Item = { ...cur, ...patch, updated: formatStamp(this.now()) };
    if (patch.title !== undefined) next.title = patch.title.trim();
    if (next.title !== cur.title && this.isNoteProject(id) && sanitizeFileName(next.title) !== next.title)
      throw new Error('O título do projeto é o nome da nota e não pode ter \\ / : * ? " < > | # ^ [ ].');
    if (patch.category !== undefined) next.category = patch.category?.trim() || null;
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
    if (this.opts.projects && (type === "project" || this.isNoteProject(id))) return this.changeHome(cur, next);
    this.replace(next);
    this.commit();
    return next;
  }

  /**
   * Item que troca de casa (linha ⇄ nota de projeto). Ganha um id novo, porque o prefixo
   * "prj-" é o que marca a nota como projeto; filhos e dependentes passam a apontar para ele.
   * O destino é gravado antes de a origem ser desligada: falha no meio não perde o item.
   */
  private changeHome(cur: Item, changed: Item): Item {
    const next: Item = { ...changed, id: newId(changed.type, changed.title, (i) => this.idTaken(i), this.random) };
    delete next.problems;
    const fromNote = this.isNoteProject(cur.id);
    if (next.type === "project") {
      next.category ??= "projeto";
      this.putProject(next, null);
    } else this.lines.push({ raw: serializeItem(next), item: next });
    for (const it of this.index.all()) {
      if (it.id === cur.id) continue;
      const isChild = it.parent_id === cur.id;
      if (!isChild && !it.depends_on.includes(cur.id)) continue;
      this.replace({
        ...it,
        parent_id: isChild ? next.id : it.parent_id,
        depends_on: it.depends_on.map((d) => (d === cur.id ? next.id : d)),
        updated: next.updated,
      });
    }
    if (fromNote) {
      this.projects.delete(cur.id);
      this.commit();
      this.releaseProject(cur, next.id);
    } else {
      this.replace({ ...cur, deleted: true, updated: next.updated });
      this.commit();
    }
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
    const notes = affected.filter((it) => this.isNoteProject(it.id));
    for (const it of affected) {
      if (this.isNoteProject(it.id)) this.projects.delete(it.id);
      else this.replace({ ...it, deleted: true, updated: stamp });
    }
    this.commit();
    for (const it of notes) this.releaseProject(it, null);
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

  // ---------- projetos em notas ----------

  /** O projeto vive numa nota (e não numa linha antiga do JSONL). */
  isNoteProject(id: string): boolean {
    return this.projects.has(id) && !this.pos.has(id);
  }

  newProjectId(title: string): string {
    return newId("project", title, (id) => this.idTaken(id), this.random);
  }

  /**
   * Estado lido de uma nota: `item` null = a nota não é projeto (mais).
   * Devolve "duplicate" se outra nota já usa o id (cópia de nota): a primeira fica valendo.
   */
  syncProjectNote(path: string, item: Item | null): "ok" | "duplicate" {
    let changed = false;
    for (const p of [...this.projects.values()]) {
      if (p.note !== path || p.id === item?.id || this.projectPending(p.id)) continue;
      this.projects.delete(p.id);
      changed = true;
    }
    if (item && !this.projectPending(item.id)) {
      const prev = this.projects.get(item.id);
      if (prev && prev.note !== path) {
        if (changed) this.refresh();
        return "duplicate";
      }
      this.projects.set(item.id, item);
      if (!prev || !sameProject(prev, item)) changed = true;
    }
    if (changed) this.refresh();
    return "ok";
  }

  /** A nota mudou de nome ou de pasta; o título do projeto é o nome do arquivo. */
  renameProjectNote(oldPath: string, path: string, title: string): void {
    for (const p of this.projects.values()) {
      if (p.note !== oldPath) continue;
      // com edição na fila, o título em memória é mais novo que o do arquivo
      this.projects.set(p.id, { ...p, note: path, title: this.projectQueue.has(p.id) ? p.title : title });
      this.refresh();
      return;
    }
  }

  /** Projetos que ainda são linhas do JSONL. */
  lineProjects(): Item[] {
    return this.index.all().filter((i) => i.type === "project" && this.pos.has(i.id));
  }

  /**
   * Passa um projeto do JSONL para a nota, com o mesmo id. A linha só sai do arquivo
   * depois que a nota foi gravada.
   */
  async moveProjectToNote(id: string): Promise<void> {
    const notes = this.opts.projects;
    const cur = this.requireItem(id);
    if (!notes || cur.type !== "project" || !this.pos.has(id)) return;
    const item: Item = { ...cur, category: cur.category ?? "projeto" };
    this.projectBusy.add(id);
    try {
      const path = await notes.save(item, null);
      this.projects.set(id, { ...item, note: path, title: noteTitle(path) });
      this.lines = this.lines.filter((l) => l.item?.id !== id);
      this.commit();
      await this.flush();
    } finally {
      this.projectBusy.delete(id);
    }
  }

  private projectPending(id: string): boolean {
    return this.projectQueue.has(id) || this.projectBusy.has(id);
  }

  /** Atualiza em memória e põe a gravação da nota na fila (edições seguidas viram uma só). */
  private putProject(item: Item, base: Item | null): void {
    this.projects.set(item.id, item);
    if (this.projectQueue.has(item.id)) return;
    this.projectQueue.set(item.id, base);
    this.chain = this.chain.then(() => this.saveProject(item.id));
  }

  private async saveProject(id: string): Promise<void> {
    const base = this.projectQueue.get(id) ?? null;
    this.projectQueue.delete(id);
    const item = this.projects.get(id);
    if (!item || !this.opts.projects) return;
    this.projectBusy.add(id);
    try {
      const path = await this.opts.projects.save(item, base);
      const cur = this.projects.get(id);
      if (cur) {
        const title = this.projectQueue.has(id) ? cur.title : noteTitle(path);
        if (cur.note !== path || cur.title !== title) {
          this.projects.set(id, { ...cur, note: path, title });
          this.refresh();
        }
      }
    } catch (e) {
      this.projectQueue.delete(id);
      const cur = this.projects.get(id) ?? item;
      if (base) this.projects.set(id, { ...base, note: cur.note });
      else {
        // a nota não pôde ser criada: guarda o projeto no JSONL para não perder nada
        this.projects.delete(id);
        this.lines.push({ raw: serializeItem(cur), item: cur });
        this.commit();
      }
      this.refresh();
      this.projectError(e, item);
    } finally {
      this.projectBusy.delete(id);
    }
  }

  /** Desliga a nota depois que o JSONL já foi gravado. */
  private releaseProject(item: Item, newId: string | null): void {
    this.projectBusy.add(item.id);
    void this.flush();
    this.chain = this.chain.then(async () => {
      try {
        const note = item.note;
        if (note) await this.opts.projects?.release(item, newId);
      } catch (e) {
        this.projectError(e, item);
      } finally {
        this.projectBusy.delete(item.id);
      }
    });
  }

  private projectError(e: unknown, item: Item): void {
    if (this.opts.onProjectError) this.opts.onProjectError(e, item);
    else this.warn(`falha ao gravar a nota de "${item.title}": ${String(e)}`);
  }

  // ---------- internos ----------

  private idTaken(id: string): boolean {
    return this.projects.has(id) || this.lines.some((l) => l.item?.id === id);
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

  /** Atualiza a linha vencedora do id no lugar, ou a nota, se o projeto vive numa. */
  private replace(item: Item): void {
    if (this.isNoteProject(item.id)) {
      this.putProject(item, this.projects.get(item.id) ?? null);
      return;
    }
    const i = this.pos.get(item.id);
    if (i === undefined) throw new Error(`Item não encontrado: ${item.id}`);
    this.lines[i] = { raw: serializeItem(item), item };
  }

  private rebuild(): void {
    this.pos = winners(this.lines);
    const items: Item[] = [];
    for (const i of this.pos.values()) items.push(this.lines[i].item as Item);
    for (const p of this.projects.values()) if (!this.pos.has(p.id)) items.push(p);
    this.index = new ItemIndex(items);
  }

  /** Refaz o índice e avisa as views, sem gravar o JSONL. */
  private refresh(): void {
    this.rebuild();
    this.emit();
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
      const text = joinJsonl(this.lines);
      if (text === this.written) return;
      this.writing = true;
      try {
        await this.storage.write(this.opts.path, text);
        this.written = text;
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
