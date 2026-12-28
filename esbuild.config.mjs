import esbuild from "esbuild";
import builtins from "builtin-modules";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync, watch } from "node:fs";

const prod = process.argv[2] === "production";
const outDir = "Vault/.obsidian/plugins/work-items";
const styles = ["src/styles.css", "src/bases/bases.css"];

function copyAssets() {
  mkdirSync(outDir, { recursive: true });
  copyFileSync("manifest.json", `${outDir}/manifest.json`);
  writeFileSync(`${outDir}/styles.css`, styles.map((f) => readFileSync(f, "utf8")).join("\n"));
  // hot-reload (pjeby) só observa pastas de plugin com .git ou .hotreload
  if (!existsSync(`${outDir}/.hotreload`)) writeFileSync(`${outDir}/.hotreload`, "");
}

const copyPlugin = {
  name: "copy-assets",
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length === 0) copyAssets();
    });
  },
};

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtins,
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  minify: prod,
  outfile: `${outDir}/main.js`,
  plugins: [copyPlugin],
});

if (prod) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
  // o CSS não passa pelo bundle: observar à parte
  for (const f of styles)
    watch(f, () => {
      try {
        copyAssets();
      } catch (e) {
        console.error(e);
      }
    });
}
