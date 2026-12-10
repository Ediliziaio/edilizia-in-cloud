import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { individuaAutoRasterRgba } from "@/lib/planimetrie/rilevaAutoRaster";
import { validaAutoRaster } from "../../../shared/planimetrie/autoRaster";

const ritaglio = resolve("src/test/fixtures/planimetrie/autorimessa-simboli-colorati.png");

async function leggi(immagine = sharp(ritaglio)) {
  const { data, info } = await immagine.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const auto = individuaAutoRasterRgba(new Uint8ClampedArray(data), info.width, info.height);
  expect(validaAutoRaster(auto)).toEqual(auto);
  return auto;
}

describe("auto con carrozzeria colorata e vetri disegnati", () => {
  it("mantiene entrambi i cofani e i bordi scuri esterni al riempimento cromatico", async () => {
    const auto = await leggi();
    expect(auto.map(a => a.lato)).toEqual(["basso", "alto"]);
    expect(auto.map(a => a.box.map((v, i) => Math.round(v * (i % 2 ? 86 : 80) / 1000)))).toEqual([
      [6, 6, 36, 80], [45, 8, 75, 82],
    ]);
    for (const { tratti } of auto) {
      const punti = tratti.flat();
      expect(tratti.length).toBeGreaterThan(10);
      expect(punti.every(({ x, y }) => Math.abs(x) <= .5 && Math.abs(y) <= .5)).toBe(true);
      expect(Math.max(...punti.map(p => Math.abs(p.x)))).toBe(.5);
      expect(Math.max(...punti.map(p => Math.abs(p.y)))).toBe(.5);
    }
  });

  it("segue entrambi i fianchi laddove lo stacco di tinta resta più leggibile del tratto nero", async () => {
    const { data, info } = await sharp(ritaglio).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const auto of await leggi()) {
      const [x0, y0, x1, y1] = auto.box.map((v, i) => Math.round(v * (i % 2 ? info.height : info.width) / 1000));
      const verso = auto.lato === "alto" ? 1 : -1;
      const tratti = auto.tratti.map(linea => linea.map(p => ({
        x: x0 + (.5 + verso * p.x) * (x1 - x0 - 1), y: y0 + (.5 - verso * p.y) * (y1 - y0 - 1),
      })));
      const erroriFianchi: number[] = [];
      for (let y = Math.ceil(y0 + (y1 - y0) * .15); y < y0 + (y1 - y0) * .85; y++) {
        const sezione = tratti.flatMap(linea => linea.slice(1).flatMap((q, j) => {
          const p = linea[j];
          if (q.y === p.y || y < Math.min(p.y, q.y) || y > Math.max(p.y, q.y)) return [];
          return [p.x + (q.x - p.x) * (y - p.y) / (q.y - p.y)];
        }));
        const tinta: number[] = [];
        for (let x = x0; x < x1; x++) {
          const i = (y * info.width + x) * 3, r = data[i], g = data[i + 1], b = data[i + 2];
          if (Math.max(r, g, b) - Math.min(r, g, b) >= 25) tinta.push(x);
        }
        erroriFianchi.push(Math.abs(Math.min(...tinta) - Math.min(...sezione)), Math.abs(Math.max(...tinta) - Math.max(...sezione)));
      }
      expect(erroriFianchi.every(Number.isFinite)).toBe(true);
      expect(erroriFianchi.filter(e => e <= 2.1).length / erroriFianchi.length).toBeGreaterThanOrEqual(.95);
    }
  });

  it("riconosce la stessa auto sul bordo della pagina, ricolorata, ruotata e specchiata", async () => {
    expect((await leggi(sharp(ritaglio).extract({ left: 6, top: 6, width: 30, height: 74 }))).map(a => a.box)).toEqual([[0, 0, 1000, 1000]]);
    expect((await leggi(sharp(ritaglio).modulate({ hue: 115 }))).map(a => a.lato)).toEqual(["basso", "alto"]);
    expect((await leggi(sharp(ritaglio).rotate(90))).map(a => a.lato)).toEqual(["sinistra", "destra"]);
    const specchiate = (await leggi(sharp(ritaglio).flip())).sort((a, b) => a.box[0] - b.box[0]);
    expect(specchiate.map(a => a.lato)).toEqual(["alto", "basso"]);
  });

  it("scarta letti, campiture, ellissi e mobili con quattro traverse e guide parallele", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120">
      <rect width="300" height="120" fill="white"/>
      <g stroke="#252735" fill="#b7a6d4">
        <rect x="5" y="10" width="38" height="98"/>
        <ellipse cx="72" cy="59" rx="19" ry="49"/>
        <rect x="104" y="10" width="38" height="98" rx="10"/>
        <path d="M108 27 h30 M108 35 h30"/>
        <rect x="157" y="10" width="38" height="98" rx="10"/>
        <path d="M160 22 h32 M160 32 h32 M160 68 h32 M160 78 h32"/>
        <rect x="212" y="10" width="38" height="98" rx="10"/>
        <path d="M215 22 h32 M215 32 h32 M215 68 h32 M215 78 h32 M219 15 v88 M243 15 v88"/>
      </g></svg>`;
    expect(await leggi(sharp(Buffer.from(svg)))).toEqual([]);
  });
});
