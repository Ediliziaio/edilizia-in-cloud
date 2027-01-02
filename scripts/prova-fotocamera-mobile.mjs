// Prova dei componenti effettivi con una sorgente video sintetica. Nessuna webcam o API esterna.
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { readdirSync, mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const out = process.env.SCANNER_SCREENSHOTS || "work/prova-fotocamera";
mkdirSync(out, { recursive: true });
const css = readdirSync("dist/assets-cb3").find((f) =>
  /^index-.*\.css$/.test(f),
);
assert.ok(css, "Eseguire prima la build del gestionale");
const stile = readFileSync("dist/assets-cb3/" + css, "utf8");
const bundle = await build({
  stdin: {
    loader: "tsx",
    resolveDir: process.cwd(),
    contents: `
import {createRoot} from "react-dom/client";
import {DDTAttachmentUploader} from "./src/components/ddt/DDTAttachmentUploader";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "./src/components/ui/dialog";
import {ScannerScontrino} from "./src/components/campo/ScannerScontrino";
import {useScannerScontrino} from "./src/lib/campo/useScannerScontrino";
function ProvaPasto(){
 const scanner=useScannerScontrino("2027-01-02",()=>{});
 return <div className="p-4"><ScannerScontrino manuale scanner={scanner} disabled={false}/></div>;
}
window.ricevute=[];
const root=createRoot(document.getElementById("app"));
window.apriPasto=()=>{window.pasto=true;root.render(<ProvaPasto/>)};
root.render(<Dialog open><DialogContent>
<DialogTitle>Nuova bolla fornitore</DialogTitle><DialogDescription>Foto o PDF</DialogDescription>
<DDTAttachmentUploader multiple onFilesSelected={files=>window.ricevute.push(...files.map(x=>x.file))}/>
</DialogContent></Dialog>);`,
  },
  plugins: [
    {
      name: "italiano",
      setup(b) {
        b.onResolve({ filter: /\/(campo\/timbra|supabase\/client)$/ }, () => ({
          path: "offline",
          namespace: "test",
        }));
        b.onLoad({ filter: /^offline$/, namespace: "test" }, () => ({
          contents:
            "export const senzaRete=()=>false; export const supabase={};",
        }));
        b.onResolve({ filter: /\/LinguaCampo$/ }, () => ({
          path: "lingua",
          namespace: "test",
        }));
        b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
          resolveDir: process.cwd(),
          contents:
            'import { italiano } from "./src/lib/campo/lingua/traduttore"; export const useT=()=>italiano;',
        }));
      },
    },
  ],
  bundle: true,
  jsx: "automatic",
  format: "iife",
  write: false,
  loader: { ".css": "empty" },
  alias: { "@": resolve("src") },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env.BASE_URL": '"/"',
  },
});
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.setDefaultTimeout(15000);
    await page.setContent(
      '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>',
    );
    await page.addStyleTag({ content: stile });
    await page.evaluate(() => {
      window.tracce = [];
      window.richieste = [];
      window.nega = true;
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: async (opts) => {
            window.richieste.push(opts);
            if (window.nega) throw new DOMException("Test", "NotAllowedError");
            const c = document.createElement("canvas");
            c.width = 1200;
            c.height = 1600;
            const ctx = c.getContext("2d");
            const stream = c.captureStream(15);
            const track = stream.getVideoTracks()[0];
            window.tracce.push(track);
            const loop = setInterval(() => {
              if (track.readyState === "ended") {
                clearInterval(loop);
                return;
              }
              ctx.fillStyle = "#40342a";
              ctx.fillRect(0, 0, c.width, c.height);
              ctx.save();
              ctx.translate(600, 800);
              ctx.rotate(0.06);
              ctx.fillStyle = "white";
              if (window.pasto) {
                ctx.fillRect(-300, -665, 600, 1330);
                ctx.fillStyle = "#151515";
                ctx.font = "bold 46px monospace";
                ctx.fillText("BAR DEMO", -235, -520);
                ctx.font = "32px monospace";
                ctx.fillText("SCONTRINO DI PROVA", -235, -420);
                ctx.fillText("Pranzo      12,50", -235, -190);
                ctx.fillRect(-235, -95, 470, 3);
                ctx.font = "bold 40px monospace";
                ctx.fillText("TOTALE   12,50", -235, 10);
                ctx.font = "27px monospace";
                ctx.fillText("NON FISCALE", -235, 465);
                ctx.restore();
                return;
              }
              ctx.fillRect(-470, -665, 940, 1330);
              ctx.fillStyle = "#176765";
              ctx.font = "bold 44px sans-serif";
              ctx.fillText("FORNITURE DEMO", -410, -550);
              ctx.fillStyle = "#142835";
              ctx.font = "bold 48px sans-serif";
              ctx.fillText("Bolla n. 027", -410, -420);
              ctx.font = "32px sans-serif";
              for (const [i, r] of [
                "Cemento in sacchi          40 sac",
                "Rete elettrosaldata        12,5 mq",
                "Tubo PVC                       0,75 ml",
                "Sigillante                        8 pz",
              ].entries()) {
                ctx.fillRect(-410, i * 100 - 300, 820, 2);
                ctx.fillText(r, -410, i * 100 - 235);
              }
              ctx.fillText("COPIA DI PROVA", -410, 570);
              ctx.restore();
            }, 65);
            return stream;
          },
        },
      });
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const button = (name) => page.getByRole("button", { name, exact: true });
    async function shot(nome) {
      await page.screenshot({
        path: out + "/" + engine.name() + "-" + nome + ".jpg",
        quality: 88,
        animations: "disabled",
      });
    }
    const scatta = button("Scatta ora");
    const count = () => page.evaluate(() => window.ricevute.length);
    const spento = async () =>
      assert.ok(
        await page.evaluate(() =>
          window.tracce.every((t) => t.readyState === "ended"),
        ),
      );
    await button("Scatto guidato").waitFor();
    await shot("01-menu");
    for (const name of ["Scatta foto", "Galleria"]) {
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        button(name).tap(),
      ]);
      assert.equal(chooser.isMultiple(), name === "Galleria");
      await chooser.setFiles([]);
      assert.equal(await count(), 0);
    }
    await button("Scatto guidato").tap();
    await button("Riprova").waitFor();
    await shot("02-negato");
    await page.evaluate(() => (window.nega = false));
    await button("Riprova").tap();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (b) => b.textContent === "Scatta ora",
        )?.disabled && document.querySelector("video")?.videoWidth,
    );
    await shot("03-video");
    // Nessun tocco: deve arrivare lo scatto automatico.
    await button("Usa foto").waitFor();
    await spento();
    assert.equal(await count(), 0);
    await shot("04-anteprima");
    await button("Rifai").tap();
    await scatta.waitFor();
    await page.waitForFunction(
      () => document.querySelector("video")?.videoWidth > 0,
    );
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await button("Riprova").waitFor();
    await spento();
    await page.setViewportSize({ width: 320, height: 568 });
    await button("Riprova").tap();
    await scatta.tap();
    await button("Usa foto").tap();
    await spento();
    assert.equal(await count(), 1);
    assert.deepEqual(
      await page.evaluate(() =>
        window.ricevute.map((f) => [f.type, f.size > 1000]),
      ),
      [["image/jpeg", true]],
    );
    assert.ok(
      await page.evaluate(() =>
        window.richieste.every(
          (r) =>
            r.audio === false && r.video.facingMode.ideal === "environment",
        ),
      ),
    );
    await page.setViewportSize({ width: 844, height: 390 });
    await button("Scatto guidato").tap();
    await scatta.tap();
    await button("Rifai").waitFor();
    await page
      .getByRole("dialog", { name: "Scatto guidato" })
      .getByRole("button", { name: "Chiudi" })
      .tap();
    await spento();
    assert.equal(await count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of ["Scatta foto", "Galleria"]) {
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        button(name).tap(),
      ]);
      await chooser.setFiles({
        name: "foto.jpg",
        mimeType: "image/jpeg",
        buffer: await page.screenshot({ type: "jpeg" }),
      });
    }
    assert.equal(await count(), 3);
    await page.evaluate(() => window.apriPasto());
    await button("Scatto guidato").tap();
    await scatta.tap();
    await button("Usa foto").tap();
    await spento();
    await page.getByRole("button", { name: /Regola foto/ }).tap();
    await button("Anteprima").tap();
    await button("Usa scansione").waitFor();
    await page
      .getByRole("img", { name: "Anteprima della scansione" })
      .evaluate((img) => img.decode());
    await shot("05-pasto");
    await button("Usa scansione").tap();
    await page.getByText("Ritagliata", { exact: true }).waitFor();
    await button("Leggi con l’AI").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "OK: camera, galleria, annullamento, permessi, anteprima, ripetizione, sospensione e conferma singola.",
    );
  } finally {
    await browser.close();
  }
}
