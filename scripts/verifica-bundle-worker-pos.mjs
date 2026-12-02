// Fa il build di produzione del Worker che disegna il PDF del POS, senza scrivere su disco, e dice cosa ne esce.
// Lo lancia il test posPdfWorkerBundle.test.ts in un processo a parte: lo strumento di build non gira dentro l'ambiente
// jsdom dei test («TextEncoder … instanceof Uint8Array» è falso fra i due mondi). Esce con errore se il build si ferma.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { build } from "vite";
import { build as buildFixture } from "esbuild";
import { vitePrebuiltBrowserAssets } from "../config/vitePrebuiltBrowserAssets.ts";

const radice = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const analyzed = new Set();
const esito = await build({
  configFile: false, root: radice, logLevel: "silent",
  plugins: [...vitePrebuiltBrowserAssets(radice), { name: "count-worker-test-modules", moduleParsed(info) { analyzed.add(info.id); } }],
  resolve: { alias: { "@": path.resolve(radice, "src") } },
  build: { write: false, minify: false, lib: { entry: "src/lib/sicurezza/disegnaPdfPos.ts", formats: ["es"], fileName: "disegna" }, rollupOptions: { output: { assetFileNames: "assets-cb3/[name]-[hash][extname]" } } },
});
const uscite = (Array.isArray(esito) ? esito : [esito]).flatMap((o) => ("output" in o ? o.output : []));
const worker = uscite.find((o) => /posPdf\.worker/.test(o.fileName));
const codice = !worker ? "" : worker.type === "chunk" ? worker.code : String(worker.source);
const directory = mkdtempSync(path.join(tmpdir(), "eic-worker-pos-test-"));
try {
  writeFileSync(path.join(directory, "package.json"), '{"type":"module"}');
  for (const output of uscite) {
    const destination = path.join(directory, output.fileName);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, output.type === "chunk" ? output.code : output.source);
  }
  const fixture = await buildFixture({
    stdin: {
      contents: `import {esempioPdfPos} from './src/test/fixtures/posEsempioPdf.ts'; import {costruisciHtmlPos} from './supabase/functions/_shared/posHtml.ts'; import {LAYOUT_POS_VERSIONE} from './supabase/functions/_shared/posRenderer.ts'; export default {html:costruisciHtmlPos(esempioPdfPos()),codice:'TEST-POS-2026',revisione:0,emessoIl:'2026-10-26T12:00:00+00:00',anteprima:false,layoutServer:LAYOUT_POS_VERSIONE};`,
      resolveDir: radice,
    },
    absWorkingDir: radice, platform: "node", format: "esm", bundle: true, write: false, logLevel: "silent",
  });
  const parametri = (await import(`data:text/javascript;base64,${Buffer.from(fixture.outputFiles[0].text).toString("base64")}`)).default;
  async function disegnaNelWorker(request) {
    return new Promise((resolve, reject) => {
      const thread = new Worker(`
        const {parentPort} = require('node:worker_threads');
        globalThis.self = globalThis;
        globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer);
        ${codice}
        parentPort.on('message', data => self.onmessage({data}));
      `, { eval: true });
      const timer = setTimeout(() => { thread.terminate(); reject(new Error("Worker POS scaduto")); }, 60_000);
      const done = (result, error) => {
        clearTimeout(timer); thread.terminate();
        if (error) reject(error); else resolve(result);
      };
      thread.on("error", error => done(undefined, error));
      thread.on("message", data => {
        if (data.tipo === "pronto") thread.postMessage(request);
        else done(data);
      });
    });
  }
  const rendered = await disegnaNelWorker(parametri);
  if (rendered.tipo !== "fatto") throw new Error(rendered.messaggio ?? "PDF del worker mancante");
  const bytes = rendered.bytes;
  const wrongVersion = await disegnaNelWorker({ ...parametri, layoutServer: "layout-obsoleto" });
  if (wrongVersion.tipo !== "errore" || !wrongVersion.messaggio.includes("aggiorna")) throw new Error("Il worker non rifiuta il layout obsoleto");
  const entry = uscite.find(output => output.type === "chunk" && output.isEntry);
  if ([...analyzed].some(id => /pdfmake\/build\/(?:pdfmake\.min|vfs_fonts)\.js|\/posPdf\.worker\.ts/.test(id))) throw new Error("Il grafo principale ha ancora analizzato le librerie PDF o il worker");
  const fontAsset = uscite.find(output => output.fileName.includes("pdfmake-fonts"));
  const font = (await import(pathToFileURL(path.join(directory, fontAsset.fileName)).href)).default;
  const fontSha = createHash("sha256").update(Buffer.from(font["Roboto-Regular.ttf"], "base64")).digest("hex");
  if (fontSha !== "ab9c18a75da1636435afd2398ffce325496644a8f258f918c92c4baf34a68625") throw new Error("Font del PDF cambiato");
  const fallback = await import(pathToFileURL(path.join(directory, entry.fileName)).href);
  const fallbackBytes = await fallback.disegnaPdfPosNelBrowser(parametri);
  const sha = value => createHash("sha256").update(value).digest("hex");
  const pdfValido = Buffer.from(bytes).subarray(0, 5).toString() === "%PDF-" && Buffer.from(bytes).subarray(-1024).toString().includes("%%EOF");
  if (!pdfValido || sha(bytes) !== sha(fallbackBytes)) throw new Error("Worker e fallback non producono lo stesso PDF completo");
  // La build applicativa (non library) deve rispettare anche un'origine sotto-path.
  const appEntry = path.join(directory, "app-entry.js");
  writeFileSync(appEntry, `import {disegnaPdfPosNelBrowser} from ${JSON.stringify(path.join(radice, "src/lib/sicurezza/disegnaPdfPos.ts"))}; globalThis.__eicPosDraw = disegnaPdfPosNelBrowser;`);
  const app = await build({
    configFile: false, root: radice, base: "/collaudo/sub/", logLevel: "silent", plugins: vitePrebuiltBrowserAssets(radice),
    build: { write: false, minify: false, rollupOptions: { input: appEntry, output: { entryFileNames: "app.mjs", assetFileNames: "assets-cb3/[name]-[hash][extname]" } } },
  });
  const appOutput = (Array.isArray(app) ? app : [app]).flatMap(result => "output" in result ? result.output : []);
  for (const output of appOutput) {
    const destination = path.join(directory, output.fileName);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, output.type === "chunk" ? output.code : output.source);
  }
  const fakeOrigin = "https://example.test/collaudo/sub/";
  const appMain = appOutput.find(output => output.type === "chunk" && output.isEntry);
  // Node carica da file:, qui il solo import.meta.url dell'entry simula l'URL HTTP del browser.
  writeFileSync(path.join(directory, "app.mjs"), appMain.code.replaceAll("import.meta.url", JSON.stringify(`${fakeOrigin}app.mjs`)));
  let urlWorker;
  globalThis.Worker = class {
    constructor(url, options) {
      urlWorker = String(url);
      if (options.type !== "module") throw new Error("Tipo worker cambiato");
    }
    postMessage() { queueMicrotask(() => this.onmessage({ data: { tipo: "fatto", bytes: new Uint8Array([37, 80, 68, 70, 45]) } })); }
    terminate() {}
  };
  try {
    await import(pathToFileURL(path.join(directory, "app.mjs")).href);
    await globalThis.__eicPosDraw(parametri);
  } finally {
    delete globalThis.Worker;
    delete globalThis.__eicPosDraw;
  }
  if (!/^https:\/\/example\.test\/collaudo\/sub\/assets-cb3\/posPdf\.worker-[\w-]+\.js$/.test(urlWorker)) throw new Error(`URL worker errato: ${urlWorker}`);
  const references = appOutput.filter(output => output.type === "chunk").flatMap(output =>
    [...output.code.matchAll(/new URL\(\s*(["'])(.*?)\1\s*,\s*import\.meta\.url\s*\)/g)]
      .map(match => new URL(match[2], `${fakeOrigin}${output.fileName}`).href));
  if (!appOutput.filter(output => /pdfmake-(?:browser|fonts)/.test(output.fileName)).every(asset => references.includes(`${fakeOrigin}${asset.fileName}`))) throw new Error("Gli import di ripiego non rispettano base URL");
  console.log(JSON.stringify({ trovato: !!worker, file: worker?.fileName, byte: codice.length, createPdf: codice.includes("createPdf"), roboto: codice.includes("Roboto-Regular"), pdfValido, pdfBytes: bytes.length, workerFallbackIdentici: true, layoutObsoletoRifiutato: true, pdfSha256: sha(bytes), analyzedModules: analyzed.size, fontSha, librariesExcludedFromMainAst: true, subpathBaseUrl: true }));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
