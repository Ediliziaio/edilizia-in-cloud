// Prova del pannello isolato con ponte locale e rete disattivata.
const { chromium, webkit } = require("playwright");
const { build } = require("esbuild"), fs = require("fs"), assert = require("node:assert/strict");
const dati = require("./esempio.json");
const base = {
  azienda: dati.azienda,
  periodo: dati.periodo,
  versione: 0,
  chiuso: false,
  dati: null,
  storico: [],
  tfr: null,
  banca: { al: "2025-03-31", contabile: 0, banca: null, conti: [] },
  libri: { numero: 0, dare: 0, avere: 0, errate: 0 },
  mastri: {},
  attesi: [],
  buste: [],
  ore: [],
  f24: [],
};
async function prova() {
  const ui = (await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
import React from "react";import {createRoot} from "react-dom/client";
import {Pannello} from "@/components/contabilita/ControlloMese";
createRoot(document.getElementById("root")).render(<Pannello azienda="${base.azienda}" periodo="2025-03" scrive/>);`,
    },
    outdir: "out",
    tsconfig: "tsconfig.app.json",
    jsx: "automatic",
    bundle: true,
    write: false,
    define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "offline",
      setup(b) {
        b.onResolve(
          { filter: /^@\/(contexts\/AuthContext|lib\/finance\/bankWorkspace)$/ },
          () => ({ path: "rpc", namespace: "test" }),
        );
        b.onLoad(
          { filter: /.*/, namespace: "test" },
          () => ({ contents: "export const useAuth=()=>({}), bankRpc=window.ponte;" }),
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
        viewport: { width: engine === chromium ? 1250 : 390, height: 850 },
        serviceWorkers: "block",
      });
      const errori = [];
      page.on("pageerror", (e) => errori.push(e.message));
      await page.route("**/*", (route) => route.abort());
      let scritture = 0;
      await page.exposeFunction("ponte", async (name, args) => {
        assert.equal(name, "eic_controllo_mese");
        assert.equal(args.p_company, base.azienda);
        if (!args.p_dati) return base;
        assert.equal(args.p_versione, 0);
        scritture++;
        return { ...base, versione: 1, dati: args.p_dati };
      });
      await page.setContent('<meta name="viewport" content="width=device-width"><div id="root"></div>');
      await page.addStyleTag({ content: css });
      await page.addScriptTag({ content: ui });
      const pulsante = (name) => page.getByRole("button", { name });
      await pulsante("Leggi i dati del mese").click();
      const carica = async (data) =>
        page.getByLabel("Carica fascicolo o esiti bancari").setInputFiles({
          name: "dati.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(data)),
        });
      await carica({ ...dati, periodo: "2025-04" });
      await page.getByText(/File rifiutato/).waitFor();
      await carica(dati);
      await page.getByText(/Anteprima locale/).waitFor();
      const salva = pulsante("Registra versione di controllo");
      assert(await salva.isDisabled());
      await page.getByLabel("Motivo della versione").fill("Controllo sintetico");
      assert(await salva.isDisabled());
      await page.getByRole("checkbox").check();
      assert.equal(scritture, 0);
      await salva.click();
      await page.getByText(/Versione registrata\./).waitFor();
      assert.equal(scritture, 1);
      await page.evaluate(() =>
        window.addEventListener("silvio:open-chat", (e) => window.domanda = e.detail.draft)
      );
      await pulsante("Prepara domanda per Silvio").click();
      assert.equal(await page.evaluate(() => window.domanda), undefined);
      await pulsante("Apri bozza in Silvio").click();
      assert.doesNotMatch(await page.evaluate(() => window.domanda), /11111111|LAB|SALDO|150000/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.deepEqual(errori, []);
      console.log(engine.name(), "OK");
    } finally {
      await browser.close();
    }
  }
}
prova().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
