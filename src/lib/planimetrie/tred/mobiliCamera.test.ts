import { expect, it } from "vitest";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { formeSimbolo } from "../esporta/simboli";
import { costruisciScena } from "./scena";
import { vociCatalogoArredi } from "../../../components/planimetrie/editor/catalogo";

it.each([
  ["comodino", "quercia_globo", "vetro_opalino"],
  ["comodino", "tondo_travertino", "piano_travertino"],
  ["cassettiera", "rovere_tre_cassetti", "ottone"],
  ["cassettiera", "settimino_cannettato", "piano_travertino"],
])("il modello %s/%s è inseribile e conserva l’ingombro dopo una rotazione", (tipo, modello, materiale) => {
  const scheda = modelloArredo(tipo, modello)!;
  const { larghezza, profondita, altezza } = scheda.misure!;
  expect(vociCatalogoArredi("", true)).toContainEqual(expect.objectContaining({ tipo, modello, ...scheda.misure }));
  const disegno = formeSimbolo(tipo, larghezza, profondita, undefined, modello);
  expect(disegno.length).toBeGreaterThan(1);
  const g = 31, r = Math.PI * g / 180;
  const centro = { x: 150, y: -310 };
  const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{
    tipo, modello, id: "mobile", centro, rotazione: g, larghezza, profondita, altezza,
  }] });
  const parti = scena.mesh.filter(p => p.riferimento === "mobile");
  expect(parti.map(p => p.materiale)).toContain(materiale);
  expect(scena.materiali[materiale]).toBeDefined();
  const punti = parti.flatMap(m => Array.from({ length: m.posizioni.length / 3 }, (_, i) => {
    const x = m.posizioni[i * 3] * 100 - centro.x, z = m.posizioni[i * 3 + 2] * 100 - centro.y;
    return [x * Math.cos(r) + z * Math.sin(r), -x * Math.sin(r) + z * Math.cos(r), m.posizioni[i * 3 + 1] * 100];
  }));
  expect(parti.every(m => m.normali.every(Number.isFinite))).toBe(true);
  for (const [asse, misura] of [larghezza, profondita, altezza].entries()) {
    const valori = punti.map(v => v[asse]);
    expect(Math.min(...valori)).toBeCloseTo(asse === 2 ? 0 : -misura / 2, 3);
    expect(Math.max(...valori)).toBeCloseTo(asse === 2 ? misura : misura / 2, 3);
    if (asse < 2) {
      const coordinate = disegno.flatMap(s => s.punti.map(pt => asse === 0 ? pt.x : pt.y));
      expect(Math.max(...coordinate) - Math.min(...coordinate)).toBeCloseTo(misura, 3);
    }
  }
});
