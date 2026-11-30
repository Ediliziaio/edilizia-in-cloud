import { chromium } from "playwright";
import fs from "node:fs/promises";
const browser = await chromium.launch({ headless: true });
const results = [];
for (const mode of ["locale", "rete-cantiere-simulata"]) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__lastLcp = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__lastLcp = e.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  const client = await context.newCDPSession(page);
  await client.send("Network.enable");
  await client.send("Network.setCacheDisabled", { cacheDisabled: true });
  if (mode !== "locale") {
    await client.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 200 * 1024,
      uploadThroughput: 90 * 1024,
    });
    await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  const started = performance.now();
  await page.goto("http://127.0.0.1:4187/");
  await page.getByRole("heading", { name: "Ciao, Andrea." }).waitFor();
  await page.waitForLoadState("networkidle");
  const measurements = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    return {
      lcpMs: Math.round(window.__lastLcp),
      domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
      transferredBytes: performance
        .getEntriesByType("resource")
        .reduce((n, r) => n + r.transferSize, 0),
      pdfLoaded:
        performance
          .getEntriesByType("resource")
          .filter(
            (r) => r.initiatorType === "script" && /\.js(?:$|\?)/.test(r.name),
          ).length > 1,
    };
  });
  results.push({
    mode,
    browser: browser.version(),
    viewport: "390×844",
    cache: "fredda",
    network:
      mode === "locale"
        ? "localhost senza throttling"
        : "150 ms latenza; 200 KiB/s download; 90 KiB/s upload; CPU 4×",
    homeReadyMs: Math.round(performance.now() - started),
    ...measurements,
  });
  await context.close();
}
await fs.writeFile(
  "output/mobile-v1/performance.json",
  JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2),
);
console.log(JSON.stringify(results, null, 2));
await browser.close();
