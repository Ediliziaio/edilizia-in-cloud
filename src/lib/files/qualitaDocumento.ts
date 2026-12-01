import { convertiHeic } from "./convertiHeic";
import { mimeDocumentoOcr } from "../../../shared/documenti/formati";

const copie = new WeakMap<File, Promise<File>>();
/** L'anteprima qualità e l'invio all'AI riusano la stessa conversione, senza doppio decoder. */
export function copiaLeggibileDocumento(file: File): Promise<File> {
  const mime = mimeDocumentoOcr(file);
  if (!/image\/hei[cf]/.test(mime) && mime !== "image/bmp") return Promise.resolve(file);
  const esistente = copie.get(file); if (esistente) return esistente;
  const copia = (/image\/hei[cf]/.test(mime) ? convertiHeic(file) : convertiBmpDocumento(file)).catch(e => { copie.delete(file); throw e; });
  copie.set(file, copia); return copia;
}

export interface QualitaFotoDocumento {
  larghezza: number;
  altezza: number;
  contrasto: number;
  dettaglio: number;
  avvisi: string[];
}

const qualitaFoto = new WeakMap<File, QualitaFotoDocumento>();
export const AVVISO_CONTROLLO_FOTO_NON_DISPONIBILE = "Controllo automatico della foto non disponibile. Verifica l'originale ingrandito.";

export interface AvvisoFotoPrimaInvio { file: File; messaggio: string }

/** Solo locale e con un budget totale: il decoder non deve impedire un invio anche senza rete. */
export async function controllaFotoPrimaInvio(files: ReadonlyArray<File>, opzioni: { signal?: AbortSignal; tempoMassimoMs?: number } = {}): Promise<AvvisoFotoPrimaInvio[]> {
  opzioni.signal?.throwIfAborted();
  const controller = new AbortController();
  const annulla = () => controller.abort(opzioni.signal?.reason);
  opzioni.signal?.addEventListener("abort", annulla, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException("Controllo foto scaduto", "TimeoutError")), opzioni.tempoMassimoMs ?? 4000);
  const avvisi: AvvisoFotoPrimaInvio[] = [];
  try {
    for (const file of files) {
      if (!mimeDocumentoOcr(file).startsWith("image/")) continue;
      try {
        controller.signal.throwIfAborted();
        const q = await new Promise<QualitaFotoDocumento | null>((resolve, reject) => {
          const stop = () => reject(controller.signal.reason);
          controller.signal.addEventListener("abort", stop, { once: true });
          void analizzaFotoDocumento(file, controller.signal).then(resolve, reject).finally(() => controller.signal.removeEventListener("abort", stop));
        });
        if (q) avvisi.push(...q.avvisi.map(messaggio => ({ file, messaggio })));
      } catch {
        opzioni.signal?.throwIfAborted();
        avvisi.push({ file, messaggio: AVVISO_CONTROLLO_FOTO_NON_DISPONIBILE });
      }
    }
    return avvisi;
  } finally {
    clearTimeout(timer);
    opzioni.signal?.removeEventListener("abort", annulla);
  }
}

/** Indizi conservativi, non una certificazione di leggibilità né un blocco all'importazione. */
export function valutaPixelDocumento(rgba: Uint8ClampedArray, w: number, h: number, originale: {larghezza: number; altezza: number}): QualitaFotoDocumento {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 3 || h < 3 || rgba.length !== w * h * 4) throw new Error("Immagine non analizzabile");
  const grigi = new Float32Array(w * h), istogramma = new Uint32Array(256);
  for (let i = 0; i < grigi.length; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const g = Math.round((.2126 * rgba[i * 4] + .7152 * rgba[i * 4 + 1] + .0722 * rgba[i * 4 + 2]) * a + 255 * (1 - a));
    grigi[i] = g; istogramma[g]++;
  }
  const percentile = (p: number) => { let n = 0; for (let i = 0; i < 256; i++) { n += istogramma[i]; if (n >= grigi.length * p) return i; } return 255; };
  const contrasto = percentile(.99) - percentile(.01);
  let bordi = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (Math.max(Math.abs(grigi[i] - grigi[i - 1]), Math.abs(grigi[i] - grigi[i - w])) > 18) bordi++;
  }
  const dettaglio = bordi / ((w - 2) * (h - 2)), avvisi: string[] = [];
  if (Math.max(originale.larghezza, originale.altezza) < 1000) avvisi.push("Foto piccola: avvicina il documento e scegli una risoluzione maggiore per leggere le righe minute.");
  if (contrasto < 22) avvisi.push("Contrasto molto basso: controlla che testo e quantità siano leggibili e che il foglio sia interamente visibile.");
  // Un foglio quasi bianco non è diagnosticato come mosso: può avere poco testo.
  else if (contrasto > 55 && dettaglio < .002) avvisi.push("Pochi dettagli nitidi: verifica l'immagine ingrandita; se il testo è mosso scatta di nuovo tenendo fermo il telefono.");
  return { ...originale, contrasto, dettaglio, avvisi };
}

