import { expect, it } from "vitest";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { formeSimbolo } from "../esporta/simboli";
import { costruisciScena } from "./scena";

it.each(["stelo_paralume", "arco_metallo"])("il modello %s ruota con la sagoma 2D e conserva il colore del diffusore", modello => {
  const tipo = "lampada_piantana";
  const { larghezza, profondita, altezza } = modelloArredo(tipo, modello)!.misure!;
  const tinta = "#488f7a";
  const superficie = modello === "stelo_paralume" ? "tessuto" : "laccato";
  const sagoma = formeSimbolo(tipo, larghezza, profondita, undefined, modello).flatMap(f => f.punti);
  expect(Math.min(...sagoma.map(p => p.x))).toBeCloseTo(-larghezza / 2);
  expect(Math.max(...sagoma.map(p => p.x))).toBeCloseTo(larghezza / 2);
  for (const rotazione of [0, 35, 90, 180]) {
    const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{
      id: "luce", centro: { x: -60, y: 80 }, tipo, modello, rotazione, larghezza, profondita, altezza, colore: tinta,
    }] });
    const angolo = rotazione * Math.PI / 180;
    const c = Math.cos(angolo), s = Math.sin(angolo);
    const locali = scena.mesh.flatMap(m => Array.from({ length: m.posizioni.length / 3 }, (_, i) => {
      const x = m.posizioni[i * 3] + .60, z = m.posizioni[i * 3 + 2] - .80;
      return { x: x * c + z * s, z: -x * s + z * c };
    }));
    expect(Math.max(...locali.map(v => v.x))).toBeCloseTo(larghezza / 200);
    expect(Math.min(...locali.map(v => v.x))).toBeCloseTo(-larghezza / 200);
    expect(Math.max(...locali.map(v => v.z))).toBeCloseTo(profondita / 200);
    expect(scena.limiti.max[1]).toBeCloseTo(altezza / 100);
    expect(scena.limiti.min[1]).toBeCloseTo(0);
    expect(scena.materiali[`arredo:${superficie}:${tinta}`].colore).toBe(tinta);
    expect(scena.materiali.luce_calda.emissione?.intensita).toBeGreaterThan(0);
  }
});

it("in pianta la calotta ad arco si trova all'estremo opposto alla base e il paralume a stelo presenta le pieghe", () => {
  const [base, , testa] = formeSimbolo("lampada_piantana", 168, 42, undefined, "arco_metallo");
  expect(base.punti.every(p => p.x < 0)).toBe(true);
  expect(testa.punti.every(p => p.x > 0)).toBe(true);
  const stelo = formeSimbolo("lampada_piantana", 44, 44, undefined, "stelo_paralume");
  expect(stelo.filter(f => !f.chiuso)).toHaveLength(16);
  expect(formeSimbolo("lampada_piantana", 35, 35)).toHaveLength(3);
});
