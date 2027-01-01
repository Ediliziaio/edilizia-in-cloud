import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
const bundle = await build({
  entryPoints: ["src/lib/scanner/scansione.ts"],
  bundle: true,
  format: "iife",
  globalName: "scanner",
  write: false,
  define: { "import.meta.env.BASE_URL": '"/"' },
});
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const { samples, ...r } = await page.evaluate(async (ocr) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 1600;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#333";
      ctx.fillRect(0, 0, 1200, 1600);
      ctx.fillStyle = "#eee";
      ctx.beginPath();
      ctx.moveTo(190, 150);
      ctx.lineTo(1010, 150);
      ctx.lineTo(1100, 1450);
      ctx.lineTo(100, 1450);
      ctx.fill();
      ctx.fillStyle = "#111";
      ctx.font = "26px sans-serif";
      for (let i = 0; i < 30; i++)
        ctx.fillText(
          "DDT 023 / Cemento     40 SAC    125,00",
          230,
          245 + i * 38,
        );
      ctx.fillStyle = "red";
      for (const [x, y] of [
        [205, 170],
        [960, 170],
        [125, 1390],
        [1030, 1390],
      ])
        ctx.fillRect(x, y, 30, 30);
      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 1));
      const file = new File([blob], "bolla.jpg", { type: "image/jpeg" });
      const { angoli } = await scanner.anteprima(file);
      if (!angoli) throw Error("Foglio non individuato");
      const auto = await scanner.automatica(file);
      const check = async (f) => {
        const img = await createImageBitmap(f);
        const { width: w, height: h } = img;
        ctx.drawImage(img, 0, 0);
        img.close();
        const marks = [0, 0, 0, 0],
          d = ctx.getImageData(0, 0, w, h).data;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            if (d[i] > 180 && d[i + 1] < 90 && d[i + 2] < 90)
              marks[Number(x > w / 2) + 2 * Number(y > h / 2)]++;
          }
        return { w, h, marks };
      };
      const encode = (f) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.readAsDataURL(f);
        });
      return {
        samples: ocr ? await Promise.all([file, auto].map(encode)) : [],
        changed: auto !== file,
        auto: await check(auto),
        manual: await check(await scanner.manuale(file, angoli, true)),
      };
    }, process.argv.includes("--ocr"));
    console.log(engine.name(), r);
    for (const [index, sample] of samples.entries()) {
      const text = execFileSync(
        "tesseract",
        ["stdin", "stdout", "--psm", "6"],
        { input: Buffer.from(sample, "base64"), encoding: "utf8" },
      );
      const count = (text.match(/40\s*SAC/gi) ?? []).length;
      console.log(
        index ? "Raddrizzata" : "Originale",
        count,
        "quantità e unità corrette su 30",
      );
      if (index) assert.ok(count >= 27);
    }
    assert.ok(r.changed);
    for (const sample of [r.auto, r.manual]) {
      assert.ok(sample.w < 1200 && sample.h < 1600);
      assert.ok(sample.marks.every((n) => n > 350));
    }
  } finally {
    await browser.close();
  }
}
