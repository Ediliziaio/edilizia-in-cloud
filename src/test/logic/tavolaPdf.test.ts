import { describe, expect, it } from "vitest";
import { formeDaOperatori, type OperatoriPdf } from "@/lib/preventivi/leggiTavolaPdf";

const OPS = { save: 10, restore: 11, transform: 12, setGState: 9, setLineWidth: 2, setFillRGBColor: 59, setStrokeRGBColor: 58, constructPath: 91, stroke: 20, fill: 22, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75 } as OperatoriPdf["OPS"];
const rettangolo = (x0: number, y0: number, x1: number, y1: number) => [new Float32Array([0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4])];
const lista = (...passi: Array<[number, unknown[]]>) => ({ fnArray: passi.map(p => p[0]), argsArray: passi.map(p => p[1]) });

describe("forme colorate di una pagina PDF", () => {
  it("porta i riempimenti in punti pagina seguendo le trasformazioni annidate", () => {
    const forme = formeDaOperatori(lista(
      [OPS.save, []], [OPS.transform, [.1, 0, 0, .1, 50, 0]], [OPS.setFillRGBColor, ["#bd5e00"]], [OPS.constructPath, [OPS.fill, rettangolo(0, 0, 100, 35), null]], [OPS.restore, []],
      [OPS.constructPath, [OPS.fill, rettangolo(0, 0, 10, 10), null]]), OPS, [1, 0, 0, -1, 0, 200]);
    expect(forme).toHaveLength(2);
    expect(forme[0]).toMatchObject({ colore: "#bd5e00" });
    expect([forme[0].x0, forme[0].y0, forme[0].x1, forme[0].y1].map(n => Math.round(n * 10) / 10)).toEqual([50, 196.5, 60, 200]);
    expect(forme[0].area).toBeCloseTo(35, 3);
    expect(forme[1].colore).toBe("#000000");
  });
  it("mescola la trasparenza col foglio bianco e ignora le linee", () => {
    const forme = formeDaOperatori(lista(
      [OPS.setGState, [[["ca", .5]]]], [OPS.setFillRGBColor, ["#bd5e00"]], [OPS.constructPath, [OPS.eoFill, rettangolo(0, 0, 10, 10), null]], [OPS.constructPath, [OPS.stroke, rettangolo(0, 0, 90, 90), null]]), OPS, [1, 0, 0, 1, 0, 0]);
    expect(forme).toEqual([expect.objectContaining({ colore: "#deaf80" })]);
  });
  it("un disegno illeggibile non ferma la lettura", () => {
    expect(formeDaOperatori(lista([OPS.restore, []], [OPS.constructPath, [OPS.fill, [null], null]], [OPS.setFillRGBColor, ["pattern"]], [OPS.constructPath, [OPS.fill, rettangolo(0, 0, 1, 1), null]]), OPS, [1, 0, 0, 1, 0, 0])).toEqual([]);
  });
});
