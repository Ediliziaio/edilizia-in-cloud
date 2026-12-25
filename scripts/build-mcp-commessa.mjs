import { build } from "./pacchetti-generati.mjs";
import { resolve } from "node:path";
await build({
  stdin: {
    contents: `
    export {importoSaldoFinale} from "./src/lib/orders/saldoFinale";
    export {prefillDaPreventivo} from "./src/lib/preventivi/prefillPreventivo";
    export {calcolaIvaContratto} from "./src/lib/orders/ivaMista";
    export {rateDaModello,controllaPiano,normalizzaTipi} from "./src/lib/orders/modelliPagamento";
    export {installmentsToLegacyColumns} from "./src/lib/orders/colonneRate";
  `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  alias: { "@": resolve("src") },
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  banner: {
    js:
      "// Generato da node scripts/build-mcp-commessa.mjs. Modificare le funzioni del gestionale.",
  },
  outfile: "supabase/functions/_shared/calcoloCommessa.mjs",
});
