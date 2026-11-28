/** Il worker riceve solo i pixel dalla pagina. Motore e lingua provengono dalla stessa origine. */
import type { PlanText } from "../preventivi/planReading";

import { leggiSuperficiRipetute, type MotoreOcr } from "./ocrSuperficiRipetute";

/** Elimina dal solo raster di lettura le componenti con ingombri da parete, mobile o retino. */
function paginaPerTesto(img: ImageData) {
  const { width: w, height: h, data } = img;
  const n = w * h, visita = new Uint8Array(n), coda = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = 4 * i;
    visita[i] = (.299 * data[k] + .587 * data[k + 1] + .114 * data[k + 2]) < 205 ? 1 : 0;
  }
  const pagina = new ImageData(w, h);
  pagina.data.fill(255);
  for (let i = 0; i < n; i++) {
    if (visita[i] !== 1) continue;
    visita[i] = 2;
    let inizio = 0, fine = 1, sx = w, dx = 0, su = h, giu = 0;
    coda[0] = i;
    while (inizio < fine) {
      const p = coda[inizio++], y = Math.floor(p / w), x = p - y * w;
      sx = Math.min(sx, x);
      dx = Math.max(dx, x);
      su = Math.min(su, y);
      giu = Math.max(giu, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
          const j = ny * w + nx;
          if (visita[j] === 1) {
            visita[j] = 2;
            coda[fine++] = j;
          }
        }
      }
    }
    if (fine < 2 || dx - sx + 1 > Math.max(56, w * .09) || giu - su + 1 > Math.max(32, h * .024)) continue;
    for (let j = 0; j < fine; j++) {
      const k = coda[j] * 4;
      pagina.data[k] = pagina.data[k + 1] = pagina.data[k + 2] = 0;
    }
  }
  return pagina;
}

function ingrandisci(img: ImageData, scala: number) {
  if (scala <= 1 || typeof OffscreenCanvas === "undefined") return img;
  const origine = new OffscreenCanvas(img.width, img.height);
  origine.getContext("2d")!.putImageData(img, 0, 0);
  const c = new OffscreenCanvas(Math.round(img.width * scala), Math.round(img.height * scala));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(origine, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
}

self.onmessage = async (e: MessageEvent<ImageData>) => {
  let motore: MotoreOcr | undefined;
  try {
    const url = new URL(import.meta.env.BASE_URL + "planimetrie/ocr/tesseract-0.11.0/lib.js", self.location.origin);
    const [libreria, lingua] = await Promise.all([
      import(/* @vite-ignore */ url.href),
      fetch(new URL("ita.traineddata", url)),
    ]);
    if (!lingua.ok) throw new Error("Dati della lingua italiana non disponibili.");
    motore = await libreria.createOCREngine() as MotoreOcr;
    motore.loadModel(await lingua.arrayBuffer());
    motore.setVariable("tessedit_pageseg_mode", "11");
    const pagina = ingrandisci(paginaPerTesto(e.data), Math.min(2.3, 2800 / Math.max(e.data.width, e.data.height)));
    motore.loadImage(pagina);
    const generali = motore.getTextBoxes("line");
    const scala = pagina.width / e.data.width;
    const conferme = leggiSuperficiRipetute(e.data, motore.getTextBoxes("word"), scala, motore);
    for (const r of conferme) {
      generali.push({
        ...r,
        rect: {
          left: r.rect.left * scala,
          right: r.rect.right * scala,
          top: r.rect.top * scala,
          bottom: r.rect.bottom * scala,
        },
      });
    }
    const righe: PlanText[] = [];
    for (const { text, confidence, rect } of generali) {
      const [x, y] = [rect.left / pagina.width, rect.top / pagina.height];
      const w = (rect.right - rect.left) / pagina.width, h = (rect.bottom - rect.top) / pagina.height;
      if (
        !text.trim() || !Number.isFinite(confidence) || w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > 1.000001 ||
        y + h > 1.000001
      ) continue;
      righe.push({
        text: text.trim().slice(0, 500),
        confidence: Math.max(0, Math.min(1, confidence)),
        bbox: [x, y, w, h],
      });
      if (righe.length === 500) break;
    }
    self.postMessage({ righe });
  } catch (errore) {
    self.postMessage({ errore: errore instanceof Error ? errore.message : "Lettura OCR non riuscita." });
  } finally {
    motore?.destroy();
  }
};