async function apriImmagine(file: Blob, signal?: AbortSignal): Promise<{ immagine: CanvasImageSource; larghezza: number; altezza: number; chiudi: () => void }> {
  signal?.throwIfAborted();
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    if (signal?.aborted) { bitmap.close(); signal.throwIfAborted(); }
    return { immagine: bitmap, larghezza: bitmap.width, altezza: bitmap.height, chiudi: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file), img = new Image();
  try {
    await new Promise<void>((ok, ko) => {
      const annulla = () => { img.onload = null; img.onerror = null; img.src = ""; ko(signal?.reason ?? new DOMException("Annullato", "AbortError")); };
      const fine = (e?: Error) => { signal?.removeEventListener("abort", annulla); img.onload = null; img.onerror = null; if (e) ko(e); else ok(); };
      img.onload = () => fine(); img.onerror = () => fine(new Error("Immagine non leggibile"));
      signal?.addEventListener("abort", annulla, { once: true }); img.src = url;
    });
    signal?.throwIfAborted();
    return { immagine: img, larghezza: img.naturalWidth, altezza: img.naturalHeight, chiudi: () => URL.revokeObjectURL(url) };
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

export async function analizzaFotoDocumento(file: File, signal?: AbortSignal, ricontrolla = false): Promise<QualitaFotoDocumento | null> {
  signal?.throwIfAborted();
  const mime = mimeDocumentoOcr(file);
  if (!mime.startsWith("image/")) return null;
  if (!ricontrolla && qualitaFoto.has(file)) return qualitaFoto.get(file)!;
  const foto = await copiaLeggibileDocumento(file);
  signal?.throwIfAborted();
  const aperta = await apriImmagine(foto, signal), canvas = document.createElement("canvas");
  try {
    const scala = Math.min(1, 512 / Math.max(aperta.larghezza, aperta.altezza));
    canvas.width = Math.max(3, Math.round(aperta.larghezza * scala)); canvas.height = Math.max(3, Math.round(aperta.altezza * scala));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Controllo immagine non disponibile");
    ctx.drawImage(aperta.immagine, 0, 0, canvas.width, canvas.height);
    signal?.throwIfAborted();
    const qualita = valutaPixelDocumento(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { larghezza: aperta.larghezza, altezza: aperta.altezza });
    qualitaFoto.set(file, qualita);
    return qualita;
  } finally { aperta.chiudi(); canvas.width = canvas.height = 1; }
}

/** Copia PNG per formati che il destinatario non gestisce, mantenendo i pixel e l'originale. */
async function convertiImmagineDocumentoPng(file: File): Promise<File> {
  const aperta = await apriImmagine(file), canvas = document.createElement("canvas");
  try {
    if (aperta.larghezza * aperta.altezza > 24_000_000) throw new Error("Foto molto grande: scegli una copia JPG o PNG per la lettura.");
    canvas.width = aperta.larghezza; canvas.height = aperta.altezza;
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Conversione immagine non disponibile");
    ctx.drawImage(aperta.immagine, 0, 0);
    const png = await new Promise<Blob>((ok, ko) => canvas.toBlob(b => b?.size ? ok(b) : ko(new Error("Conversione immagine non riuscita")), "image/png"));
    return new File([png], file.name.replace(/\.(?:bmp|webp)$/i, "") + ".png", {type: "image/png", lastModified: file.lastModified});
  } finally { aperta.chiudi(); canvas.width = canvas.height = 1; }
}

/** BMP non è accettato dai lettori visivi. */
export const convertiBmpDocumento = convertiImmagineDocumentoPng;

/** pdf-lib non incorpora WebP: convertirlo permette di conservare tutte le pagine della bolla. */
export const convertiWebpDocumento = convertiImmagineDocumentoPng;
