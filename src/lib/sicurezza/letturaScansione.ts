import { leggiPdfLocale, trascrivi } from "@/modules/gare-appalti/reader/leggiPdfLocale";

export async function leggiScansione(file: File, signal: AbortSignal) {
  if (file.size > 20 * 1024 ** 2) throw Error();
  signal.throwIfAborted();
  if (/pdf/i.test(file.type) || /\.pdf$/i.test(file.name)) {
    return (await leggiPdfLocale(file, 1, signal, true)).testo;
  }
  const image = await createImageBitmap(file);
  try {
    signal.throwIfAborted();
    const scale = Math.min(1, 2100 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return trascrivi(ctx.getImageData(0, 0, canvas.width, canvas.height), signal);
  } finally { image.close(); }
}
