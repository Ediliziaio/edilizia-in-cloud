import { chromium, expect } from "@playwright/test";
const browser = await chromium.launch();
const url = "http://127.0.0.1:8196/azienda/attivita?tab=registro";
const page = await browser.newPage({
  locale: "it-IT",
  viewport: { width: 1440, height: 940 },
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (
    r.status() >= 400 &&
    /attivita_registro_giorno|\/tasks\b|attivita_elenco_pagina/.test(r.url())
  )
    console.log("HTTP", r.status(), new URL(r.url()).pathname);
});
const section = page.getByRole("region", { name: "Registro operativo" });
const rows = section.locator("ol li");
const button = (name) => section.getByRole("button", { name, exact: true });
try {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });
  await expect(rows.first()).toBeVisible({ timeout: 60000 });
  await page.screenshot({ path: "work/registro-demo/desktop.png" });
  await button("Per persona").click();
  const luca = section.locator("ul > li").filter({ has: page.getByRole("button",{name:"Luca Serra",exact:true}) });
  await expect(luca).toContainText("Rapportino creato");
  await expect(luca).toContainText("Ticket creato");
  await expect(luca).toContainText("ODA-72");
  await expect(luca).toContainText("Ordine d'acquisto creato");
  await page.screenshot({ path: "work/registro-demo/persone.png" });
  await button("Luca Serra").click();
  await expect(rows).toHaveCount(3);
  await expect(section).toContainText("Rapportino creato");
  await section.getByLabel("Modulo").selectOption("acquisti");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("ODA-72");
  await button("Azzera filtri").click();
  await section.getByLabel("Cerca").fill("betulle");
  await expect(rows).toHaveCount(2);
  await button("Azzera filtri").click();
  await button("Giulia Riva").first().click();
  await expect(rows).toHaveCount(3);
  await button("Giorno precedente").click();
  await expect(rows).toHaveCount(2);
  await expect(section).toContainText("PRE-103");
  await button("Giorno precedente").click();
  await expect(section).toContainText("Nessuna operazione");
  await button("Oggi").click();
  await expect(rows).toHaveCount(3);
  console.log("PASS persona, modulo, ricerca, giorno, assenza dati");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: "work/registro-demo/mobile.png" });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await page.setViewportSize({ width: 1440, height: 940 });
  console.log("PASS mobile");
  await page.getByRole("tab", { name: "Regia", exact: true }).click();
  await page
    .getByRole("button", { name: "Nuova attività", exact: true })
    .first()
    .click({ timeout: 25000 });
  const name =
    "Controllare consegna infissi · " + Date.now().toString().slice(-5);
  await page.getByLabel("Titolo *", { exact: true }).fill(name);
  await page
    .getByRole("button", { name: "Crea attività", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 10000 });
  await page.getByRole("tab", { name: "Registro", exact: true }).click();
  await expect(rows.first()).toContainText(name);
  await expect(rows.first()).toContainText("Collaudo Locale");
  await rows.first().getByRole("link").click();
  await expect(page.getByRole("dialog")).toContainText(name, {
    timeout: 12000,
  });
  console.log("PASS salvataggio, autore, trigger, collegamento alla scheda");
  expect(errors).toEqual([]);
} catch (e) {
  console.log("errore", e.message.slice(0, 800), errors);
  console.log((await page.locator("body").innerText()).slice(-900));
  await page.screenshot({ path: "work/registro-demo/errore.png" });
  process.exitCode = 1;
} finally {
  await browser.close();
}
