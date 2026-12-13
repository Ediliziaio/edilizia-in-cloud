import { globSync } from "node:fs";
import { build } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import assert from "node:assert/strict";

const bundle = await build({
  stdin: { contents: `
    import {createRoot} from "react-dom/client";
    import {SimulaLavorazione} from "./src/components/controllo-gestione/SimulaLavorazione";
    createRoot(document.querySelector("main")).render(<SimulaLavorazione/>);
  `, loader: "tsx", resolveDir: process.cwd() },
  alias: { "@": process.cwd() + "/src" }, bundle: true, write: false, jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
for (const engine of [chromium, webkit, firefox]) {
  if (process.argv[2] && process.argv[2] !== engine.name()) continue;
  const browser = await engine.launch({ timeout: 20000 });
  try {
    for (const width of [375, 768, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.setContent('<meta name="viewport" content="width=device-width"><main></main>');
      const css = globSync("dist/assets*/index-*.css")[0];
      if (css) await page.addStyleTag({path:css});
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await page.locator("summary").click({timeout:5000});
      const inputs = page.getByRole("textbox");
      for (const [i, x] of ["400","42","420","25","400","5","2"].entries()) await inputs.nth(i).fill(x);
      const status = page.getByRole("status");
      const text = (await status.innerText()).replace(/[.\s]/g, "");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.match(text, /Margine3500,00/);
      assert.match(text, /incluso500,00/);
      await page.getByRole("checkbox").uncheck();
      assert.doesNotMatch(await status.innerText(), /Differenza/);
      await page.getByRole("button").click();
      assert.equal(await inputs.first().inputValue(), "");
      assert.deepEqual(errors, []);
      console.log(engine.name(), width, "OK");
      await page.close();
    }
  } finally { await browser.close(); }
}
