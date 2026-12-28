import { build } from "./pacchetti-generati.mjs";
import { resolve } from "node:path";
/** Il calcolo sta accanto agli hook della pagina: qui le parti del browser si tolgono, non si usano. */
const soloCalcolo = {
  name: "solo-calcolo",
  setup(b) {
    b.onResolve({ filter: /^(react|@tanstack\/react-query|@\/integrations\/supabase\/client)$/ }, ({ path }) => ({ path, namespace: "vuoto", sideEffects: false }));
    // Le traduzioni di zod sono mezzo mega che qui nessuno legge.
    b.onResolve({ filter: /locales\/index\.js$/ }, ({ path }) => ({ path, namespace: "vuoto", sideEffects: false }));
    b.onLoad({ filter: /.*/, namespace: "vuoto" }, () => ({ contents: "export const useCallback=null,useQuery=null,supabase=null;", loader: "js" }));
    b.onResolve({ filter: /^@\// }, ({ path, resolveDir, kind }) => b.resolve(resolve("src", path.slice(2)), { resolveDir, kind }));
  },
};
await build({
  stdin: { contents: `export { conCostiDalleRighe } from "./src/lib/preventivi/costiDaRighe";`, resolveDir: process.cwd(), loader: "ts" },
  outfile: "supabase/functions/_shared/costiPreventivo.mjs",
  plugins: [soloCalcolo],
  bundle: true, platform: "neutral", mainFields: ["module", "main"], format: "esm", target: "es2022", treeShaking: true, minify: true,
  banner: { js: "// Generato da node scripts/build-costi-preventivo.mjs. Modificare src/lib/preventivi/costiDaRighe.ts." },
});
