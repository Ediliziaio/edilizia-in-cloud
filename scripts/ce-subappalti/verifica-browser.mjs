import { chromium, webkit, firefox } from "playwright-core";
import assert from "node:assert/strict";
export async function verifica({ css, result }) {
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
        for (const f of result.outputFiles.filter((x) =>
          x.path.endsWith(".css"),
        ))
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
        const size = await dialog.evaluate((e) => [
          e.clientWidth,
          e.scrollWidth,
        ]);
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
}
