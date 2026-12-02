// Compila le librerie già distribuite e il worker POS in un processo separato:
// Rollup non deve conservarne un secondo AST insieme al grafo dell'app.
import { build } from "esbuild";
import { mkdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const out = resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("Cartella di uscita mancante");
mkdirSync(out, { recursive: true });
const common = {
  bundle: true, minify: true, platform: "browser", target: "es2020",
  absWorkingDir: root, tsconfig: resolve(root, "tsconfig.app.json"),
  sourcemap: false, metafile: true, logLevel: "silent",
};
const assets = [];
const require = createRequire(resolve(root, "package.json"));
const excelBrowser = require("exceljs/dist/exceljs.min.js");
const excelKeys = Object.keys(excelBrowser).filter(key => /^[A-Za-z_$][\w$]*$/.test(key) && key !== "default" && key !== "__esModule");
const excelFacade = `import implementation from "exceljs/dist/exceljs.min.js"; export default implementation;\n${excelKeys.map(key => `export const ${key} = implementation.${key};`).join("\n")}`;
for (const spec of [
  { name: "posPdf.worker.js", entry: "src/lib/sicurezza/posPdf.worker.ts", format: "iife" },
  { name: "pdfmake-browser.js", module: "pdfmake/build/pdfmake.min.js", format: "esm" },
  { name: "pdfmake-fonts.js", module: "pdfmake/build/vfs_fonts.js", format: "esm" },
  { name: "exceljs-browser.js", contents: excelFacade, format: "esm" },
  { name: "pdfjs-legacy.js", contents: 'export * from "pdfjs-dist/legacy/build/pdf.mjs";', format: "esm" },
]) {
  const outfile = resolve(out, spec.name);
  const result = await build({
    ...common, format: spec.format, outfile,
    ...(spec.entry ? { entryPoints: [resolve(root, spec.entry)] } : {
      stdin: { contents: spec.contents ?? `export { default } from ${JSON.stringify(spec.module)};`, resolveDir: root, sourcefile: spec.name },
    }),
  });
  if (Object.values(result.metafile.outputs).some(output => output.imports.some(dependency => dependency.external))) {
    throw new Error(`${spec.name}: il bundle deve contenere tutte le dipendenze`);
  }
  assets.push({ name: spec.name, bytes: statSync(outfile).size, inputs: Object.keys(result.metafile.inputs).length });
}
console.log(JSON.stringify({ assets, heapUsed: process.memoryUsage().heapUsed, rss: process.memoryUsage().rss }));
