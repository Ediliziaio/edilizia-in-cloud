import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { CREDITI_PRODUTTORI } from "../../../../shared/planimetrie/arrediProduttori";
import { costruisciScena } from "./scena";
import { scenaConModelliDettagliati } from "./modelliDettagliati";
import { esportaGlb, esportaObj, creditiModelliScena } from "./esporta";

afterEach(() => vi.restoreAllMocks());
const decoderLocale = () => vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader, url) {
  const file = readFileSync(resolve("public", url.replace(/^\//, "")));
  return this.parseAsync(Uint8Array.from(file).buffer, "");
});

it.each([
  { larghezza: 90, profondita: 90, altezza: 6.24, quotaDaPavimento: 0, rotazione: 0 },
  { larghezza: 110, profondita: 80, altezza: 8, quotaDaPavimento: 25, rotazione: 35 },
])("il piatto a filo pavimento mantiene lo scarico incassato anche con misure esplicite $larghezza×$profondita", async misure => {
  decoderLocale();
  const scena = await scenaConModelliDettagliati(costruisciScena({ muri: [], aperture: [], locali: [], elementi: [
    { id: "piatto", tipo: "doccia", modello: "bette-air", centro: { x: 0, y: 0 }, ...misure },
  ] }));
  expect(scena.avvisi).toEqual([]);
  const parti = scena.mesh.filter(m => m.riferimento === "piatto");
  expect(parti).toHaveLength(3);
  expect(parti.reduce((n, p) => n + p.facce, 0)).toBe(4204);
  const radians = misure.rotazione * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
  const coordinate = parti.flatMap(p => Array.from({ length: p.posizioni.length / 3 }, (_, i) => {
    const [x, y, z] = p.posizioni.slice(i * 3, i * 3 + 3);
    return [x * c + z * s, y, -x * s + z * c];
  }));
  const range = (axis: number) => [Math.min(...coordinate.map(p => p[axis])), Math.max(...coordinate.map(p => p[axis]))];
  expect(range(0)[1] - range(0)[0]).toBeCloseTo(misure.larghezza / 100, 6);
  expect(range(2)[1] - range(2)[0]).toBeCloseTo(misure.profondita / 100, 6);
  expect(range(1)[1]).toBeCloseTo(misure.quotaDaPavimento / 100, 6);
  expect(range(1)[0]).toBeCloseTo((misure.quotaDaPavimento - misure.altezza) / 100, 6);
  const glb = Buffer.from(esportaGlb(scena));
  const gltf = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
  expect(gltf.asset.extras.crediti).toContainEqual(expect.objectContaining({ licenza: CREDITI_PRODUTTORI["bette-air"].licenza }));
  const { obj, mtl } = esportaObj(scena);
  for (const file of [obj, mtl]) {
    expect(file).toContain("Autore: Bette");
    expect(file).toContain("non CC0");
    expect(file).not.toContain("creativecommons.org/publicdomain/zero");
  }
  expect(creditiModelliScena({ ...scena, mesh: [] })).toEqual([]);
});

it("la vasca usa l’altezza esterna580mm e conserva la sagoma originale nel GLB", async () => {
  decoderLocale();
  const scena = await scenaConModelliDettagliati(costruisciScena({ muri: [], aperture: [], locali: [], elementi: [
    { id: "vasca", tipo: "vasca", modello: "kaldewei-oyo-duo", centro: { x: 0, y: 0 }, rotazione: 0, larghezza: 163, profondita: 77, altezza: 58 },
  ] }));
  const parti = scena.mesh.filter(m => m.riferimento === "vasca");
  expect(parti.reduce((n, p) => n + p.facce, 0)).toBe(16779);
  const y = parti.flatMap(p => p.posizioni.filter((_, i) => i % 3 === 1));
  expect(Math.min(...y)).toBeCloseTo(0, 6);
  expect(Math.max(...y)).toBeCloseTo(.58, 6);
});

it.each([0, 35])("il foro del piatto a %i° libera solo il suo pavimento e conserva la superficie esterna", rotazione => {
  const stanza = { id: "bagno", nome: "Bagno", destinazione: "bagno", altezza: 270, contorno: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }] };
  const elemento = { id: "piatto", tipo: "doccia", modello: "bette-air", localeId: "bagno", centro: { x: 150, y: 150 }, rotazione, larghezza: 90, profondita: 90, altezza: 6.24 };
  const pavimento = (quotaDaPavimento: number) => costruisciScena({ muri: [], aperture: [], locali: [stanza], elementi: [{ ...elemento, quotaDaPavimento }] }).mesh.find(m => m.id === "pavimento:bagno")!;
  const triangoli = (p: ReturnType<typeof pavimento>) => Array.from({ length: p.indici.length / 3 }, (_, i) => p.indici.slice(i * 3, i * 3 + 3).map(j => [p.posizioni[j * 3], p.posizioni[j * 3 + 2]]));
  const copre = (tri: number[][], p: number[]) => {
    const cross = (a: number[], b: number[]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const valori = tri.map((a, i) => cross(a, tri[(i + 1) % 3]));
    return valori.every(n => n >= -1e-9) || valori.every(n => n <= 1e-9);
  };
  const tagliato = triangoli(pavimento(0));
  expect(tagliato.some(t => copre(t, [1.5, 1.5]))).toBe(false);
  expect(tagliato.some(t => copre(t, [.1, .1]))).toBe(true);
  const area = tagliato.reduce((s, [a, b, c]) => s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, 0);
  expect(area).toBeCloseTo(9 - .9 * .9, 6);
  const rialzato = triangoli(pavimento(25));
  expect(rialzato.some(t => copre(t, [1.5, 1.5]))).toBe(true);
});
