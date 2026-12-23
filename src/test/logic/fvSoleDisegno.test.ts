import { describe, expect, it } from "vitest";
import { leggiDisegnoCommerciale, type DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { applicaOmbre, chiaveSole, conSoleCalcolato, faldeDaStimare, oreProvvisorie, senzaSoleCalcolato } from "@/lib/fotovoltaico/soleDisegno";
import { righeFissaggio, materialiFissaggio, UID_FISSAGGI } from "@/lib/fotovoltaico/fissaggiTetto";

const rettangolo = (y: number) => [{ x: 0, y }, { x: 10, y }, { x: 10, y: y + 5 }, { x: 0, y: y + 5 }];
const piano = (n?: number, s?: number): DisegnoCommercialeFv => ({
  modalita: "disegno_commerciale", versione: 1, distanzaBordo: .3, spazioModuli: .03, modulo: { corto: 1.13, lungo: 1.8, stimato: true },
  schema3d: { altezza: 6, pendenza: 30 }, ostacoli: [],
  falde: [{ id: "f1", nome: "Falda 1", punti: rettangolo(0), ...(n === undefined ? {} : { azimut: n }) }, { id: "f2", nome: "Falda 2", punti: rettangolo(5), ...(s === undefined ? {} : { azimut: s }) }],
  pannelli: [0, 1, 2].map((i) => ({ id: `m${i}`, faldaId: "f2", x: 1 + i * 1.2, y: 6, orizzontale: false })),
} as DisegnoCommercialeFv);

describe("Il disegno e i conti del sole", () => {
  it("senza direzione un preventivo di prima tiene i suoi numeri", () => {
    expect(faldeDaStimare(piano())).toEqual([]);
    expect(chiaveSole(piano())).toBe("");
    expect(oreProvvisorie(piano(), { ore_sole_annue: 1300 }, 42)).toBe(1300);
  });
  it("un tetto a nord rende meno, a sud resta come prima", () => {
    const sud = oreProvvisorie(piano(0, 180), { ore_sole_annue: 1300 }, 42)!;
    const nord = oreProvvisorie(piano(180, 0), { ore_sole_annue: 1300 }, 42)!;
    expect(sud).toBeGreaterThan(1270);
    expect(nord).toBeLessThan(sud * .75);
  });
  it("le ore scritte a mano non si toccano", () => {
    expect(oreProvvisorie(piano(180, 0), { ore_sole_annue: 1300, fonte_dati_tetto: "manuale" }, 42)).toBe(1300);
  });
  it("la stima per falda torna solo sullo stesso tetto e si toglie con le ore a mano", () => {
    const stimato = { ...piano(0, 180), soleFalde: [{ faldaId: "falda-1", ore: 900 }, { faldaId: "falda-2", ore: 1400 }].map((f) => ({ ...f, pesiMensili: [] as number[], azimut: 0, inclinazione: 20 })) } satisfies DisegnoCommercialeFv;
    expect(conSoleCalcolato(piano(0, 180), stimato).soleFalde).toBe(stimato.soleFalde);
    expect(conSoleCalcolato(piano(90, 270), stimato).soleFalde).toBeUndefined();
    expect(senzaSoleCalcolato(stimato).soleFalde).toBeUndefined();
  });
  it("un palazzo a sud toglie energia; tolto il palazzo la perdita torna a zero", () => {
    const palazzo = { id: "vicino-1", tipo: "edificio" as const, azimut: 180, distanza: 5, altezza: 25, larghezza: 30 };
    const con = applicaOmbre({ ...piano(0, 180), vicini: [palazzo] }, 0, 42);
    expect(con.perdita).toBeGreaterThan(.1);
    expect(con.piano.ombre).toBe("calcolata");
    expect(applicaOmbre({ ...con.piano, vicini: [] }, con.perdita, 42).perdita).toBe(0);
    expect(applicaOmbre({ ...con.piano, ombre: "manuale" }, .07, 42).perdita).toBe(.07);
  });
  it("i dati delle schede restano nel disegno, quelli impossibili no", () => {
    const letto = leggiDisegnoCommerciale({ ...piano(0, 180), elettrico: { inverterId: "i1", pannelloId: "p1", vMaxDc: 1000, nMppt: 99 } });
    expect(letto?.elettrico).toEqual({ inverterId: "i1", pannelloId: "p1", vMaxDc: 1000 });
    expect(leggiDisegnoCommerciale({ ...piano(), elettrico: "x" })?.elettrico).toBeUndefined();
  });
  it("i materiali diventano righe riconoscibili, a prezzo zero dichiarato", () => {
    const righe = righeFissaggio(materialiFissaggio(piano(0, 180)));
    expect(righe.length).toBeGreaterThan(2);
    expect(righe.every((r) => r.uid!.startsWith(UID_FISSAGGI) && r.prezzo_vendita === 0 && r.quantita > 0 && r.listino_id === null)).toBe(true);
  });
});
