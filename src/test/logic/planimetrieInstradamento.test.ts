import { describe, expect, it } from "vitest";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import { instradatore, type CasaDaAttraversare } from "../../../shared/planimetrie/instradamento.ts";
import { chiaveTratto, percorsiImpianti, puntiPercorso } from "../../../shared/planimetrie/impianti.ts";
import { circuitiRadianti } from "../../../shared/planimetrie/circuitiRadianti.ts";
import { predisponiImpianti } from "../../../shared/planimetrie/predisponiImpianti.ts";
import { distanza, distanzaPuntoSegmento, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { eAmbienteInterno, type Planimetria, type Punto, type StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { daStatoPianta } from "@/lib/planimetrie/tred/adattatore";
import { meshImpianti } from "@/lib/planimetrie/tred/impianti3d";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanza } from "@/components/planimetrie/editor/comandi";
import { piantaCollaudo } from "../fixtures/piantaCollaudo";

const muro = (x1: number, y1: number, x2: number, y2: number, vani?: [number, number][], spessore = 10) =>
  ({ p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, spessore, vani });
const cm = (punti: Punto[]) => punti.slice(1).reduce((t, p, i) => t + distanza(punti[i], p), 0);
const intero = (casa: CasaDaAttraversare, da: Punto, a: Punto, bucare?: number) => [da, ...instradatore(casa, bucare)(da, a), a];
const aSquadra = (punti: Punto[]) => punti.slice(1).every((p, i) => Math.abs(p.x - punti[i].x) < .01 || Math.abs(p.y - punti[i].y) < .01);

/** Quanti centimetri del percorso stanno fuori dalle stanze e dai muri che le chiudono. */
function fuori(punti: Punto[], stato: Pick<StatoPianta, "locali" | "muri">) {
  let totale = 0;
  punti.slice(1).forEach((b, i) => {
    const a = punti[i], l = distanza(a, b);
    for (let t = 1; t < l; t += 2) {
      const p = { x: a.x + (b.x - a.x) * t / l, y: a.y + (b.y - a.y) * t / l };
      const dentro = stato.locali.some(x => eAmbienteInterno(x) && puntoNelPoligono(p, x.contorno))
        || stato.muri.some(m => m.stato !== "da_demolire" && distanzaPuntoSegmento(p, m.p1, m.p2) <= m.spessore / 2 + 1);
      if (!dentro) totale += 2;
    }
  });
  return totale;
}

// Casa a L: il quadrante in alto a destra è giardino.
const casaL: CasaDaAttraversare = {
  stanze: [{ contorno: [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 300 }, { x: 0, y: 300 }] },
    { contorno: [{ x: 0, y: 310 }, { x: 300, y: 310 }, { x: 300, y: 800 }, { x: 0, y: 800 }] }],
  muri: [muro(0, 305, 300, 305, [[100, 180]]), muro(300, 305, 800, 305), muro(305, 305, 305, 805), muro(805, 0, 805, 305),
    muro(-5, -5, -5, 805), muro(-5, -5, 805, -5), muro(-5, 805, 305, 805)],
};

describe("dove passa una linea", () => {
  it("in una stanza sola fa un angolo, con gli stessi metri di prima", () => {
    const stanza: CasaDaAttraversare = { muri: [], stanze: [{ contorno: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] }] };
    const p = intero(stanza, { x: 10, y: 20 }, { x: 300, y: 200 });
    expect(p).toHaveLength(3);
    expect(cm(p)).toBe(290 + 180);
    expect(intero(stanza, { x: 10, y: 20 }, { x: 300, y: 20 })).toHaveLength(2);
    expect(instradatore({ muri: [], stanze: [] })({ x: 0, y: 0 }, { x: 30, y: 20 })).toEqual([{ x: 30, y: 0 }]);
  });

  it("in una casa a L non passa dal giardino e non si allunga", () => {
    for (const [da, a] of [[{ x: 780, y: 280 }, { x: 280, y: 780 }], [{ x: 280, y: 780 }, { x: 780, y: 280 }], [{ x: 790, y: 150 }, { x: 150, y: 790 }]]) {
      const p = intero(casaL, da, a);
      expect(aSquadra(p)).toBe(true);
      expect(p.every(q => q.x <= 305 || q.y <= 305), JSON.stringify(p)).toBe(true);
      expect(cm(p)).toBeCloseTo(Math.abs(da.x - a.x) + Math.abs(da.y - a.y), 6);
    }
  });

  it("in una casa a U fa il giro da dentro, più lungo davvero", () => {
    const casa: CasaDaAttraversare = {
      stanze: [{ contorno: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 600 }, { x: 600, y: 600 }, { x: 600, y: 200 }, { x: 300, y: 200 }, { x: 300, y: 600 }, { x: 0, y: 600 }] }],
      muri: [muro(305, 205, 305, 605), muro(595, 205, 595, 605), muro(305, 205, 595, 205), muro(-5, -5, 905, -5), muro(-5, -5, -5, 605), muro(905, -5, 905, 605), muro(-5, 605, 305, 605), muro(595, 605, 905, 605)],
    };
    const p = intero(casa, { x: 280, y: 580 }, { x: 620, y: 580 });
    expect(aSquadra(p)).toBe(true);
    expect(cm(p)).toBeGreaterThan(340 + 2 * 380);
    expect(cm(p)).toBeLessThan(340 + 2 * 420);
  });

  it("esce all'aperto solo per raggiungere chi sta fuori, e per il tratto più corto", () => {
    const p = intero(casaL, { x: 100, y: 700 }, { x: 700, y: 340 }); // un'unità esterna in giardino, vicino alla parete
    const fuoriCasa = cm(p.filter((q, i) => q.y > 305 && q.x > 305 || (p[i + 1] && p[i + 1].y > 310 && p[i + 1].x > 310)));
    expect(fuoriCasa).toBeLessThan(120);
  });

  it("a parità di metri buca meno muri; per i tubi nel massetto passa dalla porta anche se è più lunga", () => {
    const stanze = [{ contorno: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 600 }, { x: 0, y: 600 }] }, { contorno: [{ x: 410, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 600 }, { x: 410, y: 600 }] }];
    const casa = { stanze, muri: [muro(405, 0, 405, 600, [[200, 280]])] };
    const da = { x: 200, y: 100 }, a = { x: 600, y: 100 };
    expect(intero(casa, da, a)).toEqual([da, a]);
    const tubo = intero(casa, da, a, 400), attraversa = tubo.slice(1).findIndex((p, i) => (tubo[i].x < 405) !== (p.x < 405));
    expect(aSquadra(tubo)).toBe(true);
    expect(tubo[attraversa].y).toBeGreaterThanOrEqual(200);
    expect(tubo[attraversa].y).toBeLessThanOrEqual(280);
    // se il giro costa più del foro, si buca
    expect(intero(casa, da, a, 100)).toEqual([da, a]);
  });

  it("in una casa disegnata di sbieco segue le sue pareti", () => {
    const gira = (p: Punto) => ({ x: p.x * Math.cos(.5) - p.y * Math.sin(.5), y: p.x * Math.sin(.5) + p.y * Math.cos(.5) });
    const casa = { stanze: casaL.stanze.map(s => ({ contorno: s.contorno.map(gira) })), muri: casaL.muri.map(m => ({ ...m, p1: gira(m.p1), p2: gira(m.p2) })) };
    const da = gira({ x: 780, y: 280 }), a = gira({ x: 280, y: 780 }), p = intero(casa, da, a);
    expect(cm(p)).toBeCloseTo(1000, 0);
    const lati = p.slice(1).map((q, i) => Math.atan2(q.y - p[i].y, q.x - p[i].x) - .5);
    for (const g of lati) expect(Math.abs(Math.sin(2 * g))).toBeLessThan(.001);
  });
});

