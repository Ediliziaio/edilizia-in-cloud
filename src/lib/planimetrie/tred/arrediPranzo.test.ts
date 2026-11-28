import { expect, it } from "vitest";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { CostruttoreMesh } from "./costruttore";
import { costruisciElemento } from "./elementi";
import { costruisciScena } from "./scena";

it.each([
  { tipo: "tavolo", modello: "ovale_rovere", l: 2.16, p: .91, h: .79 },
  { tipo: "sedia", modello: "guscio_curvo", l: .51, p: .52, h: .84 },
])("$modello conserva le quote del progetto anche dopo rotazione", ({tipo, modello, l, p, h}) => {
  expect(modelloArredo(tipo, modello)).toBeDefined();
  const mesh = new Map<string, CostruttoreMesh>(), centro = {x: 4.2, z: -3.7}, r = .742;
  costruisciElemento(tipo, centro, r, {l, p, h, modello}, nome => {
    if (!mesh.has(nome)) mesh.set(nome, new CostruttoreMesh());
    return mesh.get(nome)!;
  });
  const punti = Array.from(mesh.values()).flatMap(m => {
    expect(m.normali.every(Number.isFinite)).toBe(true);
    return Array.from({length: m.posizioni.length / 3}, (_, i) => {
      const x = m.posizioni[3*i] - centro.x, z = m.posizioni[3*i + 2] - centro.z;
      return [x * Math.cos(r) + z * Math.sin(r), m.posizioni[3*i + 1], z * Math.cos(r) - x * Math.sin(r)];
    });
  });
  for (const [asse, min, max] of [[0, -l/2, l/2], [1, 0, h], [2, -p/2, p/2]]) {
    expect(Math.min(...punti.map(v => v[asse]))).toBeCloseTo(min, 6);
    expect(Math.max(...punti.map(v => v[asse]))).toBeCloseTo(max, 6);
  }
  if (tipo === "tavolo") {
    const piano = punti.filter(v => v[1] > h * .97);
    expect(piano.every(([x,,z]) => (2*x/l)**2 + (2*z/p)**2 <= 1 + 1e-8)).toBe(true);
    expect(punti.filter(v => v[1] < h * .5).every(([x]) => Math.abs(x) > l * .10)).toBe(true);
  } else {
    expect(punti.filter(v => v[1] < h * .2).every(([x,,z]) => Math.abs(x) > l * .31 && Math.abs(z) > p * .31)).toBe(true);
    expect(mesh.get("tessuto")!.facce).toBeGreaterThan(100);
  }
});

it("applica il colore alla superficie scelta conservando il rovere esterno della sedia e la grafite", () => {
  const scena = costruisciScena({muri: [], locali: [], aperture: [], elementi: [
    {id: "t", tipo: "tavolo", modello: "ovale_rovere", centro: {x: 0, y: 0}, rotazione: 32, colore: "#b87a4e"},
    {id: "s", tipo: "sedia", modello: "guscio_curvo", centro: {x: 40, y: 65}, rotazione: 120, colore: "#688874"},
  ]});
  const finiture = (id: string) => scena.mesh.filter(m => m.riferimento === id).map(m => m.materiale);
  expect(finiture("s")).toEqual(expect.arrayContaining(["arredo:tessuto:#688874", "rovere_chiaro", "grafite", "guarnizione"]));
  expect(finiture("t")).toEqual(expect.arrayContaining(["arredo:rovere_chiaro:#b87a4e", "grafite"]));
});
