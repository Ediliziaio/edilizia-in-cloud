import { trovaFoglio, valido, trasforma, type Angoli } from "./foglio";
import { copiaLeggibileDocumento } from "../files/qualitaDocumento";
import {
  mimeDocumentoOcr,
  MAX_DOCUMENTO_OCR_BYTE,
} from "../../../shared/documenti/formati";

function superficie(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Anteprima non disponibile");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  return ctx;
}
function disegna(img: ImageBitmap, max: number) {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const ctx = superficie(
    Math.max(1, Math.round(img.width * s)),
    Math.max(1, Math.round(img.height * s)),
  );
  ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx;
}
function rileva(img: ImageBitmap) {
  const ctx = disegna(img, 420),
    { width: w, height: h } = ctx.canvas;
  return trovaFoglio(ctx.getImageData(0, 0, w, h).data, w, h);
}
async function apri(file: File) {
  if (!file.size || file.size > MAX_DOCUMENTO_OCR_BYTE)
    throw Error("Dimensione non valida");
  return createImageBitmap(await copiaLeggibileDocumento(file), {
    imageOrientation: "from-image",
  });
}
export async function anteprima(file: File) {
  const img = await apri(file);
  try {
    return {
      url: disegna(img, 960).canvas.toDataURL("image/jpeg", 0.88),
      angoli: rileva(img),
    };
  } finally {
    img.close();
  }
}

async function raddrizza(
  img: ImageBitmap,
  q: Angoli,
  ombre: boolean,
  signal?: AbortSignal,
) {
  if (!valido(q)) throw Error("Controlla i quattro angoli");
  signal?.throwIfAborted();
  const src = disegna(img, 3000),
    { width: w, height: h } = src.canvas;
  // Da qui bastano i pixel del canvas. Liberiamo subito la foto a piena risoluzione.
  img.close();
  const data = src.getImageData(0, 0, w, h).data;
  src.canvas.width = 0;
  const pixel = await trasforma(data, w, h, q, ombre, true, signal);
  const dst = superficie(pixel.width, pixel.height);
  const out = new ImageData(pixel.data, pixel.width, pixel.height);
  dst.putImageData(out, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    dst.canvas.toBlob(resolve, "image/jpeg", 0.94),
  );
  dst.canvas.width = 0;
  if (
    !blob ||
    blob.type !== "image/jpeg" ||
    !blob.size ||
    blob.size > MAX_DOCUMENTO_OCR_BYTE
  )
    throw Error("Conversione non disponibile");
  return new File([blob], "scansione.jpg", { type: "image/jpeg" });
}

export async function manuale(
  file: File,
  q: Angoli,
  ombre: boolean,
  signal?: AbortSignal,
) {
  const img = await apri(file);
  try {
    return await raddrizza(img, q, ombre, signal);
  } finally {
    img.close();
  }
}

export async function automatica(file: File, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (
    typeof createImageBitmap !== "function" ||
    !mimeDocumentoOcr(file).startsWith("image/")
  )
    return file;
  try {
    const img = await apri(file);
    try {
      signal?.throwIfAborted();
      if (Math.min(img.width, img.height) < 700) return file;
      const q = rileva(img);
      if (!q) return file;
      const copia = await raddrizza(img, q, false, signal);
      signal?.throwIfAborted();
      return copia.size <= file.size ? copia : file;
    } finally {
      img.close();
    }
  } catch {
    signal?.throwIfAborted();
    return file;
  }
}