/** Appartamento a L disegnato nell'editor: in alto a destra non c'è casa. */
function appartamentoL(): StatoPianta {
  let p = piantaVuota();
  for (const [nome, destinazione, x, y, l, h] of [["Soggiorno", "soggiorno", 0, 400, 500, 400], ["Cucina", "cucina", 500, 400, 350, 400],
    ["Ingresso", "ingresso", 0, 0, 300, 400], ["Bagno", "bagno", 850, 400, 200, 400]] as const) {
    p = aggiungiStanza(p, [{ x, y }, { x: x + l, y }, { x: x + l, y: y + h }, { x, y: y + h }], { nome, destinazione }).pianta;
  }
  return aPlanimetria(p).livelli[0].fatto;
}

describe("gli impianti proposti restano dentro casa", () => {
  const casi: [string, StatoPianta][] = [
    ["trilocale", (trilocale as unknown as Planimetria).livelli[0].fatto],
    ["pianta di collaudo", piantaCollaudo().livelli[0].fatto],
    ["appartamento a L", appartamentoL()],
  ];
  it.each(casi)("%s: linee, serpentine e collegamenti", (_nome, base) => {
    const { stato } = predisponiImpianti(structuredClone(base));
    const { percorsi } = percorsiImpianti(stato);
    expect(percorsi.length).toBeGreaterThan(10);
    const inCasa = new Set(stato.elementi.filter(e => stato.locali.some(l => eAmbienteInterno(l) && puntoNelPoligono(e.posizione, l.contorno))).map(e => e.id));
    for (const p of percorsi) {
      const punti = puntiPercorso(p);
      expect(aSquadra(punti), chiaveTratto(p)).toBe(true);
      if (inCasa.has(p.daId) && inCasa.has(p.aId)) expect(fuori(punti, stato), `${chiaveTratto(p)} ${JSON.stringify(punti)}`).toBeLessThan(6);
    }
    const circuiti = circuitiRadianti(stato);
    expect(circuiti.length).toBeGreaterThan(0);
    for (const c of circuiti) for (const tubo of [c.mandata, c.ritorno]) {
      expect(aSquadra(tubo), c.localeNome).toBe(true);
      expect(fuori(tubo, stato), c.localeNome).toBeLessThan(6);
    }
  });

  it("nell'appartamento a L l'angolo solo di prima finiva davvero in giardino", () => {
    const { stato } = predisponiImpianti(appartamentoL());
    const prima = percorsiImpianti(stato).percorsi.map(({ svolte: _svolte, ...p }) => fuori(puntiPercorso(p), stato));
    expect(Math.max(...prima)).toBeGreaterThan(50);
  });

  it.each(casi)("%s: il 3D passa dove passa il 2D", (_nome, base) => {
    const { stato } = predisponiImpianti(structuredClone(base));
    const metri = new Map<string, number>();
    for (const p of percorsiImpianti(stato).percorsi) metri.set(p.linea, (metri.get(p.linea) ?? 0) + p.lunghezzaCm);
    for (const l of meshImpianti(daStatoPianta(stato)).impianti) {
      if (l.linea !== "radiante") expect(l.metri, l.linea).toBeCloseTo(metri.get(l.linea)! / 100 * 1.1, 0);
    }
  });
});
