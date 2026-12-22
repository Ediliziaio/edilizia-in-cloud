import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

export async function verifica({ p, b, conto, voce }) {
  mkdirSync("output/pdf", { recursive: true });
  const grafico = conto.getByRole("group", { name: "Dal ricavo al risultato" });
  await grafico.getByText(/21\.680,00/).waitFor();
  const valori = ["80.000,00", "49.320,00", "30.680,00", "9.000,00", "21.680,00"];
  await conto
    .getByText(/23\.128,00/)
    .first()
    .waitFor({ timeout: 15000 });
  const numeri = await conto.innerText();
  for (const n of [
    ...valori,
    "23.128,00",
    "8.400,00",
    "1.448,00",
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
  const manuale = voce("Manodopera interna (operai)");
  await manuale.click();
  const operai = conto.getByRole("table", { name: "Operai per fase" });
  await operai.waitFor({ timeout: 15000 });
  assert.equal(await operai.locator("tbody tr").count(), 3);
  const totaleOre = await operai.locator("tfoot").innerText();
  for (const n of ["408 h", "420 h", "+12 h", "10.720,00"]) assert.ok(totaleOre.includes(n), totaleOre);
  await operai.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(500);
  await p.screenshot({ animations: "disabled", path: "output/pdf/CE33-operai.png" });
  for (const [nome, fase, piano, ore, costo, stato] of [
    ["Luca", "Allestimento e demolizioni", 116, 120, "3.360,00", "Pagato il"],
    ["Marco", "Murature e intonaci", 156, 160, "4.000,00", "Emesso"],
    ["Elia", "Finiture e consegna", 136, 140, "3.360,00", "Non disponibile"],
  ]) {
    const nomeCompleto = nome + " Demo CE33";
    const riga = operai.locator("tbody tr").filter({ hasText: nomeCompleto });
    const testo = await riga.innerText();
    for (const n of [fase, piano + " h", ore + " h", costo]) assert.ok(testo.includes(n), testo);
    await riga.getByRole("button", { name: nome === "Luca" ? fase : nomeCompleto, exact: true }).click();
    const dialog = p.getByRole("dialog", { name: nomeCompleto });
    await dialog.getByText(new RegExp(stato)).waitFor({ timeout: 12000 });
    const testoDialog = await dialog.innerText();
    assert.ok(testoDialog.includes(costo) && testoDialog.includes(fase), testoDialog);
    assert.doesNotMatch(testoDialog, /Fornitore|Edilforniture|4\.200,00|Fatture/);
    if (nome === "Luca") await dialog.screenshot({ animations: "disabled", path: "output/pdf/CE33-operaio.png" });
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  }
  const desktop = p.viewportSize();
  await p.setViewportSize({ width: 390, height: 844 });
  await operai.getByRole("button", { name: "Luca Demo CE33" }).click();
  const mobile = p.getByRole("dialog", { name: "Luca Demo CE33" });
  await mobile.getByText(/Pagato il/).waitFor();
  const rect = await mobile.boundingBox();
  assert.ok(rect && rect.x >= -1 && rect.x + rect.width <= 391);
  await p.keyboard.press("Escape");
  await mobile.waitFor({ state: "detached" });
  await p.setViewportSize(desktop);
  await manuale.click();
  await voce("Margine dopo struttura").click();
  const risultato = conto.getByRole("region", { name: "Dal ricavo al margine" });
  const netto = await risultato.innerText();
  for (const n of [...valori, "3.600,00", "2.550,00", "900,00", "1.050,00"]) assert.ok(netto.includes(n), netto);
  const variazioni = await risultato.locator("xpath=..").innerText();
  for (const n of ["1.360,00", "1.200,00", "600,00", "308,00", "100,00"])
    assert.ok(variazioni.includes(n), variazioni);
  assert.ok(!variazioni.includes("Altre variazioni"));
  await risultato.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(500);
  await p.screenshot({ animations: "disabled", path: "output/pdf/CE33-margine.png" });
  await voce("Margine dopo struttura").click();
  await barra("Quota struttura").click();
  assert.equal(await voce("Quota struttura").getAttribute("aria-expanded"), "true");
  await conto
    .getByText(/Budget da preventivo CE33-P01/)
    .first()
    .waitFor({ timeout: 10000 });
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
  const somma = conto.getByRole("region", { name: "Somma dei costi di commessa" });
  const importi = await somma
    .locator("tbody tr, tfoot tr")
    .evaluateAll((rows) =>
      rows.map((r) =>
        Math.round(Number(r.cells[2].innerText.replace(/[^0-9,-]/g, "").replace(",", ".")) * 100),
      ),
    );
  assert.equal(importi.pop(), 4932000);
  assert.equal(
    importi.reduce((s, n) => s + n, 0),
    4932000,
  );
  await somma.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(500);
  await p.screenshot({ animations: "disabled", path: "output/pdf/CE33-diretti.png" });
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
    "8.400,00",
    "23.128,00",
    "-1.448,00",
    "+600,00",
    "Budget da preventivo CE33-P01",
    "Riparto parziale",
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
