import { describe, expect, it } from "vitest";
import { COLLEZIONE_NOTTE_LIVING } from "../../../../shared/planimetrie/collezioneNotteLiving";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { formeSimbolo } from "../esporta/simboli";
import { CostruttoreMesh } from "./costruttore";
import { costruisciElemento } from "./elementi";

const modelli = Object.entries(COLLEZIONE_NOTTE_LIVING).filter(([tipo]) => tipo !== "letto")
  .flatMap(([tipo, voci]) => voci.map(voce => ({ tipo, ...voce })));

describe("letti, divani e complementi", () => {
  it("offre trenta modelli distinti con quote e impronte specifiche", () => {
    expect(new Set(modelli.map(m => m.id)).size).toBe(30);
    for (const gruppo of [modelli.filter(m => m.tipo.startsWith("letto")), modelli.filter(m => m.tipo === "divano")]) {
      const sagome = gruppo.map(m => JSON.stringify(formeSimbolo(m.tipo, 100, 100, undefined, m.id).map(f => f.punti)));
      expect(new Set(sagome).size).toBe(10);
    }
  });

  it.each(modelli)("$id mantiene entro l'ingombro pavimento, simbolo e geometria ruotata", m => {
    const { larghezza, profondita, altezza } = m.misure!;
    expect(modelloArredo(m.tipo, m.id)?.misure).toEqual(m.misure);
    const forme = formeSimbolo(m.tipo, larghezza, profondita, undefined, m.id);
    expect(forme.length).toBeGreaterThan(1);
    expect(forme.flatMap(f => f.punti).every(p => Math.abs(p.x) <= larghezza / 2 + .05 && Math.abs(p.y) <= profondita / 2 + .05)).toBe(true);
    const mesh = new Map<string, CostruttoreMesh>();
    const rot = .61, cx = 4.2, cz = -2.8;
    costruisciElemento(m.tipo, { x: cx, z: cz }, rot, { l: larghezza / 100, p: profondita / 100, h: altezza / 100, modello: m.id }, mat => {
      if (!mesh.has(mat)) mesh.set(mat, new CostruttoreMesh());
      return mesh.get(mat)!;
    });
    expect(mesh.size).toBeGreaterThan(1);
    const altezzaMassima = m.tipo.startsWith("letto") ? 100 : altezza;
    let cima = 0;
    for (const rete of mesh.values()) {
      expect(rete.indici.length).toBeGreaterThan(0);
      for (let i = 0; i < rete.posizioni.length; i += 3) {
        const x = rete.posizioni[i] - cx, y = rete.posizioni[i + 1], z = rete.posizioni[i + 2] - cz;
        if (!Number.isFinite(x + y + z) || Math.abs(x * Math.cos(rot) + z * Math.sin(rot)) > larghezza / 200 + .0021
          || Math.abs(-x * Math.sin(rot) + z * Math.cos(rot)) > profondita / 200 + .0021 || y < -.0001 || y > altezzaMassima / 100 + .0021) {
          throw new Error(m.id + " fuori ingombro " + JSON.stringify({ x, y, z }));
        }
        cima = Math.max(cima, y);
      }
    }
    expect(cima).toBeCloseTo(altezzaMassima / 100, 2);
  });
});
