import { build } from "esbuild";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const root = resolve(process.argv[2]),
  out = resolve(process.argv[3]);
await mkdir(out, { recursive: true });
const bundle = await build({
  stdin: {
    contents:
      'export * from "./src/lib/preventivi/estrattiSettore"; export * from "./src/lib/preventivi/estrattoStudio";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
});
const lib = {};
new Function("module", "require", bundle.outputFiles[0].text)(
  lib,
  createRequire(import.meta.url),
);
const { estrattiSerramenti, estrattoStudio, estrattoFotovoltaico } =
  lib.exports;
const dom = new JSDOM();
globalThis.DOMParser = dom.window.DOMParser;
const risultati = [];
for (const id of await readdir(join(root, "serramenti"))) {
  if (id.startsWith(".")) continue;
  for (const file of ["serramenti-" + id, id + "-molti-prodotti"]) {
    const bytes = await readFile(join(root, "serramenti", id, file + ".pdf"));
    const doc = await getDocument({ data: new Uint8Array(bytes) }).promise;
    try {
      const elenco = await estrattiSerramenti(doc);
      assert.ok(elenco, file);
      for (const formato of ["rapida", "commerciale", "tecnica"]) {
        const pagine = elenco[formato];
        const estratto = await estrattoStudio(bytes, pagine);
        const copia = await getDocument({ data: new Uint8Array(estratto) })
          .promise;
        assert.equal(copia.numPages, pagine.length);
        await copia.cleanup();
        await writeFile(join(out, file + "-" + formato + ".pdf"), estratto);
        risultati.push({ file, formato, pagine, originale: doc.numPages });
      }
    } catch (e) {
      console.error(file, e.message);
    }
    await doc.cleanup();
  }
}
for (const id of await readdir(join(root, "fotovoltaico"))) {
  if (id.startsWith(".")) continue;
  for (const prova of ["base", "molti-componenti"]) {
    const file = id + "-" + prova;
    const html = await readFile(
      join(root, "fotovoltaico", id, file + ".html"),
      "utf8",
    );
    for (const formato of ["rapida", "commerciale", "tecnica"]) {
      try {
        const r = estrattoFotovoltaico(html, formato);
        const sezioni = [...r.matchAll(/data-fv-section="([^"]+)"/g)].map(
          (m) => m[1],
        );
        assert.ok(!sezioni.includes("firma") && !sezioni.includes("recesso"));
        assert.equal(
          sezioni.filter((s) => s === "componenti").length,
          html.match(/data-fv-section="componenti"/g)?.length ?? 0,
        );
        await writeFile(join(out, file + "-" + formato + ".html"), r);
        risultati.push({ file, formato, sezioni });
      } catch (e) {
        console.error(file, formato, e.message);
      }
    }
  }
}
await writeFile(join(out, "verifica.json"), JSON.stringify(risultati, null, 2));
console.log("Estratti", risultati.length);
