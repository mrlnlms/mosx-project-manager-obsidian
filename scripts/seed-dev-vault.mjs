// Põe os dados de demonstração (scripts/demo.mjs) no vault de desenvolvimento, com datas em torno de hoje.
// Não apaga nada. Sobrescreve o que gera: o items.jsonl na pasta do plugin, as notas da demonstração,
// "Painel da semana.md" e "Ideias soltas.md".
import esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { demoItems } from "./demo.mjs";

const VAULT = "Vault";
const PLUGIN_DIR = join(VAULT, ".obsidian/plugins/work-items");
const FOLDERS = { projectFolder: "Projetos", meetingFolder: "Reuniões", taskFolder: "Tarefas" };

// O que é TS puro no plugin: empacotar em memória e importar.
const bundled = await esbuild.build({
  stdin: {
    contents: `export { noteTemplate } from "./src/notes/templates";
export { projectBase } from "./src/bases/templates";
export { baseNotePath } from "./src/notes/paths";
export { writeProjectFields } from "./src/model/project";
export { parseItem, serializeItem } from "./src/model/validate";`,
    resolveDir: ".",
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
});
const { noteTemplate, projectBase, baseNotePath, writeProjectFields, parseItem, serializeItem } = await import(
  "data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64")
);

function write(path, text) {
  const full = join(VAULT, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// 1. itens e notas; projeto com nota guarda os dados nela, e não no JSONL
const { items, broken, notes } = demoItems(new Date());
const lines = [];
for (const raw of [...items, ...broken]) {
  const item = parseItem(raw);
  if (typeof item === "string") throw new Error(`${raw.id}: ${item}`);
  const extra = notes.get(item.id);
  if (extra) {
    item.note = baseNotePath(item, FOLDERS);
    let note = noteTemplate(item.type, item.id);
    if (item.type === "project") {
      const fm = {};
      writeProjectFields(fm, item, null);
      note = note.replace(/^---\n[^]*?\n---\n/, () => `---\n${stringify(fm)}---\n`);
    }
    if (extra.text) note = `${note.trimEnd()}\n\n${extra.text}\n`;
    if (extra.base) note = `${note.trimEnd()}\n\n## Os mesmos itens, no Bases\n\n${projectBase()}`;
    write(item.note, note);
  }
  if (!extra || item.type !== "project") lines.push(serializeItem(item));
}

// 2. notas para experimentar os blocos e "Gerenciar esta nota como projeto"
write(
  "Painel da semana.md",
  `Uma nota comum com blocos \`items\`: cada um mostra um recorte dos mesmos dados.

\`\`\`items
scope: all
width: full
views:
  - name: Resumo
    view: dashboard
  - name: Agenda
    view: calendar
    types: [task, meeting]
  - name: Bloqueados
    view: table
    status: [blocked]
    columns: [title, end, path]
  - name: Fora de projeto
    view: table
    unassigned: true
  - name: Projetos
    view: gantt
    zoom: month
    types: [project, activity]
  - name: Árvore
    view: tree
    depth: 3
\`\`\`
`,
);
write("Ideias soltas.md", "Nota comum, ainda sem gestão. Serve para testar o comando **Gerenciar esta nota como projeto**.\n\n- Oficina de escrita\n- Clube de leitura\n");

// 3. plugin: build se faltar main.js
if (!existsSync(join(PLUGIN_DIR, "main.js"))) execFileSync(process.execPath, ["esbuild.config.mjs", "production"], { stdio: "inherit" });
if (!existsSync(join(PLUGIN_DIR, ".hotreload"))) writeFileSync(join(PLUGIN_DIR, ".hotreload"), "");
writeFileSync(join(PLUGIN_DIR, "items.jsonl"), lines.join("\n") + "\n");

// 4. ativar, mesclando com os plugins já ativos
const cpPath = join(VAULT, ".obsidian/community-plugins.json");
const enabled = existsSync(cpPath) ? JSON.parse(readFileSync(cpPath, "utf8")) : [];
if (!enabled.includes("work-items")) enabled.push("work-items");
writeFileSync(cpPath, JSON.stringify(enabled, null, 2) + "\n");

console.log(`seed: ${items.length} itens e ${broken.length} com problema, ${notes.size} com nota.`);
