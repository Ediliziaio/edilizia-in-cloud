/** bun scripts/foto-fasi.ts manifest.json
 * Ogni tavola 3x3 contiene due sequenze di quattro foto, in ordine di lettura.
 * Il manifest associa a ogni settore la tavola e l'indice della sequenza (0 o 1).
 */
import sharp from "sharp";
import { mkdir, readFile } from "node:fs/promises";
import { settori } from "../src/lib/moduli-vendita/settori";

const manifest: Record<string, [string, 0 | 1]> = JSON.parse(
  await readFile(process.argv[2], "utf8"),
);
const destinazione = "public/pdf-stock/fasi";
await mkdir(destinazione, { recursive: true });
for (const area of settori) {
  const [file, serie] = manifest[area.id];
  const source = sharp(file);
  const { width, height } = await source.metadata();
  if (
    !width ||
    !height ||
    Math.min(width, height) < 1000 ||
    ![0, 1].includes(serie)
  )
    throw Error(file);
  for (const [offset, nome] of [
    "luogo",
    "strumenti",
    "verifica",
    "diario",
  ].entries()) {
    const n = 4 * serie + offset;
    await source
      .clone()
      .extract({
        left: Math.floor((width * (n % 3)) / 3) + 6,
        top: Math.floor((height * Math.floor(n / 3)) / 3) + 6,
        width: Math.floor(width / 3) - 12,
        height: Math.floor(height / 3) - 12,
      })
      .jpeg({ quality: 87, mozjpeg: true })
      .toFile(`${destinazione}/${area.id}-${nome}.jpg`);
  }
}
