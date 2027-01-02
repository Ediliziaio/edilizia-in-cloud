// Bundla la stampa del COMPUTO METRICO dell'app (jsPDF, esportaComputo) in un modulo
// Deno-caricabile per l'edge computo-whatsapp (07/12/2026). Stesso schema di bgn-render.
// Rigenerare dopo aver toccato il documento del computo:  node scripts/computo-render/build.mjs

import { build } from "../pacchetti-generati.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const EIC = path.resolve(here, "..", ".."); // radice repo
const SH = path.join(here, "shims");

// Node builtins → prefisso node: ed esterni (li fornisce Deno via node compat).
const nodePrefix = {
  name: "node-prefix",
  setup(build) {
    const builtins = new Set(["fs", "path", "buffer", "stream", "util", "crypto", "zlib", "events", "os", "http", "https", "url", "assert", "process", "tty", "net", "string_decoder", "punycode", "querystring", "child_process", "module", "perf_hooks", "worker_threads", "async_hooks"]);
    build.onResolve({ filter: /^[a-z_/]+$/ }, (args) => {
      const base = args.path.replace(/^node:/, "");
      if (builtins.has(base)) return { path: "node:" + base, external: true };
      return undefined;
    });
  },
};

await build({
  entryPoints: [path.join(here, "entry.ts")],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "node",
  // Il renderer PDF non esporta XLSX. Evita di risolvere anche il client S3 opzionale di unzipper.
  external: ["exceljs"],
  target: "es2022",
  absWorkingDir: EIC,
  tsconfig: path.join(EIC, "tsconfig.app.json"),
  jsx: "automatic",
  outfile: path.join(EIC, "supabase/functions/computo-whatsapp/_render.mjs"),
  alias: {
    "@/integrations/supabase/client": path.join(SH, "supabaseClient.ts"),
    // La versione per Node di jsPDF è CommonJS: con import() dinamico «jsPDF» arriva sotto
    // default e «new mod.jsPDF» fallisce. La versione ES va bene anche in Deno.
    "jspdf": path.join(EIC, "node_modules/jspdf/dist/jspdf.es.min.js"),
  },
  banner: {
    // Nomi lunghi e unici: la minificazione genera nomi corti (_B, a, …) e
    // collideva con quelli del banner.
    js: [
      'import {Buffer as __cmpBuffer} from "node:buffer"; if(!globalThis.Buffer) globalThis.Buffer=__cmpBuffer;',
      'import __cmpProcess from "node:process"; if(!globalThis.process) globalThis.process=__cmpProcess;',
      // js-md5 (dipendenza di @react-pdf) legge `global` appena vede un
      // `process` con `versions.node`: lo shim qui sopra lo fa scattare, e in
      // Deno `global` non esiste. Senza questa riga la generazione del PDF muore
      // con «ReferenceError: global is not defined» (visto il 27/10/2026 su
      // generate-quote-pdf).
      'if(!globalThis.global) globalThis.global=globalThis;',
      'import {createRequire as __cmpCreateRequire} from "node:module"; if(!globalThis.require) globalThis.require=__cmpCreateRequire(import.meta.url);',
    ].join("\n"),
  },
  logLevel: "info",
  plugins: [nodePrefix],
});
console.log("computo render bundle: fatto");
