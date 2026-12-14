// Test isolato del componente reale, con lingua italiana e browser senza connessioni esterne.
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const out = path.resolve(process.argv[2]);
await mkdir(out, { recursive: true });
const bundle = await build({
  stdin: {
    contents: `
 import {specialita} from "@/lib/moduli-vendita/settori";
 import {createRoot} from "react-dom/client";
 import {PropostaCombinata} from "@/components/preventivi/modules/PropostaCombinata";
 import {SALES_AREAS} from "@/lib/moduli-vendita/areas";
 import {DEMO_COMPANY_2_ID} from "@/lib/constants/demoCompany";
 import {righePreventivo} from "@/lib/moduli-vendita/propostaCombinata";
 document.getElementById("reset").dataset.cases=JSON.stringify(specialita.map(s=>[s.id,s.quantity,s.price]));
 const root=createRoot(document.getElementById("app"));
 let version=0;
 document.getElementById("reset").onclick=()=>root.render(<PropostaCombinata key={++version} azienda="Demo Azienda 2 S.r.l." cliente="Cliente dimostrativo" companyId={DEMO_COMPANY_2_ID} aree={SALES_AREAS}
 onImport={(rows,level)=>{document.querySelector("output").textContent=JSON.stringify(righePreventivo(rows,level,0))}}/>);
 `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  alias: { "@": path.resolve("src") },
  plugins: [
    {
      name: "italiano",
      setup(b) {
        b.onResolve({ filter: /LinguaCampo$/ }, () => ({
          path: "it",
          namespace: "qa",
        }));
        b.onLoad({ filter: /.*/, namespace: "qa" }, () => ({
          contents: "export const useT=()=>s=>s",
        }));
      },
    },
  ],
  define: { "process.env.NODE_ENV": '"production"' },
  jsx: "automatic",
  bundle: true,
  write: false,
  outdir: "dist-qa",
  minify: true,
});
const css = execFileSync(
  "node_modules/.bin/tailwindcss",
  [
    "-i",
    "src/index.css",
    "--content",
    "./src/components/{preventivi/modules,ui}/*.tsx",
  ],
  { maxBuffer: 8000000 },
);
const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(25000);
page.on("pageerror", (err) => console.error(err.message));
page.on("dialog", (d) => d.accept());
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  if (u.pathname === "/")
    return res.end(
      '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><button id="reset">Reset</button><div id="app"></div><output></output><script src="/qa.js"></script>',
    );
  if (u.pathname === "/qa.js") {
    res.setHeader("Content-Type", "application/javascript");
    return res.end(
      bundle.outputFiles.find((f) => f.path.endsWith(".js")).contents,
    );
  }
  if (/^\/(pdf-stock|module-art|cover-stock|fonts)\//.test(u.pathname)) {
    try {
      return res.end(await readFile(path.join("public", u.pathname)));
    } catch {}
  }
  res.writeHead(404).end();
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
await page.route("**/*", (route) =>
  new URL(route.request().url()).origin === origin
    ? route.continue()
    : route.abort(),
);
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (name) => page.getByLabel(name, { exact: true });
const open = async () => {
  if (page.url() === "about:blank") {
    await page.goto(origin, { timeout: 45000, waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css.toString() });
    for (const f of bundle.outputFiles.filter((f) => f.path.endsWith(".css")))
      await page.addStyleTag({ content: f.text });
  }
  await page.locator("#reset").evaluate((e) => e.click());
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await button("Proposta combinata").click();
};
const scenarios = [
  [12, 690, 8, 325],
  [160, 185, 120, 62],
  [90, 890, 45, 515],
  [1, 64000, 1, 28500],
  [240, 12, 52, 49],
  [1, 12500, 1, 7800],
  [1, 11850, 1, 3850],
  [1, 9900, 1, 58000],
  [1, 1490, 1, 3650],
  [1, 2980, 1, 12800],
  [1, 7750, 1, 3680],
  [78, 42, 110, 96],
  [170, 58, 250, 6],
  [1, 39000, 1, 16500],
  [340, 128, 280, 84],
];
const units = [
  "cad",
  "mq",
  "mq",
  "corpo",
  "mq",
  "corpo",
  "corpo",
  "corpo",
  "corpo",
  "corpo",
  "corpo",
  "mq",
  "mq",
  "corpo",
  "mq",
];
const rows = [];
try {
  await open();
  console.log("Aperto");
  const areas = await field("Area da combinare")
    .locator("option")
    .evaluateAll((opts) => opts.map((o) => o.value));
  assert.equal(areas.length, 30);
  for (const [i, area] of areas.entries())
    for (let j = 0; j < 2; j++) {
      const n = i * 2 + j + 1,
        width = [375, 768, 1440][n % 3];
      await page.setViewportSize({ width, height: 900 });
      const start = Date.now();
      await open();
      await field("Area da combinare").selectOption(area);
      await field("Aggiungi intervento").selectOption({ index: j + 1 });
      const name = await field("Descrizione 1").inputValue();
      const cases = JSON.parse(
        await page.locator("#reset").getAttribute("data-cases"),
      );
      const [q, p] =
        scenarios[i]?.slice(2 * j) ??
        cases.filter(([id]) => id.startsWith(area + "-"))[j].slice(1);
      const iva = j ? 10 : 22;
      const file = String(n).padStart(2, "0") + "-" + area;
      await field("Cliente").fill("Cliente demo " + file);
      await field("Quantità").fill(String(q));
      await field("Prezzo netto €").fill(String(p));
      if (units[i]) await field("Unità").fill(units[i]);
      await field("Costo interno €").fill((p * 0.64).toFixed(2));
      await field("IVA %").fill(String(iva));
      await field("Giorni").fill(String(2 + (n % 20)));
      await page.getByLabel(/Rate senza interessi/).selectOption("3");
      await field("Aggiungi intervento").selectOption({ index: 2 - j });
      await button("Rimuovi").last().click();
      await button("Salva bozza locale").click();
      await open();
      await button("Riapri bozza").click();
      assert.equal(await field("Descrizione 1").inputValue(), name);
      assert.equal(await field("Area da combinare").inputValue(), area);
      assert.equal(await field("Cliente").inputValue(), "Cliente demo " + file);
      const dialog = page.getByRole("dialog");
      const overflow = await dialog.evaluate(
        (e) => e.scrollWidth - e.clientWidth,
      );
      if (n < 4)
        await page.screenshot({ path: path.join(out, width + ".png") });
      const pending = page.waitForEvent("download", { timeout: 15000 });
      await button("Scarica confronto PDF").click();
      const pdf = path.join(out, file + ".pdf");
      await (await pending).saveAs(pdf);
      const text = execFileSync("pdftotext", [pdf, "-"], { encoding: "utf8" })
        .replace(/\s/g, "")
        .replace(/\.(?=\d{3})/g, "");
      const total = (q * p * (100 + iva)) / 100;
      assert(
        text.includes(total.toFixed(2).replace(".", ",")) &&
          !text.includes("Margineinterno"),
        file,
      );
      await button("Aggiungi Essential").click();
      const imported = JSON.parse(await page.locator("output").textContent());
      assert.equal(imported.length, 1);
      assert.equal(imported[0].name, name);
      assert.equal(imported[0].unit_price, p);
      assert.equal(imported[0].quantity, q);
      assert.equal(imported[0].vat_rate, iva);
      rows.push({ file, name, width, overflow, total, ms: Date.now() - start });
      console.log(file, overflow, total);
      await writeFile(
        path.join(out, "verifica.json"),
        JSON.stringify(rows, null, 2),
      );
    }
} finally {
  server.close();
  await browser.close();
}
