import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

export async function verifica({ p, b, conto, voce }) {
  mkdirSync("output/pdf", { recursive: true });
  const grafico = conto.getByRole("group", { name: "Dal ricavo al risultato" });
  await grafico.getByText(/21\.680,00/).waitFor();
  const valori = ["80.000,00", "49.320,00", "30.680,00", "9.000,00", "21.680,00"];
  const numeri = await conto.innerText();
  for (const n of [
    ...valori,
    "14.200,00",
    "10.720,00",
    "22.600,00",
    "1.200,00",
    "600,00",
    "27,10%",
    "7/7",
    "21.800,00",
  ])
    assert.ok(numeri.includes(n), n);
  assert.ok(!numeri.includes("Costi da classificare"));
  assert.equal(await grafico.getByRole("button").count(), 5);
  for (const n of valori) assert.ok((await grafico.innerText()).includes(n), n);
  await conto.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await p.waitForTimeout(600);
  await p.screenshot({ animations: "disabled", path: "output/pdf/CE33.png" });
  const barra = (nome) => grafico.getByRole("button", { name: new RegExp("Apri dettaglio · " + nome) });
  await barra("Quota struttura").click();
  assert.equal(await voce("Quota struttura").getAttribute("aria-expanded"), "true");
  await conto.getByText(/Ripartizione mensile/).click();
  for (const nome of [
    "Affitto ufficio",
    "Affitto magazzino",
    "Utenze e telefonia",
    "Commercialista",
    "Software e assicurazioni",
  ]) {
    await conto.getByText(nome, { exact: true }).first().waitFor();
  }
  await conto.getByText(/Ripartizione mensile/).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(500);
  await p.screenshot({ animations: "disabled", path: "output/pdf/CE33-struttura.png" });
  await voce("Quota struttura").click();
  await barra("Costi diretti").click();
  assert.equal(await voce("Costi diretti").getAttribute("aria-expanded"), "true");
  await voce("Costi per fase").click();
  await conto.getByText("Totale fase", { exact: true }).first().waitFor({ timeout: 30000 });
  const fasi = ["7.560,00", "4.800,00", "9.000,00", "10.500,00", "8.800,00", "8.660,00"];
  const dettaglio = await conto.innerText();
  for (const n of fasi) assert.ok(dettaglio.includes(n), n + " assente " + dettaglio.slice(-1600));
  await voce("Costi diretti").click();
  await voce("Subappalti e ditte").click();
  const righe = conto.locator("tr[data-contratto]");
  await righe.first().waitFor();
  assert.equal(await righe.count(), 3);
  await voce("Subappalti e ditte").click();
  await p.getByRole("button", { name: "Scarica conto economico", exact: true }).click();
  const doc = p.frameLocator('iframe[title="Conto economico della commessa"]').locator("body");
  await doc
    .getByText(/80\.000/)
    .first()
    .waitFor({ timeout: 30000 });
  const stampa = await doc.innerText();
  for (const n of [
    ...valori,
    ...fasi,
    "18.200,00",
    "23.920,00",
    "21.800,00",
    "Flussi mensili",
    "13.800,00",
    "Affitto ufficio",
    "Edilforniture Demo",
  ])
    assert.ok(stampa.includes(n), n + " assente " + stampa.slice(-1900));
  assert.ok(!stampa.includes("Differenza da riconciliare"));
  console.log("CE33 · 6 fasi, 3 contratti, 5 spese, margini, flussi mensili e stampa coerenti");
  if (b.browserType().name() === "chromium") {
    const anteprima = await b.newPage({ serviceWorkers: "block" });
    await anteprima.route("**/*", (r) => r.abort());
    await anteprima.setContent(await doc.evaluate((el) => el.ownerDocument.documentElement.outerHTML));
    const pdf = await anteprima.pdf({ format: "A4", printBackground: true, path: "output/pdf/CE33.pdf" });
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
    await anteprima.close();
  }
}
