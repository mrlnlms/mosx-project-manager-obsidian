// Store em memória sobre o JSONL. Puro: disco só via Storage.
import { formatDate, formatStamp } from "../model/dates";
import { noteTitle } from "../model/project";
import { siblingsAsSeen } from "../model/query";
import { sortSlots } from "../model/slots";
import { ItemIndex } from "../model/tree";
import { sanitizeFileName } from "../notes/paths";
import type { Item, ItemType, Slot, Status } from "../model/types";
import { fieldErrors, serializeItem } from "../model/validate";
import { takeBack, trimStep, type Step } from "./history";
import { newId } from "./ids";
import { joinJsonl, parseJsonl, winners, type Line } from "./jsonl";
import { mergeLines } from "./merge";
import type { ProjectNotes } from "./projects";
import type { Storage } from "./storage";

export interface NewItem {
  type: ItemType;
  title: string;
  parent_id?: string | null;
  /** Só vale para projeto. */
  category?: string;
  status?: Status;
  start?: string | null;
  end?: string | null;
  description?: string;
  /** Horários reservados. Projeto não tem. */
  slots?: Slot[];
  /** Posição entre os irmãos; sem isto vale a ordem natural (siblingOrder). */
  place?: "first" | "last";
}

export type ItemPatch = Partial<Pick<Item, "title" | "status" | "start" | "end" | "note" | "description" | "category" | "color" | "slots">>;

export interface StoreOptions {
  /** Caminho do arquivo, a partir da raiz do vault. */
  path: string;
  now?: () => Date;
  debounceMs?: number;
  random?: () => number;
  /** Os status criados pelo usuário que contam como feito. */
  finished?: () => ReadonlySet<Status>;
  warn?: (msg: string) => void;
  /** Falha de escrita: avisa uma vez até voltar a gravar (checkExternal, flush e a próxima mutação tentam de novo). */
  onWriteError?: (err: unknown) => void;
  /** Notas de projeto. Sem isto, projeto é uma linha do JSONL como qualquer item. */
  projects?: ProjectNotes;
  /** Falha ao gravar uma nota de projeto (a mudança em memória já foi desfeita). */
  onProjectError?: (err: unknown, item: Item) => void;
}

