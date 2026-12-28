// Acesso a disco (SPEC §8). Puro: produção implementa sobre app.vault.adapter,
// testes sobre memória.
//
// Sem write(): gravar por cima sem olhar o que está no disco perde o que mudou por fora.

export interface FileStat {
  mtime: number;
  size: number;
}

export interface Storage {
  read(path: string): Promise<string>;
  /** Lê, transforma e grava sem brecha no meio; arquivo ausente conta como vazio e é criado, com a pasta. Devolve o texto gravado. */
  process(path: string, fn: (data: string) => string): Promise<string>;
  stat(path: string): Promise<FileStat | null>;
  exists(path: string): Promise<boolean>;
}

/** Implementação em memória, para testes. mtime é um contador (cada escrita avança). */
export class MemoryStorage implements Storage {
  readonly files = new Map<string, { data: string; mtime: number }>();
  private clock = 1;
  writes = 0;

  async read(path: string): Promise<string> {
    const f = this.files.get(path);
    if (!f) throw new Error(`ENOENT: ${path}`);
    return f.data;
  }
  /** Só dos testes: outro programa grava no arquivo. */
  async write(path: string, data: string): Promise<void> {
    this.writes++;
    this.files.set(path, { data, mtime: this.clock++ });
  }
  async process(path: string, fn: (data: string) => string): Promise<string> {
    const data = fn(this.files.get(path)?.data ?? "");
    await this.write(path, data);
    return data;
  }
  async stat(path: string): Promise<FileStat | null> {
    const f = this.files.get(path);
    return f ? { mtime: f.mtime, size: f.data.length } : null;
  }
  async exists(path: string): Promise<boolean> {
    return this.files.has(path);
  }
}
