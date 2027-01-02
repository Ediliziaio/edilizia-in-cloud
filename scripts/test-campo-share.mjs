// Prova isolata del vero POST multipart di navigazione, senza account, API o storage.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "esbuild";
const dist = process.argv.includes("--dist");
const bundle = await build({
  entryPoints: ["src/lib/campo/condivisione.ts"],
  bundle: true,
  format: "iife",
  globalName: "campo",
  write: false,
  define: {
    "import.meta.env.VITE_SCANNER_DDT_AUTO": "undefined",
    "import.meta.env.BASE_URL": '"/"',
  },
});
const manifest = JSON.parse(
  readFileSync(dist ? "dist/manifest.json" : "public/manifest.json", "utf8"),
).share_target;
const script = readFileSync(dist ? "dist/sw.js" : "public/sw-campo-share.js");
const richieste = [];
const server = createServer((req, res) => {
  if (req.method === "POST") richieste.push(req.url);
  if (
    dist &&
    /^\/(sw-(push-handler|campo-share)|workbox-[a-f0-9]+)\.js$/.test(req.url)
  ) {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    return res.end(readFileSync("dist" + req.url));
  }
  if (req.url === "/sw.js") {
    res.writeHead(200, { "Content-Type": "application/javascript" });
    return res.end(script);
  }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(`<!doctype html><form action="${manifest.action}" method="${manifest.method}" enctype="${manifest.enctype}">
    <input type=file name="${manifest.params.files[0].name}" multiple><button>Invia</button></form>`);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch();
  const pagina = await browser.newPage();
  const base = "http://127.0.0.1:" + server.address().port;
  await pagina.goto(base);
  await pagina.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  await pagina.reload();
  const invia = async (files) => {
    await pagina.locator("input").setInputFiles(files);
    await pagina.locator("button").click();
    await pagina.waitForURL(base + "/campo/condividi#*", { timeout: 5000 });
    return new URL(pagina.url()).hash;
  };
  const leggi = async () => {
    await pagina.addScriptTag({ content: bundle.outputFiles[0].text });
    return pagina.evaluate(async () => {
      const files = await campo.riceviCondivisione(location.hash.slice(1));
      return Promise.all(files.map(async (f) => [f.name, await f.text()]));
    });
  };
  const file = {
    name: "WhatsApp.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("foto"),
  };
  assert.match(
    await invia([
      file,
      {
        name: "ddt.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("pdf"),
      },
    ]),
    /^#[a-f0-9-]{36}$/,
  );
  assert.deepEqual(await leggi(), [
    ["WhatsApp.jpg", "foto"],
    ["ddt.pdf", "pdf"],
  ]);
  assert.deepEqual(await leggi(), []);
  assert.equal(await invia([{ ...file, mimeType: "text/plain" }]), "#errore");
  assert.equal(await invia(Array(13).fill(file)), "#errore");
  assert.equal(
    await invia([{ ...file, buffer: Buffer.alloc(18 * 1024 * 1024 + 1) }]),
    "#errore",
  );
  assert.deepEqual(richieste, []);
  console.log(
    "OK Chromium: allegati integri, monouso, limiti, nessun POST al server.",
  );
} finally {
  await browser?.close();
  server.close();
}
