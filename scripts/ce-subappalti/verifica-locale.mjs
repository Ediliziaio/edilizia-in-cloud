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
  p.on("response", async r => {
    if (r.status() >= 400 && new URL(r.url()).pathname.includes("/rest/"))
      console.log("REST", new URL(r.url()).pathname, (await r.text()).slice(0,220));
  });
  p.on("pageerror", (e) => console.log(e.message.slice(0, 120)));
  await p.goto("http://127.0.0.1:49198/", {
    waitUntil: "domcontentloaded",
    timeout: 18000,
  });
  await p
    .getByText("Confronta i subappalti", { exact: true })
    .waitFor({ timeout: 90000 })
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
  const centri = conto.getByRole("button", {name: /Centri di costo/});
  await centri.click();
  assert.equal(await conto.getByText("Confronta i subappalti").count(), 0);
  await centri.click();
  await conto.evaluate((el) => el.scrollIntoView({block: "start"}));
  await p.waitForTimeout(500);
  const numeri = await conto.innerText();
  for (const importo of ["85.000,00", "50.000,00", "35.000,00", "41,2%"])
    assert.ok(numeri.includes(importo), importo);
  assert.ok(!numeri.includes("100.000,00"));
  assert.ok(numeri.includes("7/7"), numeri.slice(0,320));
  await p.screenshot({ path: "work/local-build-dist/ce24/ce24-vista.png" });
  await conto.getByRole("button", { name: "Subappalti e ditte", exact: true }).click();
  const dialog = p.getByRole("dialog");
  await dialog.getByRole("table").waitFor({timeout:45000}).catch(async (err) => {
    console.log("Dettaglio", (await dialog.allInnerTexts()).join(" ").slice(0,480), [...errors]);
    throw err;
  });
  assert.equal(await dialog.locator("tbody tr").count(), 12);
  assert.equal(await dialog.getByText("Squadra", {exact:true}).count(), 12);
  assert.equal((await dialog.innerText()).match(/50\.000,00/g)?.length, 2);
  assert.equal(await dialog.getByRole("button", {name: /CE22-/}).count(), 12);
  await p.screenshot({path:"work/local-build-dist/ce24/ce25-documenti.png"});
  await p.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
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
    const rows = p.locator(".ce-scroll tbody tr");
    for (const [nome, importo] of Object.entries({
      Posa: "18.000", Cartongesso: "3.100", Elettrico: "8.200",
      Idraulico: "9.500", Demolizioni: "4.200", Finiture: "7.000",
    })) {
      const row = rows.filter({ hasText: nome });
      assert.ok((await row.innerText()).includes(importo));
      await row.getByRole("button").click();
      const docs = p.locator("#ce-doc");
      await docs.waitFor({ timeout: 60000 });
      const rect = await p.locator(".ce-drawer").boundingBox();
      console.log("popup", rect);
      assert.ok(rect && rect.width > 1100 && Math.abs(rect.x + rect.width / 2 - 720) < 3);
      await docs.locator("summary").click({ timeout: 60000 });
      assert.equal(await docs.locator("p").filter({hasText: /^SAL /}).count(), 2);
      assert.equal(await docs.locator("p").filter({hasText: "CE22-" + nome}).count(), 2);
      console.log("OK", nome, importo);
      await p.screenshot({path: "work/local-build-dist/ce24/ce24-" + nome.toLowerCase() + ".png"});
      await p.keyboard.press("Escape");
      await docs.waitFor({state: "detached"});
    }
  }
  await toggle.click();
  await p.setViewportSize({width:390,height:844});
  await centri.scrollIntoViewIfNeeded();
  await p.waitForTimeout(600);
  const materiali = conto.getByRole("button", {name: "Materiali e articoli", exact:true});
  assert.ok((await materiali.boundingBox()).width > 95);
  assert.ok(!((await p.locator("body").innerText()).includes("mancano ancora 0,00")));
  await p.screenshot({path:"work/local-build-dist/ce24/ce24-mobile.png"});
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  assert.deepEqual([...errors].filter(e => e.includes("/rest/")), []);
} finally {
  await b.close();
}
