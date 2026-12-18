// Monta o vault de desenvolvimento (Vault/) a partir de samples/items.jsonl.
// Desvio da spec (ver CLAUDE.md): não apaga nada. Sobrescreve os arquivos que gera
// (_data/items.jsonl, as notas da amostra, Hub.md) e preserva .obsidian/.
import esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const VAULT = "Vault";
const PLUGIN_DIR = join(VAULT, ".obsidian/plugins/work-items");

// templates.ts é TS puro: empacotar em memória e importar.
const bundled = await esbuild.build({
  entryPoints: ["src/notes/templates.ts"],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
});
const { noteTemplate } = await import(
  "data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64")
);

mkdirSync(join(VAULT, ".obsidian"), { recursive: true });

// 1. dados
const jsonl = readFileSync("samples/items.jsonl", "utf8");
mkdirSync(join(VAULT, "_data"), { recursive: true });
writeFileSync(join(VAULT, "_data/items.jsonl"), jsonl);

// 2. notas da amostra
let notes = 0;
for (const line of jsonl.split("\n")) {
  if (!line.trim()) continue;
  const item = JSON.parse(line);
  if (!item.note || item.deleted) continue;
  const path = join(VAULT, item.note);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, noteTemplate(item.type, item.id));
  notes++;
}

// 3. Hub
writeFileSync(
  join(VAULT, "Hub.md"),
  [
    "# Hub",
    "",
    "```items",
    "view: table",
    "scope: all",
    "status: [todo, doing, blocked]",
    "sort: start",
    "columns: [title, type, status, start, end, path]",
    "```",
    "",
  ].join("\n"),
);

// 4. plugin: build se faltar main.js
if (!existsSync(join(PLUGIN_DIR, "main.js"))) {
  execFileSync(process.execPath, ["esbuild.config.mjs", "production"], { stdio: "inherit" });
}
mkdirSync(PLUGIN_DIR, { recursive: true });
if (!existsSync(join(PLUGIN_DIR, ".hotreload"))) writeFileSync(join(PLUGIN_DIR, ".hotreload"), "");

// 5. ativar, mesclando com os plugins já ativos
const cpPath = join(VAULT, ".obsidian/community-plugins.json");
const enabled = existsSync(cpPath) ? JSON.parse(readFileSync(cpPath, "utf8")) : [];
if (!enabled.includes("work-items")) enabled.push("work-items");
writeFileSync(cpPath, JSON.stringify(enabled, null, 2) + "\n");

console.log(`seed: ${jsonl.trim().split("\n").length} linhas, ${notes} notas, Hub.md, plugin ativo em ${cpPath}`);
