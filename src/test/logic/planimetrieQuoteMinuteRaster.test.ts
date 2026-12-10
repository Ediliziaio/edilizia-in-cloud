import { describe, expect, it } from "vitest";
import { individuaCoppieMinute, quoteConcordiSulRaster } from "@/lib/planimetrie/quoteMinuteRaster";

function esempio() {
  const width = 180, height = 55;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const dipingi = (x: number, y: number, w: number, h: number) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      const i = (yy * width + xx) * 4;
      data.fill(0, i, i + 3);
    }
  };
  for (const x of [15, 67, 119]) {
    dipingi(x + (x === 119 ? 4 : 3), 10, 12, 8);
    for (const dx of [0, 7, 14]) dipingi(x + dx, 24, 5, 8);
  }
  const raster = { width, height, data } as ImageData;
  return { raster, coppie: individuaCoppieMinute(raster) };
}

describe("cifre minute ripetute sullo stesso foglio", () => {
  it("mantiene distinti i tre vani anche quando le relative scritte sono pixel per pixel uguali", () => {
    const { raster, coppie } = esempio();
    expect(coppie).toHaveLength(3);
    const lette = [new Set(["95/215"]), new Set(["95/215"]), new Set<string>()];
    expect(quoteConcordiSulRaster(coppie, lette, raster)).toEqual(coppie.map(c => ({ testo: "95/215", zona: c.zona })));
  });

  it("richiede due letture indipendenti e rifiuta i riscontri discordanti", () => {
    const { raster, coppie } = esempio();
    expect(quoteConcordiSulRaster(coppie, [new Set(["95/215"]), new Set(), new Set()], raster)).toHaveLength(1);
    expect(quoteConcordiSulRaster(coppie, [new Set(["95/215"]), new Set(["95/225"]), new Set()], raster)).toEqual([]);
  });

  it("non estende la lettura quando cambia anche un solo pixel delle cifre binarizzate", () => {
    const { raster, coppie } = esempio();
    const { x, y } = coppie[2].prima;
    const i = (y * raster.width + x) * 4;
    raster.data.fill(255, i, i + 3);
    expect(quoteConcordiSulRaster(coppie, [new Set(["95/215"]), new Set(["95/215"]), new Set()], raster)).toHaveLength(2);
  });
});
