import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const cartella = "work/local-build-dist/assets-cb3";
const css = readFileSync(
  cartella + "/" + readdirSync(cartella).find((k) => /^index-.*\.css$/.test(k)),
  "utf8",
);
const moduli = {
  useConfrontoSubappalto: `export function useConfrontoSubappalto(){
    return {query:{data:{contratto:{importo_contrattuale:18000},storico:[{versione:1,budget:16500,offerta:17200,motivo:"Computo e offerta 31",inserito_il:"2026-02-01"}],
      sal:[{id:"s1",numero_sal:1,importo_lordo:5400,importo_netto:5400,pagato_registrato:2000,stato:"verificato",data_emissione:"2026-03-15"}],
      misure:[{id:"M",voce_id:"P",quadro_id:"Q",quantita_dichiarata:320,quantita_riconosciuta:300,importo_riconosciuto:5400,sal_id:"s1",stato:"riconosciuta",riferimento:"Libretto 1",data_rilievo:"2026-03-12"}],
      fatture:[{id:"F",numero_fattura:"FT-14",imponibile_totale:4000,sal_subappaltatore_id:"s1"}],ritenute:[],
      varianti:[{id:"v",importo_prima:17500,importo_dopo:18000,motivo:"Posa soglie",created_at:"2026-02-20"}],
      quadri:[{id:"Q",revisione:1,voci:[{id:"P",descrizione:"Pavimenti in gres",quantita:1000,unita:"m²",prezzo:18,base:"misura"}]}]}},salva:{mutate:r=>window.ultima=r}}}`,
  LinguaCampo: "export const useT=()=>s=>s",
  visibility: "export const CommercialPortalConcealment=({children})=>children",
};
const result = await build({
  stdin: {
    contents: `import {createRoot} from "react-dom/client";
import {ConfrontoSubappalto} from "./src/components/orders/ConfrontoSubappalto";
createRoot(document.getElementById("root")).render(<ConfrontoSubappalto titolo="Ristrutturazione completa · Posa pavimenti" modifica chiudi={()=>window.chiuso=true}/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  jsx: "automatic",
  write: false,
  outdir: "work/ce-preview",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "dati-sintetici",
      setup(b) {
        b.onResolve(
          { filter: /\/(useConfrontoSubappalto|LinguaCampo|visibility)$/ },
          (args) => ({
            path: args.path.split("/").pop(),
            namespace: "fixture",
          }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
          contents: moduli[args.path],
        }));
      },
    },
  ],
});
for (const motore of [chromium, webkit, firefox]) {
  if (process.env.CE_BROWSER && process.env.CE_BROWSER !== motore.name())
    continue;
  const browser = await motore.launch({
    timeout: 45000,
    executablePath: motore === firefox ? process.env.CE_FIREFOX : undefined,
  });
  try {
    for (const width of [1440, 390, 375]) {
      const page = await browser.newPage({
        viewport: { width, height: width > 400 ? 950 : 844 },
        offline: true,
      });
      const errori = [];
      page.on("pageerror", (e) => errori.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errori.push(m.text());
      });
      await page.setContent(
        '<html lang="it"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div></html>',
      );
      await page.addStyleTag({ content: css });
      for (const f of result.outputFiles.filter((x) => x.path.endsWith(".css")))
        await page.addStyleTag({ content: f.text });
      await page.addScriptTag({
        content: result.outputFiles.find((x) => x.path.endsWith(".js")).text,
      });
      const dialog = page.getByRole("dialog");
      await dialog.waitFor({ timeout: 8000 });
      await page.waitForTimeout(500);

      for (const n of [
        "1.400,00",
        "12.600,00",
        "5.400,00",
        "Pavimenti in gres",
        "360,00",
      ])
        await dialog
          .getByText(n)
          .first()
          .waitFor({ state: "visible", timeout: 6000 });
      const size = await dialog.evaluate((e) => [e.clientWidth, e.scrollWidth]);
      console.log(motore.name(), width, size);
      await page.screenshot({
        path: "/tmp/ce21-" + motore.name() + "-" + width + ".png",
      });
      assert.ok(size[1] <= size[0] + 1);
      await page.getByText(/Documenti ·/).click();
      assert.ok(await page.getByText(/FT-14/).isVisible());
      await page.getByText(/Budget e offerta/).click();
      await page.getByLabel(/Documento di riferimento/).fill("Variazione");
      await page.getByText("Salva versione").click();
      assert.equal(await page.evaluate(() => window.ultima.versione), 2);
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => window.chiuso), true);
      assert.deepEqual(errori, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
