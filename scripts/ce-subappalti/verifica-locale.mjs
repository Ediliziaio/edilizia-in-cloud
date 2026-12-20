import assert from "node:assert/strict";
import { chromium } from "playwright";
const { mkdirSync } = await import("node:fs");
mkdirSync("work/local-build-dist/ce24", { recursive: true });
const b = await chromium.launch();
try {
  const p = await b.newPage({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(4500);
  await p.route("**/*", (r) =>
    new URL(r.request().url()).origin === "http://127.0.0.1:49198"
      ? r.continue()
      : r.abort(),
  );
  const errors = new Set();
  p.on("response", (r) => {
    if (r.status() >= 400)
      errors.add(r.status() + " " + new URL(r.url()).pathname);
  });
  p.on("pageerror", (e) => console.log(e.message.slice(0, 120)));
  await p.goto("http://127.0.0.1:49198/", {
    waitUntil: "domcontentloaded",
    timeout: 18000,
  });
  await p
    .getByText("Confronta i subappalti", { exact: true })
    .waitFor({ timeout: 45000 })
    .catch(() => {});
  console.log(
    p.url().split("?")[0],
    (await p.locator("body").innerText()).slice(-590),
    [...errors].slice(0, 10),
  );
  const conto = p.locator("#section-conto-economico");
  if (await conto.count())
    await conto.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await p.waitForTimeout(2100);
  await p.screenshot({ path: "work/local-build-dist/ce24/ce24-vista.png" });
  const toggle = p.getByText("Confronta i subappalti", { exact: true });
  assert.equal(await toggle.count(), 1);
  {
    await toggle.click();
    await p.waitForTimeout(500);
    assert.equal(await toggle.locator("..").getAttribute("open"), "");
    await p
      .locator(".ce-scroll tbody tr")
      .first()
      .waitFor({ timeout: 15000 })
      .catch(async () =>
        console.log(
          "STATO",
          await toggle.locator("..").innerText(),
          [...errors].slice(-6),
        ),
      );
    assert.equal(await p.locator(".ce-scroll tbody tr").count(), 6);
    await toggle.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(500);
    await p.screenshot({ path: "work/local-build-dist/ce24/ce24-sub.png" });
    await p.locator(".ce-scroll tbody tr").first().getByRole("button").click();
    await p.locator("#ce-doc summary").click({ timeout: 20000 });
    console.log(
      "dettaglio",
      (await p.locator("[role=dialog]").allInnerTexts())
        .join(" ")
        .slice(0, 320),
      [...errors].slice(-6),
    );
    await p.screenshot({ path: "work/local-build-dist/ce24/ce24-posa.png" });
    console.log("OK scheda");
  }
} finally {
  await b.close();
}
