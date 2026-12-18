// Storage sobre app.vault.adapter (produção). Funciona em desktop e mobile.
import type { DataAdapter } from "obsidian";
import type { FileStat, Storage } from "./store/storage";

export class VaultStorage implements Storage {
  constructor(private readonly adapter: DataAdapter) {}

  read(path: string): Promise<string> {
    return this.adapter.read(path);
  }
  write(path: string, data: string): Promise<void> {
    return this.adapter.write(path, data);
  }
  async stat(path: string): Promise<FileStat | null> {
    const s = await this.adapter.stat(path);
    return s && s.type === "file" ? { mtime: s.mtime, size: s.size } : null;
  }
  exists(path: string): Promise<boolean> {
    return this.adapter.exists(path);
  }
  mkdir(path: string): Promise<void> {
    return this.adapter.mkdir(path);
  }
}
