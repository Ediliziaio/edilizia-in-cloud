import { it, expect } from "vitest";
import { costruisciScena, limitiDi } from "./scena";
import { formeSimbolo } from "../esporta/simboli";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";

it.each([
  ["scrivania", "rovere_monitor", ["schermo", "grafite", "rovere_chiaro", "inox"]],
  ["scrivania", "scrittoio_cannettato", ["ottone", "legno", "libro_verde", "tessuto_cuscino"]],
  ["sedia", "operativa_rete", ["tessuto", "tessuto_divano", "grafite", "guarnizione", "inox"]],
] as const)("disegna %s %s in pianta e in 3D rispettando rotazione e ingombro", (tipo, modello, materiali) => {
  const misure = modelloArredo(tipo, modello)!.misure!;
  const { larghezza, profondita, altezza } = misure;
  const centro = { x: 230, y: -85 }, rotazione = 37, r = rotazione * Math.PI / 180;
  const scena = costruisciScena({ locali: [], aperture: [], muri: [], elementi: [{ id:"elemento", tipo, modello, centro, rotazione, ...misure }] });
  const pezzi = scena.mesh.filter(x => x.riferimento === "elemento");
  expect(pezzi.map(m => m.materiale)).toEqual(expect.arrayContaining([...materiali]));
  for (const m of pezzi) {
    expect(m.normali.every(Number.isFinite)).toBe(true);
    for (let i=0; i<m.posizioni.length; i+=3) {
      const x = m.posizioni[i]-centro.x/100, z = m.posizioni[i+2]-centro.y/100;
      if (Math.abs(x*Math.cos(r)+z*Math.sin(r)) > larghezza/200+.001 || Math.abs(-x*Math.sin(r)+z*Math.cos(r)) > profondita/200+.001) {
        throw Error("La geometria esce dalla sagoma orientata: "+m.materiale);
      }
    }
  }
  const segni = formeSimbolo(tipo, larghezza, profondita, undefined, modello);
  expect(segni).not.toEqual(formeSimbolo(tipo, larghezza, profondita));
  expect(segni.flatMap(s => s.punti).every(q => Math.abs(q.x) <= larghezza/2+.001 && Math.abs(q.y) <= profondita/2+.001)).toBe(true);
  if (modello === "rovere_monitor") {
    const coperchio = pezzi.find(m=>m.materiale === "rovere_chiaro")!;
    expect(limitiDi([coperchio]).max[1]).toBeCloseTo(altezza/100);
    const display = pezzi.find(m=>m.materiale === "schermo")!;
    expect(limitiDi([display]).min[1]).toBeGreaterThan(altezza/100);
    expect(limitiDi([display]).max[1]).toBeGreaterThan(1.1);
  }
});
