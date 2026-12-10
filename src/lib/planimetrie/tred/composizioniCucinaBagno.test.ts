import { expect, it } from "vitest";
import { COMPOSIZIONI_CUCINA_BAGNO } from "../../../../shared/planimetrie/composizioniCucinaBagno";
import { modelloArredo, rettangoliIngombroArredo } from "../../../../shared/planimetrie/modelliArredo";
import { formeSimbolo } from "../esporta/simboli";
import { costruisciScena } from "./scena";

it.each(COMPOSIZIONI_CUCINA_BAGNO)("disegna $nome da catalogo in 2D e in 3D entro l’ingombro ruotato", ({ id, misure, composizione }) => {
  const tipo = composizione.tipo;
  expect(modelloArredo(tipo, id)?.misure).toEqual(misure);
  const { larghezza, profondita } = misure;
  const forme = formeSimbolo(tipo, larghezza, profondita, undefined, id);
  expect(forme).not.toEqual(formeSimbolo(tipo, larghezza, profondita));
  const elementi = [{ id: "mobile", tipo, modello: id, ...misure, rotazione: 31, centro: { x: 0, y: 0 } }];
  const scena = costruisciScena({ muri: [], locali: [], aperture: [], elementi });
  const p = scena.mesh.filter(m => m.riferimento === "mobile"), r = 31 * Math.PI / 180;
  expect(p.length).toBeGreaterThan(1);
  const bracci = rettangoliIngombroArredo(tipo, larghezza, profondita);
  function nelMobile(x: number, z: number) {
    return bracci.some(b => Math.abs(x - b.x) <= b.larghezza / 2 + .01 && Math.abs(z - b.y) <= b.profondita / 2 + .01);
  }
  let dx = 0, dz = 0, ymax = 0;
  for (const m of p) {
    expect(m.normali.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < m.posizioni.length; i += 3) {
      const [x, y, z] = m.posizioni.slice(i, i + 3);
      const xLocale = x * Math.cos(r) + z * Math.sin(r), zLocale = -x * Math.sin(r) + z * Math.cos(r);
      if (!nelMobile(xLocale * 100, zLocale * 100)) throw new Error("Geometria oltre i bracci della composizione");
      dx = Math.max(dx, Math.abs(xLocale));
      dz = Math.max(dz, Math.abs(zLocale));
      ymax = Math.max(ymax, y);
    }
  }
  expect(ymax).toBeGreaterThanOrEqual(misure.altezza / 100 - .001);
  expect(dx).toBeCloseTo(larghezza / 200, 2);
  expect(dz).toBeCloseTo(profondita / 200, 2);
  for (const f of forme) for (const q of f.punti) {
    if (!nelMobile(q.x, q.y)) {
      throw new Error("Il simbolo supera l’ingombro");
    }
  }
});

it("distingue le composizioni nel disegno tecnico anche a parità di larghezza e profondità", () => {
  const firme = COMPOSIZIONI_CUCINA_BAGNO.map(({ id, composizione }) =>
    JSON.stringify(formeSimbolo(composizione.tipo, 200, 65, undefined, id).map(forma => forma.punti)));
  expect(new Set(firme).size).toBe(firme.length);
});
