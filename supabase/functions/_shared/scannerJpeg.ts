import { trovaFoglio, trasforma } from "../../../shared/documenti/foglio.ts";

// L'Edge ha meno memoria e tempo CPU del browser. Mai togliere l'orientamento EXIF.
async function decodifica(bytes: Uint8Array) {
  if (bytes.length > 4_000_000 || bytes[0] !== 255 || bytes[1] !== 216)
    return null;
  const { default: jpeg } = await import("npm:jpeg-js@0.4.4");
  const img = jpeg.decode(bytes, {
    useTArray: true,
    maxResolutionInMP: 2.5,
    maxMemoryUsageInMB: 48,
    tolerantDecoding: false,
  });
  if ("exifBuffer" in img && img.exifBuffer) return null;
  return { jpeg, ...img };
}

export async function preparaJpeg(bytes: Uint8Array) {
  try {
    const img = await decodifica(bytes);
    if (!img || Math.min(img.width, img.height) < 700) return bytes;
    const { width: w, height: h, data } = img;
    const k = 420 / Math.max(w, h),
      W = Math.round(w * k),
      H = Math.round(h * k),
      mini = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = 4 * (Math.floor(y / k) * w + Math.floor(x / k));
        mini.set(data.subarray(i, i + 4), 4 * (y * W + x));
      }
    const q = trovaFoglio(mini, W, H);
    if (!q) return bytes;
    const out = await trasforma(data, w, h, q, false, false);
    const jpg = new Uint8Array(
      img.jpeg.encode({ ...out, data: new Uint8Array(out.data.buffer) }, 93)
        .data,
    );
    return jpg.length && jpg.length <= bytes.length ? jpg : bytes;
  } catch {
    return bytes;
  }
}

/** Ingrandimento con contesto della riga, mai usato al posto della pagina. */
export async function dettaglioJpeg(
  bytes: Uint8Array,
  box: [number, number, number, number],
) {
  try {
    const [x, y, w, h] = box;
    if (
      !box.every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w < 0.003 ||
      h < 0.003 ||
      w > 0.42 ||
      h > 0.13 ||
      x + w > 1 ||
      y + h > 1
    )
      return null;
    const img = await decodifica(bytes);
    if (!img) return null;
    const left = Math.max(0, Math.floor((x - 0.14) * img.width)),
      top = Math.max(0, Math.floor((y - 0.025) * img.height));
    const width =
      Math.min(img.width, Math.ceil((x + w + 0.09) * img.width)) - left;
    const height =
      Math.min(img.height, Math.ceil((y + h + 0.025) * img.height)) - top;
    if (width * height > 400000 || width < 15 || height < 10) return null;
    const data = new Uint8Array(4 * width * height);
    for (let i = 0; i < height; i++) {
      const start = 4 * ((top + i) * img.width + left);
      data.set(img.data.subarray(start, start + width * 4), 4 * i * width);
    }
    return new Uint8Array(img.jpeg.encode({ data, width, height }, 97).data);
  } catch {
    return null;
  }
}
