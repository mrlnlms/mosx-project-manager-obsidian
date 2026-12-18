// Acesso a disco (SPEC §8). Puro: produção implementa sobre app.vault.adapter,
// testes sobre memória.
//
// Desvio da spec: sem rename(). A escrita é direta (SPEC §4 permite) porque a
// documentação do adapter.rename não garante sobrescrever o destino em todas as
// plataformas. Em troca, mkdir() para criar a pasta de dados.

export interface FileStat {
  mtime: number;
  size: number;
}

export interface Storage {
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  stat(path: string): Promise<FileStat | null>;
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  list(dir: string): Promise<string[]>;
}

/** Implementação em memória, para testes. mtime é um contador (cada escrita avança). */
export class MemoryStorage implements Storage {
  readonly files = new Map<string, { data: string; mtime: number }>();
  readonly dirs = new Set<string>();
  private clock = 1;
  writes = 0;

  async read(path: string): Promise<string> {
    const f = this.files.get(path);
    if (!f) throw new Error(`ENOENT: ${path}`);
    return f.data;
  }
  async write(path: string, data: string): Promise<void> {
    this.writes++;
    this.files.set(path, { data, mtime: this.clock++ });
  }
  async stat(path: string): Promise<FileStat | null> {
    const f = this.files.get(path);
    return f ? { mtime: f.mtime, size: f.data.length } : null;
  }
  async exists(path: string): Promise<boolean> {
    return this.files.has(path) || this.dirs.has(path);
  }
  async mkdir(path: string): Promise<void> {
    this.dirs.add(path);
  }
  async list(dir: string): Promise<string[]> {
    return [...this.files.keys()].filter((p) => p.startsWith(dir + "/"));
  }
}
