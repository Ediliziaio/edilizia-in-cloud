// Bundle Deno della medesima libreria di modelli usata dal wizard React.
import { build } from "./pacchetti-generati.mjs";
await build({
  stdin: { contents: 'export { createFullFvTemplate } from "./src/lib/moduli-vendita/fullFvModules.ts";', resolveDir: process.cwd(), loader:"ts" },
  outfile: "supabase/functions/platform-mcp/modelloFv.mjs", platform:"neutral", bundle:true, format:"esm",
  banner:{js:"// Generato con node scripts/build-mcp-fv.mjs. Modificare le sorgenti del wizard."},
});
