// Da eseguire dalla radice dopo la build. Nessun server o profilo utente.
// Il browser usa la vera UI, la funzione edge usa adattatori locali al posto dei servizi remoti.
const { chromium, webkit } = require("playwright"),
  esbuild = require("esbuild"),
  fs = require("fs"),
  assert = require("node:assert/strict"),
  { execFileSync } = require("node:child_process");
const path = require("path");
let ai = 0, refund = 0, mode = "ocr", image, pdf, last;
const indisponibile = process.argv[2] === "--ia-indisponibile";
let letturaVerificata = false;
const tools = {
  requireAuth: async () => ({ userId: "test", supabaseAdmin: {} }),
  requireCompanyAccess: async (_, u, c) => assert.equal(c, "lab"),
  getCorsHeaders: () => ({}),
  jsonResponse: (x, status) => Response.json(x, { status }),
  errorResponse: (error, status) => Response.json({ error }, { status }),
  registraEsitoLavoroAi: async () => {},
  erroreAiPerUtente: () => null,
  rimborsaAddebitoAi: async () => refund++,
  buildStableAiIdempotencyKey: async (_, key) => key.join("/"),
  base64ToBytes: (s) => Buffer.from(s, "base64"),
  testoDentroIlPdf: (bytes) =>
    execFileSync("deno", [
      "eval",
      "--no-lock",
      "--cached-only",
      'import {testoDentroIlPdf} from "./supabase/functions/_shared/documentoTestoPrima.ts"; const pdf = new Uint8Array(await new Response(Deno.stdin.readable).arrayBuffer());console.log(await testoDentroIlPdf(pdf) ?? "")',
    ], { input: bytes, encoding: "utf8" }).trim(),
  aiOcrComplete: async (x) => {
    ai++;
    assert.match(x.messages[0].content, /debitore/);
    assert.match(x.idempotencyKey, /credit$/);
    const img = Buffer.from(x.messages[1].content[1].image_url.url.split(",")[1], "base64");
    assert(img.equals(image));
    if (mode === "bad") return { content: '{"effetti":[{"importo":100},{"importo":null}]}' };
    if (mode === "wrong") {
      return {
        content: JSON.stringify({
          effetti: [1, 2, 3].map((i) => ({ numero: String(i), fornitore: "Impresa Alfa", importo: 100 })),
        }),
      };
    }
    const text = execFileSync("tesseract", ["stdin", "stdout", "--psm", "6"], { input: img, encoding: "utf8" });
    console.log("OCR", text);
    if (indisponibile) {
      assert.deepEqual(text.trim().split(/\n/).map(x => x.trim().replace(/\s+/g," ")),
        ["123", "456", "789"].map(n => n+" Impresa Alfa 100,00"));
      letturaVerificata = true;
      throw new Error("Modello di laboratorio non disponibile");
    }
    const raw = execFileSync(process.argv[2], [], {
      input: x.messages[0].content + "\nDOCUMENTO\n" + text,
      encoding: "utf8",
      timeout: 90000,
    });
    console.log("IA", raw);
    return { content: raw };
  },
};
const input = fs.readFileSync("supabase/functions/distinta-leggi-documento/index.ts", "utf8");
const edge = esbuild.buildSync({
  stdin: {
    contents: input.replace(
      /import\s*\{([^}]+)\}\s*from "\.\.\/_shared\/(\w+)\.ts";/g,
      (line, names, file) =>
        ["distintaTestoEffetti", "distintaVisione", "documentoNonFidato"].includes(file)
          ? line
          : "const {" + names.replace(" as ", ":") + "}=tools;",
    ),
    resolveDir: path.resolve("supabase/functions/distinta-leggi-documento"),
    loader: "ts",
  },
  bundle: true,
  write: false,
  platform: "node",
}).outputFiles[0].text;
let handler;
new Function("Deno", "tools", edge)({ serve: (f) => handler = f }, tools);
async function invoke(name, { body }) {
  assert.equal(name, "distinta-leggi-documento");
  assert.equal(body.verso, "credit");
  const res = await handler(new Request("http://localhost/", { method: "POST", body: JSON.stringify(body) }));
  last = await res.json();
  console.log(res.status, JSON.stringify(last).slice(0, 320));
  return { data: last };
}
async function run() {
  const ui = (await esbuild.build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
import React from "react";import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {RipartizioneMovimento} from "@/components/tesoreria/RipartizioneMovimento";
const m={id:"mov",transaction_type:"credit",description:"Bonifico 123, 456, 789",debtor_name:"Impresa Alfa",amount:300,links:{remaining:300,revision:1},currency:"EUR",status:"booked"};
const candidati=["123","456","789"].map(id=>({id,key:id,tipo:"invoice",titolo:id,sottotitolo:"Impresa Alfa · 2026-03-01",residuo:100}));
createRoot(document.getElementById("root")).render(<QueryClientProvider client={new QueryClient()}><RipartizioneMovimento contesto={{company:"lab",m}} resto={300} candidati={candidati} inCorso={false} etichettaDocumenti="fatture" onConferma={()=>window.confirmed=true}/></QueryClientProvider>);
`,
    },
    outdir: "out",
    tsconfig: "tsconfig.app.json",
    jsx: "automatic",
    bundle: true,
    write: false,
    define: { "import.meta.hot": "false", "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "offline",
      setup(b) {
        b.onResolve(
          { filter: /^@\/integrations\/supabase\/client$/ },
          () => ({ path: "local", namespace: "offline" }),
        );
        b.onLoad(
          { filter: /.*/, namespace: "offline" },
          () => ({ contents: "export const supabase={functions:{invoke:window.invoke}};" }),
        );
        b.onResolve({ filter: /AnteprimaPdfDocumento$/ }, () => ({ path: "pdf", namespace: "empty" }));
        b.onLoad(
          { filter: /.*/, namespace: "empty" },
          () => ({ contents: "export const AnteprimaPdfDocumento=()=>null" }),
        );
      },
    }],
  })).outputFiles[0].text;
  const css = fs.readFileSync(
    "dist/assets-cb3/" + fs.readdirSync("dist/assets-cb3").find((x) => /^index-.*css$/.test(x)),
    "utf8",
  );
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage({
        viewport: { width: engine === chromium ? 1250 : 390, height: 900 },
        serviceWorkers: "block",
      });
      const errors = [];
      page.on("pageerror", (e) => {
        errors.push(e.message);
        console.log(e.message);
      });
      await page.route("**/*", (route) => route.abort());
      page.setDefaultTimeout(15000);
      if (engine === chromium) {
        await page.setContent(
          '<pre style="font:36px monospace;line-height:2;width:970px;background:white;color:black;padding:24px">123    Impresa Alfa    100,00\n456    Impresa Alfa    100,00\n789    Impresa Alfa    100,00</pre>',
        );
        image = await page.locator("pre").screenshot();
        await page.locator("pre").evaluate((el) => {
          el.style.fontSize = "16px";
          el.insertAdjacentHTML(
            "beforebegin",
            "<p>" +
              ("Distinta bancaria di laboratorio con dati sintetici per verifica del formato e della lettura delle fatture. "
                .repeat(10)) +
              "</p>",
          );
        });
        pdf = await page.pdf({ width: "1200px", height: "800px" });
      }
      await page.exposeFunction("invoke", invoke);
      await page.setContent('<meta name="viewport" content="width=device-width"><div id="root"></div>');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: ui });
      await page.getByText("Confronta una distinta", { exact: false }).click();
      const file = page.getByLabel("Distinta da confrontare"),
        prepare = page.getByRole("button", { name: "Prepara quote da verificare" });
      const upload = async (name, mimeType, buffer) => {
        await file.setInputFiles({ name, mimeType, buffer });
        await page.locator("fieldset:disabled").waitFor({ state: "detached", timeout: 100000 });
      };
      page.on("dialog", (d) => d.accept());
      const csv = Buffer.from(
        "Numero;Debitore;Importo\n123;Impresa Alfa;100,00\n456;Impresa Alfa;100,00\n789;Impresa Alfa;100,00",
      );
      await upload("prova.csv", "text/csv", csv);
      await prepare.waitFor();
      assert(await prepare.isEnabled());
      console.log(
        engine.name(),
        "larghezza",
        await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]),
      );
      if (engine === chromium) {
        await upload("prova.pdf", "application/pdf", pdf);
        assert.equal(last.via, "testo");
        assert.equal(ai, 0);
        assert(await prepare.isEnabled());
        mode = "bad";
        await upload("prova.png", "image/png", image);
        assert.equal(refund, 1);
        assert.equal(await prepare.count(), 0);
        mode = "wrong";
        await upload("prova.png", "image/png", image);
        assert(await prepare.isDisabled());
        mode = "ocr";
        await upload("prova.png", "image/png", image);
        if (indisponibile) {
          assert(letturaVerificata);
          assert(last.error);
          assert.equal(await prepare.count(), 0);
          assert(!await page.evaluate(() => window.confirmed));
          await upload("prova.csv", "text/csv", csv);
          await prepare.waitFor();
          console.log("OCR verificato, errore IA simulato, ripresa CSV");
        } else {
          assert.equal(last.via, "visione");
          assert(await prepare.isDisabled());
          await page.getByLabel(/Ho confrontato numeri/).check();
        }
        assert(await prepare.isEnabled());
      }
      await prepare.click();
      await page.getByRole("region", { name: "Simulazione" }).waitFor();
      await page.evaluate(() =>
        window.addEventListener("silvio:open-chat", (e) => window.draft = e.detail.draft, { once: true })
      );
      await page.getByRole("button", { name: /Prepara una domanda per Silvio/ }).click();
      const draft = await page.evaluate(() => window.draft);
      assert.match(draft, /Documenti selezionati 3/);
      assert.doesNotMatch(draft, /Impresa Alfa|123|456|789|300/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert(!await page.evaluate(() => window.confirmed));
      assert.deepEqual(errors, []);
      console.log(engine.name(), "OK");
    } finally {
      await browser.close();
    }
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
