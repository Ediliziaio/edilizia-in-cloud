import { flussiAnnoOrarioFv } from "../../../supabase/functions/_shared/fvSimulazioneEnergetica";
import { profiloOrarioDaCodice } from "../../../supabase/functions/_shared/fvBollette";

import { describe, expect, it } from "vitest";
import { creaDisegnoTetto, disponiModuliAutomaticamente, disponiModuliOttimizzati, leggiDisegnoCommerciale, type DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { esposizioneFalde, faldePerSole, orientaFalda, resaRelativaFalda } from "../../../supabase/functions/_shared/fvSoleTetto";
import { haOmbreDisegnate, ombreDelDisegno } from "../../../supabase/functions/_shared/fvOmbreTetto";
import { resaMappaFv } from "../../../supabase/functions/_shared/fvMappa";

const pesi = Array(12).fill(1 / 12) as number[];
const casa = (azimutFalda2 = 180) => orientaFalda(creaDisegnoTetto("due_falde", 12, 10), "falda-2", azimutFalda2);
const riletto = (p: unknown) => leggiDisegnoCommerciale(JSON.parse(JSON.stringify(p)))!;

describe("da che parte guarda il tetto", () => {
  it("su due falde ne orienti una e l'altra guarda dalla parte opposta", () => {
    expect(casa(135).falde.map((f) => f.azimut)).toEqual([315, 135]);
    expect(riletto(casa(135)).falde.map((f) => f.azimut)).toEqual([315, 135]);
  });
  it("senza direzione non si inventa niente, sul tetto piano non serve", () => {
    const p = creaDisegnoTetto("due_falde");
    expect(esposizioneFalde(p)).toBeNull();
    expect(esposizioneFalde({ ...p, schema3d: { altezza: 8, pendenza: 0 } })).toHaveLength(2);
  });
  it("sud batte est e ovest, che battono nord", () => {
    const r = (a: number, i = 30) => resaRelativaFalda(a, i);
    expect(r(180)).toBeCloseTo(1, 5);
    expect(r(90)).toBeGreaterThan(.75); expect(r(90)).toBeLessThan(.92);
    expect(Math.abs(r(90) - r(270))).toBeLessThan(.02);
    expect(r(0)).toBeGreaterThan(.45); expect(r(0)).toBeLessThan(.72);
    expect(r(0, 0)).toBeGreaterThan(.82); expect(r(0, 0)).toBeLessThan(.93);
  });
});

describe("i pannelli vanno prima sulla falda che rende di più", () => {
  it("in ogni posa automatica", () => {
    for (const p of [disponiModuliAutomaticamente(casa(), 6), disponiModuliOttimizzati(casa(), 6)]) {
      expect(p.pannelli).toHaveLength(6);
      expect(new Set(p.pannelli.map((m) => m.faldaId))).toEqual(new Set(["falda-2"]));
    }
  });
  it("senza direzione, o a parità di sole, resta l'ordine del disegno", () => {
    const ids = (p: DisegnoCommercialeFv) => faldePerSole(p, p.falde).map((f) => f.id);
    expect(ids(creaDisegnoTetto("due_falde"))).toEqual(["falda-1", "falda-2"]);
    expect(ids(casa(90))).toEqual(["falda-1", "falda-2"]);
    expect(ids(casa(180))).toEqual(["falda-2", "falda-1"]);
  });
});

describe("ore di sole per falda senza mappa", () => {
  const sole = [{ faldaId: "falda-1", ore: 1000, pesiMensili: pesi, azimut: 0, inclinazione: 20 }, { faldaId: "falda-2", ore: 1600, pesiMensili: pesi, azimut: 180, inclinazione: 20 }];
  it("conta le falde dove stanno i pannelli", () => {
    const p = { ...disponiModuliAutomaticamente(casa(), 6), soleFalde: sole };
    expect(resaMappaFv(p)?.ore).toBe(1600);
    expect(resaMappaFv(riletto(p))?.ore).toBe(1600);
    expect(resaMappaFv({ ...p, pannelli: [] })?.ore).toBe(1300);
  });
  it("girato o inclinato il tetto, la stima vecchia non vale più", () => {
    const p = { ...casa(), soleFalde: sole };
    expect(resaMappaFv(orientaFalda(p, "falda-2", 90))).toBeNull();
    expect(resaMappaFv({ ...p, schema3d: { altezza: 8, pendenza: 35 } })).toBeNull();
    expect(resaMappaFv(casa())).toBeNull();
  });
});

describe("ombre dal disegno", () => {
  const posato = () => disponiModuliOttimizzati(casa(), 6);
  const palazzo = (azimut: number, altezza = 20, distanza = 6) => ({ ...posato(), vicini: [{ id: "v", tipo: "edificio" as const, azimut, distanza, altezza, larghezza: 25 }] });
  it("niente ostacoli alti, niente perdita", () => {
    expect(haOmbreDisegnate(posato())).toBe(false);
    expect(ombreDelDisegno(posato(), 42)?.perdita).toBe(0);
  });
  it("un palazzo a sud toglie molto, a nord niente", () => {
    const sud = ombreDelDisegno(palazzo(180), 42)!.perdita;
    expect(sud).toBeGreaterThan(.15); expect(sud).toBeLessThanOrEqual(.6);
    expect(ombreDelDisegno(palazzo(0), 42)!.perdita).toBeLessThan(.02);
  });
  it("est e ovest pesano uguale, più lontano e più basso pesa meno", () => {
    const e = ombreDelDisegno(palazzo(90), 42)!.perdita, o = ombreDelDisegno(palazzo(270), 42)!.perdita;
    expect(Math.abs(e - o)).toBeLessThan(.02);
    expect(ombreDelDisegno(palazzo(180, 20, 40), 42)!.perdita).toBeLessThan(ombreDelDisegno(palazzo(180), 42)!.perdita);
    expect(ombreDelDisegno(palazzo(180, 7), 42)!.perdita).toBe(0);
  });
  it("il palazzo segue l'orientamento della casa, non il disegno", () => {
    // Casa girata: i pannelli guardano a est. Il palazzo a est ora è davanti a loro.
    const est = { ...disponiModuliAutomaticamente(casa(90), 6, false, "falda-2"), vicini: palazzo(90).vicini };
    expect(ombreDelDisegno(est, 42)!.perdita).toBeGreaterThan(ombreDelDisegno({ ...est, vicini: palazzo(270).vicini }, 42)!.perdita);
  });
  it("un camino a sud dei pannelli toglie poco, e solo a quelli vicini", () => {
    const p = { ...posato(), distanzaBordo: 0 };
    const basso = Math.max(...p.pannelli.map((m) => m.y)) + 1.722;
    const camino = { id: "c", x: p.pannelli[0].x, y: basso + .35, w: .8, h: .8, tipo: "camino" as const, altezza: 1.5 };
    const r = ombreDelDisegno({ ...p, ostacoli: [camino] }, 42)!;
    expect(r.perdita).toBeGreaterThan(0); expect(r.perdita).toBeLessThan(.12);
    expect(r.perPannello[0].perdita).toBeGreaterThan(r.perPannello.at(-1)!.perdita);
    expect(ombreDelDisegno({ ...p, ostacoli: [{ ...camino, altezza: 0 }] }, 42)!.perdita).toBe(0);
  });
  it("non calcola quando non sa dove guarda il tetto", () => {
    expect(ombreDelDisegno({ ...palazzo(180), falde: creaDisegnoTetto("due_falde", 12, 10).falde }, 42)).toBeNull();
    expect(ombreDelDisegno({ ...palazzo(180), pannelli: [] }, 42)).toBeNull();
  });
  it("si salva e si rilegge; una riga rovinata si salta senza perdere il disegno", () => {
    const p = { ...palazzo(180), ombre: "calcolata" as const, ostacoli: [] as DisegnoCommercialeFv["ostacoli"] };
    expect(riletto(p).vicini).toEqual(p.vicini);
    expect(riletto(p).ombre).toBe("calcolata");
    const rotto = riletto({ ...p, vicini: [{ id: "x", tipo: "albero", azimut: "sud" }, ...p.vicini] });
    expect(rotto.vicini).toEqual(p.vicini);
    expect(rotto.pannelli).toHaveLength(6);
  });
  it("cinquecento pannelli si calcolano in fretta", () => {
    const grande = disponiModuliAutomaticamente(orientaFalda(creaDisegnoTetto("due_falde", 60, 40), "falda-2", 180), 500);
    const t = performance.now();
    ombreDelDisegno({ ...grande, vicini: palazzo(180).vicini }, 42);
    expect(performance.now() - t).toBeLessThan(2500);
  });
});

it("sposta la produzione verso sera sulle falde ovest conservando i kWh di ogni mese", () => {
  const flussi = (azimut: number) => {
    const p = disponiModuliAutomaticamente(casa(azimut), 1);
    const soleFalde = p.falde.map(f => ({ faldaId: f.id, ore: 1500, pesiMensili: pesi, azimut: f.azimut, inclinazione: 20 }));
    const resa = resaMappaFv({ ...p, soleFalde, pannelli: [{ ...p.pannelli[0], faldaId: "falda-2" }] })!;
    return flussiAnnoOrarioFv(7200, 4500, { profilo: profiloOrarioDaCodice("sera"), capacitaAccumulo: 0,
      pesiProduzioneMensili: resa.pesiMensili, profiloSolare: resa.profiloSolare });
  };
  const est = flussi(90), ovest = flussi(270);
  expect(ovest.autoconsumo).toBeGreaterThan(est.autoconsumo);
  for (const f of [est, ovest]) for (const m of f.mensili) expect(m.produzione).toBeCloseTo(600, 6);
});
