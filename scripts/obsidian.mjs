// Conversa com o Obsidian aberto em Vault/ (usado pelo smoke e pelo stress).
import { spawn } from "node:child_process";

/** O processo `obsidian` às vezes responde e não encerra: é encerrado aqui 150 ms depois da última saída. */
function cli(...args) {
  return new Promise((resolve, reject) => {
    const p = spawn("obsidian", ["vault=Vault", ...args], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    let quiet = null;
    const limit = setTimeout(() => p.kill("SIGKILL"), 5000); // preso, ele ignora o SIGTERM
    p.stdout.setEncoding("utf8").on("data", (d) => {
      out += d;
      clearTimeout(quiet);
      quiet = setTimeout(() => p.kill("SIGKILL"), 150);
    });
    p.on("error", reject);
    p.on("close", () => {
      clearTimeout(limit);
      clearTimeout(quiet);
      resolve(out);
    });
  });
}
const evaluate = (code) => cli("eval", `code=${code}`);
const emulateFocus = (enabled) => cli("dev:cdp", "method=Emulation.setFocusEmulationEnabled", `params=${JSON.stringify({ enabled })}`);

/** Roda `fn` (async, devolve uma lista) dentro do app e espera o resultado. */
export async function runInApp(fn, args, seconds = 45) {
  if (!(await evaluate("!!app.plugins.plugins['work-items']")).includes("true")) {
    console.error("O Obsidian precisa estar aberto com o vault Vault/ e o plugin ativo.");
    process.exit(1);
  }
  await emulateFocus(true);
  try {
    const list = args.map((a) => JSON.stringify(a)).join(",");
    await evaluate(`(window.__wiResult = null, (${fn})(${list}).then((r) => { window.__wiResult = JSON.stringify(r); }), "ok")`);
    for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
      await new Promise((r) => setTimeout(r, 500));
      const out = await evaluate("window.__wiResult");
      const at = out.indexOf("[{");
      if (at >= 0) return JSON.parse(out.slice(at, out.lastIndexOf("]") + 1));
    }
  } finally {
    await emulateFocus(false);
  }
  console.error(`Não terminou em ${seconds} s.`);
  process.exit(1);
}
