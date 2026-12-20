import { chromium, webkit, firefox } from "playwright-core";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
for (const motore of process.env.CE_FIREFOX ? [firefox] : [chromium, webkit]) {
  const b = await motore.launch();
  try {
    for (const width of [1440, 375, 820]) {
      const p = await b.newPage({
        offline: true,
        viewport: { width, height: 1000 },
      });
      const errori = [];
      p.on("pageerror", (e) => {
        errori.push(e.message);
        console.error(e.message);
      });
      p.setDefaultTimeout(4500);
      if (motore !== chromium)
        await p.setContent(readFileSync("work/Conto-cantiere.html", "utf8"));
      else await p.goto(pathToFileURL("work/Conto-cantiere.html").href);
      await p.getByText("35.000,00 €").first().waitFor();
      const foto = async (name) =>
        p.screenshot({
          path: "work/" + name + "-" + motore.name() + "-" + width + ".png",
          fullPage: name === "Conto",
        });
      await foto("Conto");
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await p.getByText(/Da verificare ·/).click();
      assert.equal(await p.locator("tbody tr").count(), 4);
      await p.getByText(/Da verificare ·/).click();
      const ricerca = p.getByLabel("Cerca subappalto");
      await ricerca.fill("elettrico");
      assert.equal(await p.locator("tbody tr").count(), 1);
      await ricerca.fill("");
      await p.getByText("Colonne", { exact: true }).click();
      await p.getByLabel("Da pagare", { exact: true }).check();
      assert.equal(await p.locator("thead th").count(), 9);
      await p.getByLabel("Da pagare", { exact: true }).uncheck();
      await p.getByText("Colonne", { exact: true }).click();
      await p.locator("thead button").last().click();
      assert.match(
        await p.locator("tbody td").first().locator("..").innerText(),
        /Cartongesso|Elettrico/,
      );
      await p.locator("thead button").last().click();
      for (const nome of [
        "Posa",
        "Finiture",
        "Elettrico",
        "Demolizioni",
        "Cartongesso",
        "Idraulico",
      ]) {
        await p.getByRole("button", { name: nome, exact: true }).click();
        const dialog = p.getByRole("dialog");
        await dialog.waitFor();
        if (nome === "Posa") await foto("Dettaglio");
        await p.getByText(/Documenti · 2 SAL/).click();
        if (nome === "Posa") {
          await foto("Posa");
          await dialog.getByText("360,00 €").first().waitFor();
        }
        assert.ok(
          await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        await p.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
      await p.getByText("Simula margine").click();
      const input = p.locator(".ce-sim input");
      for (const [i, n] of [1000, 42, 25, 5, 2, 1000].entries())
        await input.nth(i).fill(String(n));
      assert.match(await p.locator("output").innerText(), /23,81%/);
      await p.getByLabel("Avanzamento simulato", { exact: true }).press("Home");
      assert.match(
        await p.locator(".ce-proiezione b").first().innerText(),
        /^0,00/,
      );
      await p.getByLabel("Costi a metà lavori", { exact: true }).press("End");
      await p.getByLabel("Avanzamento simulato", { exact: true }).press("End");
      await p
        .getByLabel("Variazione prevista dei costi diretti")
        .press("ArrowRight");
      assert.match(await p.locator(".ce-variazione").innerText(), /8.680,00/);
      await p.getByText("Ripristina valori").click();
      assert.match(await p.locator("output").innerText(), /26.500,00/);
      await p.getByText("Chiudi simulazione").click();
      if (width === 1440 && motore === chromium) {
        await p
          .locator(".ce-lotti")
          .evaluate((e) => e.classList.add("ce-print"));
        await p.pdf({
          path: "work/CE22.pdf",
          format: "A4",
          landscape: true,
          printBackground: true,
        });
        await p
          .locator(".ce-lotti")
          .evaluate((e) => e.classList.remove("ce-print"));
      }
      if (width === 1440) {
        const download = p.waitForEvent("download");
        await p.getByText("Excel", { exact: true }).click();
        await (
          await download
        ).saveAs("work/confronto-" + motore.name() + ".xlsx");
      }
      assert.deepEqual(errori, []);
      console.log(motore.name(), width, "OK");
      await p.close();
    }
  } finally {
    await b.close();
  }
}