/** Quantas ações dá para desfazer. */
const MAX_STEPS = 100;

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
  /** Notas com gravação na fila: id → último estado gravado. */
  private readonly projectQueue = new Map<string, Item>();
  /** Notas sendo gravadas agora: a leitura do vault não sobrescreve. */
  private readonly projectBusy = new Set<string>();
  /** Notas à espera de perder o item_id: até lá, a leitura do vault não traz o projeto de volta. */
  private readonly releasing = new Set<string>();
  /** Projeto excluído ou desvinculado durante a gravação da nota: id → caminho com que ela ficou. */
  private readonly lateNote = new Map<string, string>();
  /** Projeto excluído com edição que não chegou à nota: id → o que a nota tem. */
  private readonly unsaved = new Map<string, Item>();

  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private dirty = false;
  private writing = false;
  private failing = false;
  private knownMtime: number | null = null;
  /** Texto do arquivo como o conhecemos: editar só uma nota de projeto não regrava o JSONL. */
  private written = "";

  /** O que dá para desfazer e para refazer, do mais antigo ao mais novo; some ao fechar o Obsidian. */
  private past: Step[] = [];
  private future: Step[] = [];
  /** A ação em curso: tudo o que muda no mesmo instante, ou dentro de `together`, é um passo só. */
  private step: Step | null = null;
  /** O item como estava ao sair: depois do passo que o criou, ele pode ter ganhado uma nota. */
  private readonly dropped = new Map<string, Item>();
  private recording = 0;
  private grouping = 0;
  /** O passo mexeu na identidade de um projeto com nota: não volta, nem o que veio antes dele. */
  private sealed = false;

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

  /** Lê o arquivo. Vai pela fila, para nunca se cruzar com uma escrita. */
  load(): Promise<void> {
    const run = this.chain.then(() => this.read());
    this.chain = run.catch(() => {}); // o erro é de quem chamou
    return run;
  }

  private async read(): Promise<void> {
    const path = this.opts.path;
    // o arquivo só nasce na primeira gravação: um vazio poderia ganhar do que a sincronização ainda vai trazer
    const exists = await this.storage.exists(path);
    if (!exists && this.written) throw new Error("o arquivo de dados não foi encontrado.");
    // antes de ler: se o arquivo mudar no meio, a próxima checagem percebe
    const mtime = (await this.storage.stat(path))?.mtime ?? null;
    const text = exists ? await this.storage.read(path) : "";
    // editado durante a leitura: a escrita pendente junta as duas coisas
    if (this.dirty) return;
    const parsed = parseJsonl(text);
    for (const w of parsed.warnings) this.warn(`${path}: ${w} (ignorada)`);
    this.lines = parsed.lines;
    this.written = text;
    this.rebuild();
    this.knownMtime = mtime;
  }

  /** Grava o pendente, recarrega do disco e notifica. */
  async reload(): Promise<void> {
    await this.flush();
    if (this.dirty) throw new Error("há mudanças que ainda não foram gravadas.");
    await this.load();
    this.emit();
  }

  /**
   * Compara o mtime com o da última leitura/escrita nossa. Se mudou por fora,
   * recarrega e notifica. Com escrita pendente não recarrega: ela já junta o que mudou.
   */
  async checkExternal(): Promise<boolean> {
    if (this.writing || this.timer) return false;
    if (this.dirty) {
      await this.flush(); // a última escrita falhou
      return false;
    }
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

  // ---------- desfazer ----------

  /** A última ação, para desfazê-la mais tarde (botão "Desfazer" dos avisos). */
  get lastStep(): Step | null {
    this.closeStep();
    return this.past[this.past.length - 1] ?? null;
  }

  /** Desfaz um passo e o devolve; null = nada a desfazer. Lança Error se tudo nele já mudou depois. */
  undo(step = this.lastStep): Step | null {
    this.closeStep();
    const i = step ? this.past.lastIndexOf(step) : -1;
    if (!step || i < 0) return null;
    this.past.splice(i, 1); // se falhar, não trava os anteriores
    this.apply(step.after, step.before);
    this.future.push(step);
    return step;
  }

  redo(): Step | null {
    this.closeStep();
    const step = this.future.pop();
    if (!step) return null;
    this.apply(step.before, step.after);
    this.past.push(step);
    return step;
  }

  /** Várias mudanças, mesmo com esperas no meio, num desfazer só. */
  async together<T>(run: () => Promise<T>): Promise<T> {
    if (!this.grouping) this.closeStep();
    this.grouping++;
    try {
      return await run();
    } finally {
      if (!--this.grouping) this.closeStep();
    }
  }

  private record<T>(run: () => T): T {
    this.recording++;
    try {
      return run();
    } finally {
      if (!--this.recording && this.step) {
        for (const id of this.step.before.keys()) this.step.after.set(id, this.live(id));
        if (!this.grouping) queueMicrotask(() => this.grouping || this.closeStep());
      }
    }
  }

  /** Antes de mudar um item: guarda como ele estava. */
  private touch(id: string): void {
    if (!this.recording) return;
    this.step ??= { before: new Map(), after: new Map() };
    if (!this.step.before.has(id)) this.step.before.set(id, this.live(id));
  }

  private closeStep(): void {
    const step = this.step && trimStep(this.step);
    const { sealed } = this;
    this.step = null;
    this.sealed = false;
    if (!step) return;
    this.future = [];
    this.past = sealed ? [] : [...this.past, step].slice(-MAX_STEPS);
  }

  private live(id: string): Item | null {
    const it = this.index.get(id);
    return it && !it.deleted ? it : null;
  }

  private apply(from: Step["before"], to: Step["before"]): void {
    const updated = formatStamp(this.now());
    const back: Item[] = [];
    const gone: Item[] = [];
    const changed: Item[] = [];
    for (const [id, was] of from) {
      const want = to.get(id) ?? null;
      const cur = this.live(id);
      if (!want) {
        if (cur) gone.push(cur);
      } else if (cur) {
        const next = was && takeBack(cur, was, want);
        if (next) changed.push({ ...next, updated });
      } else if (!was) back.push(this.dropped.get(id) ?? want);
    }
    if (!back.length && !gone.length && !changed.length) throw new Error("Não dá para voltar: isso já mudou depois, em outro lugar.");
    for (const it of changed) this.assertValid(it);
    for (const it of gone)
      if (this.index.children(it.id).some((c) => !from.has(c.id))) throw new Error(`Não dá para voltar: já há itens novos dentro de "${it.title}".`);
    this.putBack(back);
    for (const it of changed) this.replace(it);
    this.drop(gone);
  }

  // ---------- mutações ----------

  create(input: NewItem): Item {
    return this.record(() => this.createItem(input));
  }

  private createItem(input: NewItem): Item {
    const parentId = input.parent_id ?? null;
    const check = this.index.canAttach(input.type, parentId);
    if (!check.ok) throw new Error(check.reason);
    const stamp = formatStamp(this.now());
    // menor que todos: só o item novo é gravado, sem renumerar os irmãos (que podem ser notas)
    const order = input.place === "first" ? Math.min(1, ...this.index.children(parentId).map((s) => s.order ?? 1)) - 1 : null;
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
      note: null,
      event_id: null,
      created: stamp,
      updated: stamp,
      deleted: false,
      depends_on: [],
      order,
      description: input.description?.trim() || null,
      category: input.type === "project" ? (input.category ?? null) : null,
      color: null,
      slots: sortSlots(input.slots ?? []),
      board_order: null,
      done_at: this.index.isDone(input.status ?? "todo") ? stamp : null,
    };
    if (item.type === "project" && item.slots.length) throw new Error("Projeto não tem horários.");
    this.assertValid(item);
    this.touch(item.id);
    this.lines.push({ raw: serializeItem(item), item });
    this.commit();
    // com data, a ordem natural pode deixá-lo antes dos irmãos
    const siblings = this.index.children(parentId);
    if (input.place === "last" && siblings[siblings.length - 1].id !== item.id) return this.reorder(item.id, parentId, siblings.length).item;
    return item;
  }

  update(id: string, patch: ItemPatch): Item {
    return this.record(() => {
      const cur = this.requireItem(id);
      const next: Item = { ...cur, ...patch, updated: formatStamp(this.now()) };
      if (patch.title !== undefined) next.title = patch.title.trim();
      if (next.title !== cur.title && this.isNoteProject(id) && sanitizeFileName(next.title) !== next.title)
        throw new Error('O título do projeto é o nome da nota e não pode ter \\ / : * ? " < > | # ^ [ ].');
      if (patch.category !== undefined) next.category = patch.category?.trim() || null;
      if (patch.description !== undefined) next.description = patch.description?.trim() || null;
      if (next.status !== cur.status) next.done_at = this.index.isDone(next.status) ? next.updated : null;
      next.slots = patch.slots ? sortSlots(patch.slots) : cur.slots;
      if (cur.type === "project" && patch.slots?.length) throw new Error("Projeto não tem horários.");
      this.assertValid(next);
      this.replace(next);
      this.commit();
      return next;
    });
  }

  move(id: string, parentId: string | null): Item {
    return this.record(() => {
      const cur = this.requireItem(id);
      const check = this.index.canMove(id, parentId);
      if (!check.ok) throw new Error(check.reason);
      const next: Item = { ...cur, parent_id: parentId, updated: formatStamp(this.now()) };
      this.replace(next);
      this.commit();
      return next;
    });
  }

  /** Muda o tipo (projeto/atividade/tarefa), se for válido onde o item está. */
  changeType(id: string, type: ItemType): Item {
    return this.record(() => {
      const cur = this.requireItem(id);
      if (cur.type === type) return cur;
      if (!this.index.typeChoices(id).includes(type)) {
        const attach = this.index.canAttach(type, cur.parent_id);
        throw new Error(attach.ok ? "Um item com atividades dentro só pode ser projeto." : attach.reason);
      }
      const next: Item = { ...cur, type, updated: formatStamp(this.now()) };
      if (type === "meeting") {
        // reunião exige início e fim com hora: o primeiro horário reservado, ou o dia do item (ou hoje), 09:00–10:00
        const day = (cur.start ?? cur.end ?? formatDate(this.now())).slice(0, 10);
        next.start = cur.slots[0]?.start ?? `${day}T09:00`;
        next.end = cur.slots[0]?.end ?? `${day}T10:00`;
        next.slots = [];
      } else if (cur.type === "meeting") {
        next.start = cur.start?.slice(0, 10) ?? null;
        next.end = cur.end?.slice(0, 10) ?? null;
      }
      this.assertValid(next);
      if (this.opts.projects && (type === "project" || cur.type === "project")) return this.changeId(cur, next);
      this.replace(next);
      this.commit();
      return next;
    });
  }

  /**
   * Item que vira ou deixa de ser projeto ganha um id novo, porque o prefixo "prj-" é o que
   * marca a nota como projeto; filhos e dependentes passam a apontar para ele. O item novo
   * nasce como linha; a nota, se houver, é religada depois.
   */
  private changeId(cur: Item, changed: Item): Item {
    const next: Item = { ...changed, id: newId(changed.type, changed.title, (i) => this.idTaken(i), this.random) };
    delete next.problems;
    if (cur.note) this.sealed = this.recording > 0;
    this.touch(cur.id);
    this.touch(next.id);
    const fromNote = this.isNoteProject(cur.id);
    this.lines.push({ raw: serializeItem(next), item: next });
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
    if (fromNote) this.projects.delete(cur.id);
    else this.replace({ ...cur, deleted: true, updated: next.updated });
    this.commit();
    if (next.type === "project") {
      if (next.note) void this.moveProjectToNote(next.id).catch((e) => this.projectError(e, next));
    } else if (cur.note) this.releaseProject(cur, next.id);
    return next;
  }

  /** Troca o nome de um status criado pelo usuário em todos os itens que o usam. */
  renameStatus(from: Status, to: Status): void {
    this.record(() => {
      const updated = formatStamp(this.now());
      for (const i of this.index.all()) if (i.status === from) this.replace({ ...i, status: to, updated });
      this.commit();
    });
  }

  /** Posições no quadro (ver placeOnBoard); null = volta à ordem por data. `moved`: o que foi arrastado. */
  setBoardOrder(places: ReadonlyMap<string, number | null>, moved: readonly string[] = []): void {
    this.record(() => {
      const updated = formatStamp(this.now());
      for (const [id, board_order] of places) {
        const cur = this.requireItem(id);
        if (cur.board_order !== board_order) this.replace({ ...cur, board_order, updated });
      }
      if (this.step) this.step.moved = moved;
      this.commit();
    });
  }

  /**
   * Coloca `id` como filho de `parentId` na posição `index` (entre os irmãos, sem contar ele mesmo).
   * Renumera `order` dos irmãos (1, 2, 3…); só as linhas cuja posição muda são reescritas.
   * Atividade levada para fora de um projeto vira tarefa (arrastar não deve esbarrar na regra de tipo).
   */
  reorder(id: string, parentId: string | null, index: number, seen?: ReadonlyMap<string, number>): { item: Item; converted: boolean } {
    const converted = this.reorderMany([id], parentId, index, seen);
    return { item: this.requireItem(id), converted: converted > 0 };
  }

  /** Igual a reorder, com vários itens seguidos, na ordem dada e numa só escrita. Devolve quantas atividades viraram tarefa. `seen`: posições na tela, se ela não estiver na ordem natural (Gantt). */
  reorderMany(ids: string[], parentId: string | null, index: number, seen: ReadonlyMap<string, number> = new Map()): number {
    return this.record(() => {
      const moving = ids.map((id) => {
        const cur = this.requireItem(id);
        if (parentId === cur.parent_id || this.index.canMove(id, parentId).ok) return cur;
        if (cur.type === "activity" && this.index.canMove(id, parentId, "task").ok) return { ...cur, type: "task" as const };
        const check = this.index.canMove(id, parentId);
        throw new Error(check.ok ? "Não dá para mover aqui." : check.reason);
      });
      const converted = moving.filter((m) => m.type !== this.requireItem(m.id).type).length;
      const siblings = siblingsAsSeen(this.index.children(parentId), seen, (s) => s).filter((s) => !ids.includes(s.id));
      const at = Math.max(0, Math.min(index, siblings.length));
      siblings.splice(at, 0, ...moving);
      const stamp = formatStamp(this.now());
      siblings.forEach((s, i) => {
        const order = i + 1;
        if (ids.includes(s.id)) this.replace({ ...s, parent_id: parentId, order, updated: stamp });
        else if (s.order !== order) this.replace({ ...s, order, updated: stamp });
      });
      if (this.step) this.step.moved = ids;
      this.commit();
      return converted;
    });
  }

  /** `id` passa a depender de `onId` (onId termina antes de id começar). */
  addDependency(id: string, onId: string): Item {
    return this.record(() => {
      const cur = this.requireItem(id);
      const check = this.index.canDepend(id, onId);
      if (!check.ok) throw new Error(check.reason);
      const next: Item = { ...cur, depends_on: [...cur.depends_on, onId], updated: formatStamp(this.now()) };
      this.replace(next);
      this.commit();
      return next;
    });
  }

  removeDependency(id: string, onId: string): Item {
    return this.record(() => {
      const cur = this.requireItem(id);
      if (!cur.depends_on.includes(onId)) return cur;
      const next: Item = { ...cur, depends_on: cur.depends_on.filter((d) => d !== onId), updated: formatStamp(this.now()) };
      this.replace(next);
      this.commit();
      return next;
    });
  }

  /** Soft delete do item e de toda a subárvore, numa só escrita. Devolve os itens marcados. */
  remove(id: string): Item[] {
    this.requireItem(id);
    const affected = this.index.subtree(id, { includeSelf: true });
    this.record(() => this.drop(affected));
    return affected;
  }

  private drop(items: Item[]): void {
    const updated = formatStamp(this.now());
    const notes = items.filter((it) => this.isNoteProject(it.id));
    for (const it of items) {
      this.touch(it.id);
      this.dropped.set(it.id, it);
      if (this.isNoteProject(it.id)) this.projects.delete(it.id);
      else this.replace({ ...it, deleted: true, updated });
    }
    this.commit();
    for (const it of notes) this.releaseProject(it, null);
  }

  /** Desfaz `remove`: recebe a lista que ele devolveu. */
  restore(items: Item[]): void {
    this.record(() => {
      for (const it of items) this.touch(it.id);
      this.putBack(items);
      this.commit();
    });
  }

  private putBack(items: Item[]): void {
    const stamp = formatStamp(this.now());
    for (const it of items) {
      this.dropped.delete(it.id);
      if (this.pos.has(it.id)) this.replace({ ...it, deleted: false, updated: stamp });
      else {
        const item = { ...it, note: this.lateNote.get(it.id) ?? it.note };
        // base igual: só o item_id volta para a nota, a não ser que faltasse gravar algo
        this.putProject(item, this.unsaved.get(it.id) ?? item);
      }
    }
    if (items.length) this.rebuild();
  }

  /** Grava agora o que estiver pendente e espera a fila esvaziar. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.dirty) this.enqueueWrite();
    return this.chain;
  }

  // ---------- projetos em notas ----------

  /** O projeto vive numa nota (e não numa linha antiga do JSONL). */
  isNoteProject(id: string): boolean {
    return this.projects.has(id) && !this.pos.has(id);
  }

  /** Caminho atual da nota do item. */
  noteOf(item: Item): string | null {
    return this.index.get(item.id)?.note ?? null;
  }

  newProjectId(title: string): string {
    return newId("project", title, (id) => this.idTaken(id), this.random);
  }

  /**
   * Estado lido de uma nota: `item` null = a nota não é projeto (mais); o projeto continua
   * existindo sem nota. Devolve "duplicate" se outra nota já usa o id (cópia de nota): a
   * primeira fica valendo.
   */
  syncProjectNote(path: string, item: Item | null): "ok" | "duplicate" {
    let changed = false;
    for (const p of [...this.projects.values()]) {
      if (p.note !== path || p.id === item?.id || this.projectPending(p.id)) continue;
      this.detachProject(p);
      changed = true;
    }
    let result: "ok" | "duplicate" = "ok";
    if (item && !this.projectPending(item.id)) {
      const prev = this.projects.get(item.id);
      const line = this.lineOf(item.id);
      if (prev && prev.note !== path) result = "duplicate";
      else if (line && !line.deleted && line.type === "project" && line.note === null) {
        // a nota voltou: reassume o projeto, levando o que foi editado enquanto ela não existia
        this.projects.set(item.id, item);
        this.dropLine(item.id);
        if (line.updated > item.updated) this.putProject({ ...line, title: item.title, note: path }, item);
        changed = true;
      } else {
        this.projects.set(item.id, item);
        if (!prev || !sameProject(prev, item)) changed = true;
      }
    }
    if (changed) this.commit();
    return result;
  }

  /** A nota foi apagada: o projeto vira projeto sem nota, com os mesmos dados e itens. */
  projectNoteDeleted(path: string): void {
    const p = [...this.projects.values()].find((x) => x.note === path);
    if (!p) return;
    if (this.projectPending(p.id)) {
      // espera a gravação em curso terminar
      this.chain = this.chain.then(() => {
        const cur = this.projects.get(p.id);
        if (cur?.note !== path || this.opts.projects?.has(path)) return; // já tem outra nota ali
        this.detachProject(cur);
        this.commit();
      });
      return;
    }
    this.detachProject(p);
    this.commit();
  }

  /** Desvincula a nota: o projeto continua no plugin, com os itens; a nota fica no vault. */
  unlinkProjectNote(id: string): void {
    const cur = this.requireItem(id);
    if (cur.type !== "project" || !cur.note) return;
    if (this.isNoteProject(id)) this.detachProject(cur);
    else this.replace({ ...cur, note: null, updated: formatStamp(this.now()) });
    this.commit();
    this.releaseProject(cur, null);
  }

  private detachProject(p: Item): void {
    this.projects.delete(p.id);
    if (this.pos.has(p.id)) return; // projeto antigo: a linha já existe
    const item: Item = { ...p, note: null };
    delete item.problems;
    this.lines.push({ raw: serializeItem(item), item });
    this.rebuild();
  }

  private lineOf(id: string): Item | null {
    const i = this.pos.get(id);
    return i === undefined ? null : this.lines[i].item;
  }

  private dropLine(id: string): void {
    this.lines = this.lines.filter((l) => l.item?.id !== id);
    this.rebuild();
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
   * Passa um projeto do JSONL para a nota (criada se não existir), com o mesmo id. A linha só
   * sai do arquivo depois que a nota foi gravada; falha deixa tudo como estava.
   * `notePath` vincula uma nota existente: ela não é renomeada, o projeto assume o nome dela.
   */
  async moveProjectToNote(id: string, notePath?: string): Promise<void> {
    const notes = this.opts.projects;
    const line = this.requireItem(id);
    const item: Item = notePath ? { ...line, note: notePath, title: noteTitle(notePath) } : line;
    if (!notes || item.type !== "project" || !this.pos.has(id) || this.projectPending(id)) return;
    if (!id.startsWith("prj-")) {
      // item convertido em projeto por versão antiga: sem o prefixo a nota não seria reconhecida
      const next = this.changeId(line, { ...line, note: null });
      this.update(next.id, { note: item.note });
      return this.moveProjectToNote(next.id, notePath);
    }
    this.projectBusy.add(id);
    try {
      const path = await notes.save(item, null);
      const saved: Item = { ...item, note: path, title: noteTitle(path) };
      this.lateNote.delete(id);
      const cur = this.lineOf(id);
      if (!cur || cur.deleted) {
        await notes.release(saved, null); // excluído enquanto a nota era gravada
        return;
      }
      this.projects.set(id, saved);
      this.dropLine(id);
      // editado enquanto a nota era gravada
      if (cur !== line) this.putProject({ ...cur, note: path, title: cur.title === line.title ? saved.title : cur.title }, saved);
      this.commit();
      await this.flush();
    } finally {
      this.projectBusy.delete(id);
    }
  }

  private projectPending(id: string): boolean {
    return this.projectQueue.has(id) || this.projectBusy.has(id) || this.releasing.has(id);
  }

  /** Atualiza em memória e põe a gravação da nota na fila (edições seguidas viram uma só). */
  private putProject(item: Item, base: Item): void {
    this.projects.set(item.id, item);
    this.lateNote.delete(item.id);
    this.unsaved.delete(item.id);
    if (this.projectQueue.has(item.id)) return;
    this.projectQueue.set(item.id, base);
    this.chain = this.chain.then(() => this.saveProject(item.id));
  }

  private async saveProject(id: string): Promise<void> {
    const base = this.projectQueue.get(id);
    this.projectQueue.delete(id);
    const item = this.projects.get(id);
    if (!item && base) this.unsaved.set(id, base);
    if (!item || !base || !this.opts.projects) return;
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
      } else this.lateNote.set(id, path);
    } catch (e) {
      this.projectQueue.delete(id);
      const cur = this.projects.get(id);
      if (cur?.note && !this.opts.projects.has(cur.note)) {
        // a nota foi apagada: o projeto segue sem ela, com o que foi editado
        this.detachProject(cur);
        this.commit();
        return;
      }
      if (cur) this.projects.set(id, { ...base, note: cur.note });
      else this.unsaved.set(id, base);
      this.refresh();
      this.projectError(e, item);
    } finally {
      this.projectBusy.delete(id);
    }
  }

  /** Desliga a nota depois que o JSONL já foi gravado. */
  private releaseProject(item: Item, newId: string | null): void {
    this.releasing.add(item.id);
    void this.flush();
    this.chain = this.chain.then(async () => {
      try {
        if (this.projects.has(item.id)) return; // a exclusão foi desfeita enquanto esperava
        const note = this.lateNote.get(item.id) ?? item.note;
        if (note) await this.opts.projects?.release({ ...item, note }, newId);
      } catch (e) {
        this.projectError(e, item);
      } finally {
        this.releasing.delete(item.id);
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
    this.touch(item.id);
    const saved = this.isNoteProject(item.id) ? this.projects.get(item.id) : undefined;
    if (saved) {
      this.putProject(item, saved);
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
    this.index = new ItemIndex(items, this.opts.finished?.());
  }

  /** Refaz o índice e avisa as views, sem gravar o JSONL. */
  refresh(): void {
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
      if (joinJsonl(this.lines) === this.written) return;
      this.writing = true;
      let merged = false;
      try {
        const text = await this.storage.process(this.opts.path, (disk) => {
          // o arquivo mudou por fora, ou nunca foi lido: nada do que está lá pode se perder
          // (vazio ou ausente não é edição de ninguém: regrava o que temos)
          if (disk !== this.written && disk.trim()) {
            this.lines = mergeLines(this.written, this.lines, disk);
            this.written = disk;
            this.rebuild(); // as linhas mudaram de lugar: uma edição durante a gravação já usa as posições novas
            merged = true;
          }
          return joinJsonl(this.lines);
        });
        this.written = text;
        this.failing = false;
        const mtime = (await this.storage.stat(this.opts.path))?.mtime ?? null;
        // se alguém gravou logo depois de nós, o mtime já é o dele: a próxima checagem precisa recarregar
        this.knownMtime = (await this.storage.read(this.opts.path)) === text ? mtime : null;
      } catch (e) {
        this.dirty = true;
        if (!this.failing) {
          this.failing = true;
          if (this.opts.onWriteError) this.opts.onWriteError(e);
          else this.warn(`falha ao gravar: ${String(e)}`);
        }
      } finally {
        this.writing = false;
      }
      if (merged) this.emit();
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
