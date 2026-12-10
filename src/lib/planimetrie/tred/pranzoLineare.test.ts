import { expect, it } from "vitest";
import { costruisciScena } from "./scena";

const elementi = [
  { id: "t", tipo: "tavolo", modello: "kenney-table-glass", larghezza: 160, profondita: 86, altezza: 75 },
  { id: "s", tipo: "sedia", modello: "kenney-chair-modern-cushion", larghezza: 50, profondita: 54, altezza: 83 },
];

it.each([0, 37, -90])("il pranzo di Interno 6 usa le mesh procedurali entro l'ingombro a %s gradi", rotazione => {
  const centro = { x: 314, y: -217 }, r = rotazione * Math.PI / 180;
  const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: elementi.map(e => ({ ...e, centro, rotazione })) });
  for (const el of elementi) {
    const parti = scena.mesh.filter(m => m.riferimento === el.id);
    expect(parti.every(m => !m.arredoCatalogo)).toBe(true);
    for (const m of parti) {
      expect(m.normali.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < m.posizioni.length; i += 3) {
        const x = m.posizioni[i] - centro.x / 100, z = m.posizioni[i + 2] - centro.y / 100, y = m.posizioni[i + 1];
        expect(Math.abs(x * Math.cos(r) + z * Math.sin(r))).toBeLessThanOrEqual(el.larghezza / 200 + 1e-6);
        expect(Math.abs(z * Math.cos(r) - x * Math.sin(r))).toBeLessThanOrEqual(el.profondita / 200 + 1e-6);
        expect(y).toBeGreaterThanOrEqual(-1e-6);
        expect(y).toBeLessThanOrEqual(el.altezza / 100 + 1e-6);
      }
    }
  }
});

it("il cristallo ha spessore 12 mm e il telaio lascia libero il centro e lo spazio per le gambe", () => {
  const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{ ...elementi[0], centro: { x: 0, y: 0 }, rotazione: 0 }] });
  const vetro = scena.mesh.find(m => m.materiale === "vetro")!;
  const quote = vetro.posizioni.filter((_, i) => i % 3 === 1);
  expect(Math.max(...quote) - Math.min(...quote)).toBeCloseTo(.012, 6);
  const telaio = scena.mesh.find(m => m.materiale === "laccato")!;
  for (let i = 0; i < telaio.posizioni.length; i += 3) {
    const [x, y, z] = telaio.posizioni.slice(i, i + 3);
    // Due longheroni e due traversi soltanto nella fascia sotto il vetro.
    expect(Math.abs(x) > .70 || Math.abs(z) > .35).toBe(true);
    if (y < .60) expect(Math.abs(x) > .70 && Math.abs(z) > .35).toBe(true);
  }
});

it("il rivestimento della sedia resta personalizzabile e gli altri GLB conservano il caricamento da catalogo", () => {
  const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [
    { ...elementi[1], centro: { x: 0, y: 0 }, rotazione: 0, colore: "#b07d62" },
    { id: "altro", tipo: "sedia", modello: "kenney-chair-rounded", centro: { x: 200, y: 0 }, rotazione: 0 },
  ] });
  const parti = scena.mesh.filter(m => m.riferimento === "s");
  expect(parti.map(m => m.materiale)).toEqual(expect.arrayContaining(["laccato", "arredo:tessuto:#b07d62"]));
  expect(scena.materiali["arredo:tessuto:#b07d62"].tessitura?.trama).toBe("tessuto");
  expect(scena.mesh.find(m => m.riferimento === "altro" && m.arredoCatalogo)?.arredoCatalogo?.modello).toBe("kenney-chair-rounded");
  const tessuto = parti.find(m => m.materiale === "arredo:tessuto:#b07d62")!;
  const punti = Array.from({ length: tessuto.posizioni.length / 3 }, (_, i) => tessuto.posizioni.slice(i * 3, i * 3 + 3));
  const schiena = punti.filter(p => p[1] > .56);
  const alto = schiena.filter(p => p[1] > .77), basso = schiena.filter(p => p[1] < .60);
  const mediaZ = (ps: number[][]) => ps.reduce((s, p) => s + p[2], 0) / ps.length;
  expect(mediaZ(alto)).toBeLessThan(mediaZ(basso) - .025);
});
