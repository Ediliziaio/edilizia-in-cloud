/** bun scripts/copertine-servizi.ts manifest.json
 * Coppie di tavole fotografiche 3×3 per settore, ordinate come il catalogo.
 * L'ultimo scatto è la panoramica. I master restano fuori dal pacchetto web.
 */
import sharp from "sharp";
import { readFile } from "node:fs/promises";
import { settoriServizi } from "../src/lib/moduli-vendita/settoriServizi";

const manifest: Record<string, string[]> = JSON.parse(
  await readFile(process.argv[2], "utf8"),
);
for (const [area, tavole] of Object.entries(manifest)) {
  const settore = settoriServizi.find((s) => s.id === area);
  if (!settore || tavole.length !== 2 || settore.items.length !== 17)
    throw Error(area);
  const foto = [...settore.items, settore];
  for (const [index, file] of tavole.entries()) {
    const source = sharp(file);
    const { width, height } = await source.metadata();
    if (!width || !height || Math.min(width, height) < 1000) throw Error(file);
    for (let i = 0; i < 9; i++) {
      const n = index * 9 + i;
      const modello = foto[n];
      const bordo = 6;
      const frame = source.clone().extract({
        left: Math.round((width * (i % 3)) / 3) + bordo,
        top: Math.round((height * Math.floor(i / 3)) / 3) + bordo,
        width: Math.floor(width / 3) - 2 * bordo,
        height: Math.floor(height / 3) - 2 * bordo,
      });
      const gruppo = n === 17;
      const immagine = gruppo ? "settori" : "interventi";
      const miniatura = gruppo ? "area-" : area + "-";
      await frame
        .clone()
        .jpeg({ quality: 90, mozjpeg: true })
        .toFile(`public/pdf-stock/${immagine}/${modello.id}.jpg`);
      await frame
        .resize({ width: 320, withoutEnlargement: true })
        .webp({ quality: 78 })
        .toFile(`public/quote-picker/${miniatura}${modello.id}.webp`);
    }
  }
}
