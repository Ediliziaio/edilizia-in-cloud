import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://127.0.0.1:4186/");
await page.waitForLoadState("networkidle");
await page.screenshot({
  path: "output/mobile-v1/01-home-mobile.png",
  fullPage: true,
});
console.log(
  JSON.stringify(
    {
      title: await page.title(),
      headings: await page.getByRole("heading").allTextContents(),
      buttons: await page.getByRole("button").allTextContents(),
      errors,
      overflow: await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    },
    null,
    2,
  ),
);
await browser.close();
