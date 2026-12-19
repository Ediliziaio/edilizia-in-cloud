export function trascrivi(pixels: ImageData, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(
      new URL("./letturaPagina.worker.ts", import.meta.url),
      { type: "module" },
    );
    const termina = () => {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener("abort", stop);
    };
    const stop = () => {
      termina();
      reject(
        new Error("Lettura interrotta o non disponibile sul dispositivo."),
      );
    };
    const timer = setTimeout(stop, 60000);
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = stop;
    worker.onmessage = ({ data }) => {
      termina();
      if (data.errore) reject(new Error("Motore OCR non disponibile."));
      else resolve(data.text);
    };
    worker.postMessage(pixels, [pixels.data.buffer]);
  });
}
export async function leggiPdfLocale(
  file: Blob,
  numero: number,
  signal: AbortSignal,
  forzaOcr = false,
) {
  if (file.size > 32 * 1024 * 1024) {
    throw Error("La lettura nel browser supporta PDF fino a 32 MB.");
  }
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = (await import("@/lib/pdfWorkerLocale")).default;
  signal.throwIfAborted();
  const task = pdf.getDocument({
    data: await file.arrayBuffer(),
    maxImageSize: 16000000,
  });
  try {
    const doc = await task.promise;
    if (!Number.isInteger(numero) || numero < 1 || numero > doc.numPages) {
      throw Error("Pagina non disponibile.");
    }
    const page = await doc.getPage(numero);
    signal.throwIfAborted();
    const raw = forzaOcr ? null : await page.getTextContent();
    let testo = raw?.items.map((i) =>
      "str" in i ? i.str + (i.hasEOL ? "\n" : " ") : ""
    ).join("").trim() ?? "";
    const ocr = forzaOcr || testo.length < 40;
    if (ocr) {
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 2100 / Math.max(size.width, size.height),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error("Impossibile visualizzare il PDF.");
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      signal.throwIfAborted();
      testo = await trascrivi(
        ctx.getImageData(0, 0, canvas.width, canvas.height),
        signal,
      );
    }
    return { testo, ocr, pagine: doc.numPages, numero };
  } finally {
    await task.destroy();
  }
}
