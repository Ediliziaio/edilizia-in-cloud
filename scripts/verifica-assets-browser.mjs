import { build } from "vite";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { vitePrebuiltBrowserAssets } from "../config/vitePrebuiltBrowserAssets.ts";

const root = process.cwd();
const require = createRequire(resolve(root, "package.json"));
const baseline = process.argv.includes("--baseline");
const sourceMap = process.argv.includes("--sourcemap");
const artifacts = resolve(root, "work/preventivi-simulazioni-20261202/build-assets");
mkdirSync(artifacts, { recursive: true });
const temporary = mkdtempSync(join(artifacts, "vendors-test-"));
try {
  const entry = join(temporary, "entry.js");
  writeFileSync(entry, `
    export const excel = () => import("exceljs");
    export const excelAlias = () => import("exceljs/dist/exceljs.min.js");
    export const pdf = () => import("pdfjs-dist");
    export const pdfAlias = () => import("pdfjs-dist/legacy/build/pdf.mjs");
  `);
  const modules = new Set();
  const result = await build({
    root, configFile: false, logLevel: "silent",
    resolve: { alias: [{ find: /^pdfjs-dist$/, replacement: "pdfjs-dist/legacy/build/pdf.mjs" }] },
    plugins: [...(baseline ? [] : vitePrebuiltBrowserAssets(root)), { name: "count-real-vendor-modules", moduleParsed(info) { modules.add(info.id); } }],
    build: { write: false, minify: false, sourcemap: sourceMap, lib: { entry, formats: ["es"], fileName: "entry" }, rollupOptions: { output: { assetFileNames: "assets/[name]-[hash][extname]" } } },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap(result => "output" in result ? result.output : []);
  if (baseline) {
    console.log(JSON.stringify({ baseline: true, analyzedModules: modules.size, heapUsed: process.memoryUsage().heapUsed, rss: process.memoryUsage().rss }));
  } else {
    for (const output of outputs) {
      const file = join(temporary, output.fileName);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, output.type === "chunk" ? output.code : output.source);
    }
    const main = outputs.find(output => output.type === "chunk" && output.isEntry);
    if (sourceMap) assert.ok(main.map?.sources.some(source => source.endsWith("entry.js")));
    const entryApi = await import(pathToFileURL(join(temporary, main.fileName)).href);
    const excel = await entryApi.excel();
    assert.equal(excel, await entryApi.excelAlias());
    assert.equal(excel.Workbook, excel.default.Workbook);
    const rawExcel = require("exceljs/dist/exceljs.min.js");
    assert.deepEqual(Object.keys(excel).sort(), ["default", ...Object.keys(rawExcel)].sort());
    for (const key of Object.keys(rawExcel)) if (key !== "Workbook") assert.deepEqual(excel[key], rawExcel[key]);
    const book = new excel.default.Workbook();
    const sheet = book.addWorksheet("Computo inventato");
    sheet.addRow(["Lavorazione", "Quantità", "Prezzo", "Importo"]);
    sheet.addRow(["Rivestimento", 19.32, null, null]);
    sheet.addRow(["Pavimento", 6, 0, { formula: "B3*C3", result: 0 }]);
    const bytes = await book.xlsx.writeBuffer();
    const originalReader = new rawExcel.Workbook();
    await originalReader.xlsx.load(bytes);
    const originalSheet = originalReader.getWorksheet(1);
    assert.equal(originalSheet.getCell("B2").value, 19.32);
    assert.equal(originalSheet.getCell("C2").value, null);
    assert.equal(originalSheet.getCell("C3").value, 0);
    const assetReader = new excel.Workbook();
    await assetReader.xlsx.load(await originalReader.xlsx.writeBuffer());
    // ExcelJS4.4 scarta il cached result zero già nel setter originale: non
    // attribuiamo al compilatore una garanzia che la libreria non offre.
    const rawReference = new rawExcel.Workbook();
    rawReference.addWorksheet("Originale").getCell("A1").value = { formula: "B3*C3", result: 0 };
    assert.deepEqual(assetReader.getWorksheet(1).getCell("D3").value, rawReference.getWorksheet(1).getCell("A1").value);
    const pdf = await entryApi.pdf();
    assert.equal(pdf, await entryApi.pdfAlias());
    const originalPdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    assert.deepEqual(Object.keys(pdf).sort(), Object.keys(originalPdf).sort());
    assert.equal(pdf.version, originalPdf.version);
    pdf.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs")).href;
    assert.equal((await entryApi.pdfAlias()).GlobalWorkerOptions.workerSrc, pdf.GlobalWorkerOptions.workerSrc);
    const { jsPDF } = await import("jspdf");
    const inputPdf = new jsPDF();
    inputPdf.text("COLLAUDO LOCALE - PAVIMENTO 6 MQ - PREZZO DA DEFINIRE", 15, 20);
    const loading = pdf.getDocument({ data: new Uint8Array(inputPdf.output("arraybuffer")), useSystemFonts: true, verbosity: 0 });
    try {
      const document = await loading.promise;
      assert.equal(document.numPages, 1);
      const page = await document.getPage(1);
      try {
        const content = await page.getTextContent();
        const text = content.items.map(item => "str" in item ? item.str : "").join(" ");
        assert.ok(text.includes("PAVIMENTO 6 MQ"));
        assert.ok(text.includes("PREZZO DA DEFINIRE"));
      } finally { page.cleanup(); }
    } finally { await loading.destroy(); }
    assert.ok(![...modules].some(id => /node_modules\/(?:exceljs|pdfjs-dist)\//.test(id)));
    console.log(JSON.stringify({ baseline: false, sourceMap, analyzedModules: modules.size, excelExports: Object.keys(excel).sort(), excelRoundtrip: true, missingVersusZero: true, formulaMatchesOriginal: true, excelOriginalZeroCachedResult: "omitted by original library setter", pdfVersion: pdf.version, pdfTextExtracted: true, pdfWorkerSingleton: true, sourceVendorsExcludedFromAst: true, heapUsed: process.memoryUsage().heapUsed, rss: process.memoryUsage().rss }));
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
