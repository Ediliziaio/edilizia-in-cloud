import { describe, it, expect, vi, afterEach } from "vitest";
import {
  intero,
  proiezione,
  trovaFoglio,
  valido,
  type Angoli,
} from "@/lib/scanner/foglio";
import { automatica } from "@/lib/scanner/scansione";
import { preparaPagineBolla } from "@/lib/ddt/preparaPagineBolla";

function foto(paper: (x: number, y: number) => boolean, fondo = 40) {
  const data = new Uint8ClampedArray(200 * 240 * 4);
  for (let y = 0; y < 240; y++)
    for (let x = 0; x < 200; x++) {
      const i = 4 * (y * 200 + x),
        v = paper(x, y) ? 230 : fondo;
      data.set([v, v, v, 255], i);
    }
  return trovaFoglio(data, 200, 240);
}
afterEach(() => vi.unstubAllGlobals());
describe("Scanner bolle", () => {
  it("lascia un margine su tutti e quattro i lati del trapezio", () => {
    const q = foto(
      (x, y) =>
        y >= 25 &&
        y <= 214 &&
        x >= 40 - y * 0.08 &&
        x <= 160 + y * 0.08 &&
        !(y % 16 < 2 && x > 60 && x < 145),
    )!;
    expect(valido(q)).toBe(true);
    expect(q[0].x).toBeLessThan(38 / 199);
    expect(q[1].y).toBeLessThan(25 / 239);
    expect(q[2].x).toBeGreaterThan(177 / 199);
    expect(q[3].y).toBeGreaterThan(214 / 239);
  });
  it("scarta bordo tagliato, fondo chiaro, fogli multipli e contorno incompleto", () => {
    expect(foto(() => true)).toBeNull();
    expect(foto((x, y) => x < 155 && y > 20 && y < 220)).toBeNull();
    expect(
      foto((x, y) => x > 20 && x < 180 && y > 20 && y < 220, 205),
    ).toBeNull();
    expect(
      foto(
        (x, y) => x > 20 && x < 180 && y > 20 && y < 220 && (x < 83 || x > 117),
      ),
    ).toBeNull();
    expect(
      foto(
        (x, y) =>
          x > 20 &&
          x < 180 &&
          y > 20 &&
          y < 220 &&
          (x < 60 || y > 70 || x > 140),
      ),
    ).toBeNull();
  });
  it("mappa vertici e centro sulla prospettiva del foglio", () => {
    const q: Angoli = [
      { x: 0.25, y: 0 },
      { x: 0.75, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const map = proiezione(q);
    intero.forEach(({ x, y }, i) => expect(map(x, y)).toEqual(q[i]));
    expect(map(0.5, 0.5).y).toBeCloseTo(1 / 3);
    expect(valido([q[0], q[2], q[1], q[3]])).toBe(false);
  });
  it("salta i PDF, conserva l'originale su errore e rispetta annullamento", async () => {
    const decode = vi.fn().mockRejectedValue(new Error("decoder"));
    vi.stubGlobal("createImageBitmap", decode);
    const pdf = new File(["x"], "x.pdf", { type: "application/pdf" }),
      img = new File(["f"], "f.jpg", { type: "image/jpeg" });
    expect(await automatica(pdf)).toBe(pdf);
    expect(decode).not.toHaveBeenCalled();
    expect(await automatica(img)).toBe(img);
    expect(decode).toHaveBeenCalledOnce();
    const c = new AbortController();
    c.abort();
    await expect(automatica(img, c.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
  it("usa solo la copia confermata o l'originale senza secondo ritaglio", async () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    const f = new File(["origine"], "foto.jpg", { type: "image/jpeg" }),
      c = new File(["copia"], "copia.jpg", { type: "image/jpeg" });
    expect(await preparaPagineBolla([f], undefined, [c])).toBe(c);
    expect(await preparaPagineBolla([f], undefined, [null])).toBe(f);
    expect(decode).not.toHaveBeenCalled();
  });
});
