/**
 * Una porta si apre dalla stessa parte ovunque (22/12/2026).
 *
 * L'editor scambiava sinistra e destra leggendo e salvando il documento, ma il suo disegno teneva già conto
 * della y capovolta: ogni porta si vedeva al contrario rispetto a scheda, PDF e pianta letta dalla foto.
 * Qui la stessa porta passa da tutti i disegni, in ogni verso e su pareti in ogni direzione.
 */
import { describe, expect, it } from "vitest";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import { aPlanimetria, daPlanimetria, piantaVuota, type Muro, type Pianta } from "@/components/planimetrie/editor/adattatore";
import { aggiungiApertura, aggiungiStanza, versoNaturale } from "@/components/planimetrie/editor/comandi";
import { simboloPorta } from "@/components/planimetrie/editor/disegno";
import { vistaDaPlanimetria } from "@/lib/planimetrie/esporta/adattatore";
import { simboloApertura } from "@/lib/planimetrie/esporta/scena";
import type { Planimetria, Verso } from "../../../shared/planimetrie/modello.ts";

const PARETI = { "da sinistra a destra": [[100, 100], [500, 100]], "da destra a sinistra": [[500, 100], [100, 100]],
  "dal basso in alto": [[100, 100], [100, 500]], "dall'alto in basso": [[100, 500], [100, 100]], "in diagonale": [[100, 100], [400, 500]] } as const;

function conPorta(parete: keyof typeof PARETI, verso: Verso | undefined): Planimetria {
  const d = piantaCollaudoConVariante(), l = d.livelli[0];
  const [[x1, y1], [x2, y2]] = PARETI[parete];
  const muro = { ...l.fatto.muri[0], id: "m", p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, spessore: 10 };
  l.proposte = [];
  l.fatto = { ...l.fatto, muri: [muro], locali: [], elementi: [], aperture: [{ ...l.fatto.aperture[0], id: "p", muroId: "m", tipo: "porta", offset: 60, larghezza: 80, manovra: "battente", verso } as never] };
  return d;
}
/** Dalla cerniera alla punta dell'anta aperta, con y verso il basso. */
const vettore = (a: { x: number; y: number }, b: { x: number; y: number }) => [Math.round(b.x - a.x) + 0, Math.round(b.y - a.y) + 0];

function nellEditor(d: Planimetria) {
  const p = daPlanimetria(d, "pt", null), a = p.aperture[0];
  return vettore(...simboloPorta(a, p.muri[0]).anta);
}
function nellaTavola(d: Planimetria) {
  const v = vistaDaPlanimetria(d, { modo: "fatto" });
  const segni = simboloApertura(v.aperture[0], v.muri[0], false).filter(s => s.tipo === "poligono" && !s.chiuso && s.punti.length === 2);
  const anta = segni.at(-1) as Extract<(typeof segni)[number], { tipo: "poligono" }>;
  return vettore(anta.punti[0], anta.punti[1]);
}
/** La definizione del modello: a sinistra di chi va da p1 a p2, nel piano con y verso l'alto. */
function attesa(parete: keyof typeof PARETI, lato: "sinistra" | "destra") {
  const [[x1, y1], [x2, y2]] = PARETI[parete], l = Math.hypot(x2 - x1, y2 - y1), s = lato === "sinistra" ? 1 : -1;
  const n = { x: -(y2 - y1) / l * s, y: (x2 - x1) / l * s };
  return [Math.round(n.x * 80) + 0, Math.round(-n.y * 80) + 0];
}

describe("il verso di una porta", () => {
  for (const parete of Object.keys(PARETI) as (keyof typeof PARETI)[]) {
    for (const cardine of ["p1", "p2"] as const) for (const lato of ["sinistra", "destra"] as const) {
      it(`è lo stesso nell'editor e nelle tavole: parete ${parete}, cerniera ${cardine}, ${lato}`, () => {
        const d = conPorta(parete, { cardine, lato });
        expect(nellaTavola(d)).toEqual(attesa(parete, lato));
        expect(nellEditor(d)).toEqual(attesa(parete, lato));
        // Aprire e salvare senza toccare niente non cambia il documento.
        const p = daPlanimetria(d, "pt", null);
        expect(aPlanimetria(p, d, "pt", null, p).livelli[0].fatto.aperture[0].verso).toEqual({ cardine, lato });
      });
    }
  }

  it("una porta senza verso scritto si vede uguale e resta senza", () => {
    const d = conPorta("da sinistra a destra", undefined);
    expect(nellEditor(d)).toEqual(nellaTavola(d));
    const p = daPlanimetria(d, "pt", null);
    expect(aPlanimetria(p, d, "pt", null, p).livelli[0].fatto.aperture[0].verso).toBeUndefined();
  });
});

describe("una porta nuova si apre dalla parte giusta", () => {
  const rett = (x: number, y: number, l: number, h: number) => [{ x, y }, { x: x + l, y }, { x: x + l, y: y + h }, { x, y: y + h }];
  // Corridoio in alto, camera sotto: la parete in comune è a y = 150.
  const casa = (): Pianta => {
    const p = aggiungiStanza(piantaVuota(), rett(0, 0, 600, 150), { nome: "Corridoio", destinazione: "corridoio" }).pianta;
    return aggiungiStanza(p, rett(0, 150, 600, 400), { nome: "Camera", destinazione: "camera" }).pianta;
  };
  const parete = (p: Pianta, prova: (m: Muro) => boolean) => p.muri.find(prova)!;
  const punta = (p: Pianta, m: Muro, t: number) => {
    const r = aggiungiApertura(p, m.id, "porta", t), a = r.pianta.aperture.at(-1)!;
    return { a, anta: simboloPorta(a, m).anta };
  };
  const orizzontale = (y: number) => (m: Muro) => Math.abs(m.p1.y - y) < 1 && Math.abs(m.p2.y - y) < 1;

  it("nella camera e non nel corridoio", () => {
    const p = casa(), { anta } = punta(p, parete(p, orizzontale(150)), 300);
    expect(anta[1].y).toBeGreaterThan(200);
  });

  it("dentro casa e non all'aperto, su ogni lato dell'edificio", () => {
    const p = casa();
    for (const m of p.muri.filter(m => !orizzontale(150)(m))) {
      const { anta } = punta(p, m, Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) / 2);
      expect(anta[1].x, m.id).toBeGreaterThan(0); expect(anta[1].x, m.id).toBeLessThan(600);
      expect(anta[1].y, m.id).toBeGreaterThan(0); expect(anta[1].y, m.id).toBeLessThan(550);
    }
  });

  it("con la cerniera verso l'angolo vicino: l'anta aperta sta contro la parete", () => {
    const p = casa(), m = parete(p, orizzontale(150));
    const x = (t: number) => punta(p, m, m.p1.x < m.p2.x ? t : 600 - t).anta[0].x;
    expect(x(90)).toBeCloseTo(50); // vicino all'angolo di sinistra: cerniera a sinistra del vano (50–130)
    expect(x(510)).toBeCloseTo(550); // vicino a quello di destra: cerniera a destra (470–550)
  });

  it("senza stanze attorno resta il verso di sempre", () => {
    const muro = { ...parete(casa(), orizzontale(150)) };
    expect(versoNaturale(piantaVuota(), muro, 200)).toEqual({ cerniera: "inizio", lato: "sinistra" });
  });
});
