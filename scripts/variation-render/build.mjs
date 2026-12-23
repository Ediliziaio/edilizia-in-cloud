import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const file = path.join(root, "supabase/functions/variante-commessa/_render.mjs");
// `--controlla` non scrive: esce con errore se il pacchetto è più vecchio del codice (lo lancia variantePacchettoAggiornato.test.ts).
const controlla = process.argv.includes("--controlla");
// One generator on frontend and server. Pin the Deno dependency; regenerate when source changes.
const esito = await build({ entryPoints: [path.join(root, "scripts/variation-render/entry.ts")], bundle: true, format: "esm", platform: "neutral", target: "es2022",
  absWorkingDir: root, write: !controlla, outfile: file, plugins: [{ name: "deno-jspdf", setup(builder) { builder.onResolve({ filter: /^jspdf$/ }, () => ({ path: "npm:jspdf@4.2.1", external: true })); } }], logLevel: controlla ? "warning" : "info" });
if (controlla && esito.outputFiles[0].text !== readFileSync(file, "utf8")) {
  console.error("Il pacchetto della variante è più vecchio del codice: lancia «node scripts/variation-render/build.mjs» e registra _render.mjs.");
  process.exit(1);
}
