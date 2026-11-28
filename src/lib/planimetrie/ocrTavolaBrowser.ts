import { decodeLocalImage } from "../preventivi/quoteVision";
import type { PlanReading, PlanText } from "../preventivi/planReading";

export async function ocrTavolaBrowser(blob: Blob, signal: AbortSignal): Promise<PlanReading> {
  const img = await decodeLocalImage(blob, signal);
  const scala = Math.min(1, 2000 / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scala)), height = Math.max(1, Math.round(img.height * scala));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  let pixel: ImageData;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Il browser non riesce a leggere la tavola.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img.source, 0, 0, width, height);
    pixel = ctx.getImageData(0, 0, width, height);
  } finally {
    img.close();
  }
  signal.throwIfAborted();
  const worker = new Worker(new URL("./ocrTavola.worker.ts", import.meta.url), { type: "module" });
  const lines = await new Promise<PlanText[]>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      stop();
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error("Tempo di lettura della tavola superato."));
    }, 90_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => {
      stop();
      reject(new Error("Motore OCR del browser non disponibile."));
    };
    worker.onmessage = ({ data }) => {
      stop();
      if (data.errore) reject(new Error(data.errore));
      else resolve(data.righe);
    };
    try {
      worker.postMessage(pixel, [pixel.data.buffer]);
    } catch (e) {
      stop();
      reject(e);
    }
  });
  return { version: 1, engine: "OCR nel browser", page: 1, pages: 1, width, height, lines };
}
