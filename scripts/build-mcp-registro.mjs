import { build } from "./pacchetti-generati.mjs";
await build({
  stdin: { contents: `
    export { normalizzaRegistroVendite } from "./src/lib/fatturazione/normalizzaRegistroVendite";
    export { fatturatoPeriodo } from "./src/lib/fatturazione/statisticheVendite";
  `, resolveDir: process.cwd(), loader: "ts" },
  outfile: "supabase/functions/platform-mcp/registroVendite.mjs",
  bundle: true, platform: "neutral", format: "esm", target: "es2022",
  banner: { js: "// Generato da node scripts/build-mcp-registro.mjs" },
});
