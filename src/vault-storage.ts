// Storage sobre app.vault.adapter (produção). Funciona em desktop e mobile.
import type { DataAdapter } from "obsidian";
import type { FileStat, Storage } from "./store/storage";

export class VaultStorage implements Storage {
  constructor(private readonly adapter: DataAdapter) {}

  read(path: string): Promise<string> {
    return this.adapter.read(path);
  }
  async process(path: string, fn: (data: string) => string): Promise<string> {
    if (await this.adapter.exists(path)) return this.adapter.process(path, fn);
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (dir && !(await this.adapter.exists(dir))) await this.adapter.mkdir(dir);
    const data = fn("");
    await this.adapter.write(path, data);
    return data;
  }
  async stat(path: string): Promise<FileStat | null> {
    const s = await this.adapter.stat(path);
    return s && s.type === "file" ? { mtime: s.mtime, size: s.size } : null;
  }
  exists(path: string): Promise<boolean> {
    return this.adapter.exists(path);
  }
}
