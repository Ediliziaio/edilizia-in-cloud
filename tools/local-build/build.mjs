// Build locale con bundler Rust isolato. Vite di sviluppo e CI restano invariati.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
let mode = "production";
let outDir = "work/local-build-dist";
let emptyOutDir;
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--help") {
    console.log("npm run build:local -- [--mode production] [--outDir work/local-build-dist] [--emptyOutDir|--no-emptyOutDir]");
    process.exit(0);
  }
  if (arg === "--mode" || arg === "--outDir") {
    const value = args[++index];
    if (!value || value.startsWith("--")) throw new Error(`Valore mancante per ${arg}`);
    if (arg === "--mode") mode = value;
    else outDir = value;
  } else if (arg === "--emptyOutDir") emptyOutDir = true;
  else if (arg === "--no-emptyOutDir") emptyOutDir = false;
  else throw new Error(`Opzione non supportata: ${arg}. Usa --help.`);
}
let vite;
try {
  vite = await import("rolldown-vite");
} catch (error) {
  if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
  throw new Error("Tool locale assente. Esegui npm run build:local:setup prima della build.", { cause: error });
}
process.chdir(root);
const loaded = await vite.loadConfigFromFile({ command: "build", mode }, resolve(root, "vite.config.ts"));
if (!loaded) throw new Error("Configurazione di produzione non trovata");
const config = loaded.config;
const env = vite.loadEnv(mode, config.envDir ?? root, "VITE_");
const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"].filter(key => !(process.env[key] || env[key])?.trim());
if (missing.length) throw new Error(`Build locale senza configurazione pubblica: ${missing.join(", ")}. Configura .env o le variabili prima di generare un bundle utilizzabile.`);
config.configFile = false;
// Nei worktree con node_modules collegato il bundler può caricare React
// sia dal percorso logico che da quello fisico. Il renderer deve usare
// lo stesso dispatcher dei componenti, anche negli import dinamici.
const singleton = ["react", "react-dom", "scheduler"];
config.resolve.alias.unshift(...singleton.map(find => ({
  find, replacement: realpathSync(resolve(root, "node_modules", find)),
})));
config.experimental = { ...config.experimental, enableNativePlugin: false };
// Preserva i minificatori originali, incluse pure console calls e debugger.
config.build.minify = "esbuild";
config.build.cssMinify = "esbuild";
config.build.outDir = outDir;
if (emptyOutDir !== undefined) config.build.emptyOutDir = emptyOutDir;
// Opzione esclusiva Rollup: il bundler Rust gestisce autonomamente l'I/O.
delete config.build.rollupOptions.maxParallelFileOps;
console.log(JSON.stringify({ localOnly: true, bundler: "rolldown-vite", version: "7.3.1", nativePlugin: false, node: process.version, mode, outDir }));
await vite.build(config);
