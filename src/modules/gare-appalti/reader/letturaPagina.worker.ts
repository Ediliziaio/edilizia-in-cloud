import type { MotoreOcr } from "@/lib/planimetrie/ocrSuperficiRipetute";
self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  let engine: MotoreOcr | undefined;
  try {
    const path = new URL(
      import.meta.env.BASE_URL + "planimetrie/ocr/tesseract-0.11.0/lib.js",
      self.location.origin,
    );
    const [lib, lang] = await Promise.all([
      import(/* @vite-ignore */ path.href),
      fetch(new URL("ita.traineddata", path)),
    ]);
    if (!lang.ok) throw Error();
    engine = await lib.createOCREngine() as MotoreOcr;
    engine.loadModel(await lang.arrayBuffer());
    engine.setVariable("tessedit_pageseg_mode", "3");
    engine.loadImage(data);
    const text = engine.getTextBoxes("line").map((r) => r.text.trim()).filter(
      Boolean,
    ).join("\n");
    self.postMessage({ text });
  } catch {
    self.postMessage({ errore: true });
  } finally {
    engine?.destroy();
  }
};
