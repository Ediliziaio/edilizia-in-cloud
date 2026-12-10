import { describe, expect, it } from "vitest";
import { formeSimbolo, simboloElemento } from "@/lib/planimetrie/esporta/simboli";
import type { ElementoVista } from "@/lib/planimetrie/esporta/tipi";

const modelli = [
  { id: "passat_variant", larghezza: 209, lunghezza: 491.7, corpo: 184.9 },
  { id: "volvo_v60", larghezza: 204, lunghezza: 477.8, corpo: 185 },
  { id: "volvo_v90", larghezza: 201.9, lunghezza: 494.5, corpo: 187.9 },
  { id: "volvo_ex30", larghezza: 203.2, lunghezza: 423.3, corpo: 183.8 },
  { id: "volvo_xc90", larghezza: 214, lunghezza: 495.3, corpo: 192.3 },
  { id: "fiat_500e", larghezza: 190, lunghezza: 363.2, corpo: 168.3 },
  { id: "highland", larghezza: 208.9, lunghezza: 472, corpo: 185 },
  { id: "model_y", larghezza: 212.9, lunghezza: 479, corpo: 192 },
];

describe("Disegno delle auto di catalogo nelle tavole", () => {
  it.each(modelli)("$id ha scocca, specchi e lunghezza in scala ed è simmetrica", ({ id, larghezza, lunghezza, corpo }) => {
    const forme = formeSimbolo("auto", larghezza, lunghezza, undefined, id);
    const punti = forme.flatMap(f => f.punti);
    expect(Math.max(...forme[0].punti.map(p => p.x)) * 2).toBeCloseTo(corpo);
    expect(Math.max(...punti.map(p => p.x)) * 2).toBeCloseTo(larghezza);
    expect(Math.max(...punti.map(p => p.y))).toBeCloseTo(lunghezza / 2);
    expect(Math.min(...punti.map(p => p.y))).toBeCloseTo(-lunghezza / 2);
    const chiave = (x: number, y: number) => [Math.round(x * 1000), Math.round(y * 1000)].join(",");
    const contorno = new Set(punti.map(p => chiave(p.x,p.y)));
    expect(punti.every(p => contorno.has(chiave(-p.x,p.y)))).toBe(true);
    const specchi = forme.filter(f => f.punti.some(p => Math.abs(p.x) > corpo / 2 + 1e-8));
    expect(specchi).toHaveLength(2);
    expect(specchi.every(f => f.punti.every(p => p.y < 0))).toBe(true);
  });

  it("mantiene diversi scocca, vetri e fanali anche a parità di ingombro", () => {
    const forme = modelli.map(m => formeSimbolo("auto", 190, 460, undefined, m.id));
    for (const seleziona of [(tipo: typeof forme[number]) => tipo[0].punti,
      (tipo: typeof forme[number]) => tipo[1].punti,
      (tipo: typeof forme[number]) => tipo.filter(f => f.riempimento === "#C98D88")]) {
      expect(new Set(forme.map(tipo => JSON.stringify(seleziona(tipo)))).size).toBe(modelli.length);
    }
  });

  it.each(modelli)("la geometria $id raggiunge la stampa dopo spostamento e rotazione", ({ id, larghezza, lunghezza }) => {
    const auto: ElementoVista = { id: "a", tipo: "auto", modello: id, larghezza, profondita: lunghezza,
      rotazione: 90, posizione: { x: 345, y: 280 }, trattiSimbolo: [[{ x: .1, y: -.3 }, { x: -.5, y: .4 }]] };
    const simbolo = simboloElemento(auto, "tecnico");
    const forme = formeSimbolo("auto", larghezza, lunghezza, undefined, id);
    expect(simbolo).toHaveLength(forme.length);
    expect(simbolo[0]).toMatchObject({ tipo: "poligono", chiuso: true });
    if (simbolo[0].tipo !== "poligono") throw new Error("Manca la carrozzeria");
    expect(simbolo[0].punti[0].x).toBeCloseTo(345 + lunghezza / 2);
    expect(simbolo[0].punti[0].y).toBeCloseTo(280);
  });
});
