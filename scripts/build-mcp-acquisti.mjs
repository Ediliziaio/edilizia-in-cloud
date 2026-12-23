import { build } from "./pacchetti-generati.mjs";

// Stesse funzioni di createMaterialPurchaseOrder e useAcquistiDaOrdinare.
await build({
  stdin: { contents: `
    export { CAMPI_MATERIALE_ODA, planMaterial, procurementLines, prezzoAcquistoDaDefinire, ivaAcquistoMateriale, unitaMateriale } from "./src/lib/orders/materialProcurement";
    export { verificaDelMateriale } from "./src/lib/distinta/verificaAcquisto";
  `, resolveDir: process.cwd(), loader: "ts" },
  alias: { "@": process.cwd() + "/src" },
  bundle: true, platform: "neutral", format: "esm", target: "es2022",
  banner: { js: "// Generato da node scripts/build-mcp-acquisti.mjs" },
  outfile: "supabase/functions/platform-mcp/regoleAcquisti.mjs",
});
