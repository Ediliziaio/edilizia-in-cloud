import {
  trovaFoglio,
  valido,
  proiezione,
  type Angoli,
  type Punto,
} from "./foglio";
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
  const distanza = (a: Punto, b: Punto) =>
    Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  const W = Math.round(Math.max(distanza(q[0], q[1]), distanza(q[2], q[3])));
  const H = Math.round(Math.max(distanza(q[0], q[3]), distanza(q[1], q[2])));
  if (Math.min(W, H) < 100 || W * H > 9500000)
    throw Error("Ritaglio non valido");
  const dst = superficie(W, H),
    out = dst.createImageData(W, H),
    map = proiezione(q);
  // Stima locale del bianco su una griglia, interpolata per evitare bande.
  const cols = Math.ceil(w / 64),
    rows = Math.ceil(h / 64),
    white = new Uint8Array(cols * rows);
  if (ombre)
    for (let y = 0; y < h; y += 4)
      for (let x = 0; x < w; x += 4) {
        const i = 4 * (y * w + x),
          k = (y >> 6) * cols + (x >> 6);
        white[k] = Math.max(
          white[k],
          Math.min(data[i], data[i + 1], data[i + 2]),
        );
      }
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let y = 0; y < H; y++) {
    if (y % 192 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      signal?.throwIfAborted();
    }
    for (let x = 0; x < W; x++) {
      const p = map(x / (W - 1), y / (H - 1)),
        u = Math.min(w - 1, Math.max(0, p.x * (w - 1))),
        v = Math.min(h - 1, Math.max(0, p.y * (h - 1)));
      const a = Math.min(w - 2, Math.floor(u)),
        b = Math.min(h - 2, Math.floor(v)),
        i = 4 * (b * w + a),
        j = i + 4 * w,
        k = 4 * (y * W + x);
      let gain = 1;
      if (ombre) {
        const cx = Math.max(0, u / 64 - 0.5),
          cy = Math.max(0, v / 64 - 0.5),
          l = Math.floor(cx),
          t = Math.floor(cy);
        const left = t * cols + l,
          right = left + Number(l + 1 < cols),
          down = t + 1 < rows ? cols : 0;
        const light = mix(
          mix(white[left], white[right], cx - l),
          mix(white[left + down], white[right + down], cx - l),
          cy - t,
        );
        gain = Math.max(1, Math.min(1.35, 245 / Math.max(1, light)));
      }
      for (let c = 0; c < 3; c++)
        out.data[k + c] =
          gain *
          mix(
            mix(data[i + c], data[i + c + 4], u - a),
            mix(data[j + c], data[j + c + 4], u - a),
            v - b,
          );
      out.data[k + 3] = 255;
    }
  }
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
