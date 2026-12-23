/**
 * Il margine dei cantieri nell'Economico (23/12/2026): la regola di Commesse, una lettura sola.
 * Prima il riquadro in cima contava i soli costi registrati sui cantieri aperti (ricavo intero,
 * costi a metà) e il pannello più sotto ne scriveva un altro sulle ultime duecento commesse.
 */
import { describe, expect, it } from "vitest";
import type { OrdineMarginalitaRow } from "@/lib/commesse/scostamenti";
import { marginiCantieri } from "@/lib/cruscotto/marginiCantieri";
import { margineCantieriAFine } from "@/lib/orders/summaryIndicators";

const riga = (id: string, ricavo: number, costi: number, altro: Partial<OrdineMarginalitaRow> = {}): OrdineMarginalitaRow => ({
  id, order_code: id.toUpperCase(), description: null, cliente_nome: null, preventivo_contratto: ricavo, preventivo_totale: ricavo,
  variazioni_approvate: 0, costo_acquisti: 0, costo_errori: 0, consuntivo: costi, margine: ricavo - costi,
  margine_perc: ricavo ? ((ricavo - costi) / ricavo) * 100 : 0, ...altro,
});
const righe = [
  riga("finita", 1000, 900),            // 10%
  riga("persa", 1000, 1300),            // −30%, finita
  riga("finita-vuota", 5000, 0),        // finita senza costi: non è il 100%
  riga("aperta", 2000, 200),            // con il previsto: costerà 1.400 → 30%
  riga("aperta-cieca", 1000, 100),      // senza previsto: 90% finora, non è il margine
  riga("aperta-nuda", 1000, 0),         // nessun costo
  riga("vecchia", 1000, 980),           // aperta da due anni: 2% finora
  riga("zero", 0, 50),                  // senza valore non c'è un margine
];
const dati = {
  righe,
  anno: new Set(["finita", "persa", "finita-vuota", "aperta", "aperta-cieca", "aperta-nuda", "zero"]),
  aperti: new Set(["aperta", "aperta-cieca", "aperta-nuda", "vecchia", "zero"]),
  finite: new Set(["finita", "persa", "finita-vuota"]),
  previsti: new Map([["aperta", { costo: 1400, parziale: false }], ["aperta-cieca", { costo: 300, parziale: true }]]),
  soglia: 15,
};

describe("margine dei cantieri", () => {
  const m = marginiCantieri(dati);

  it("il numero è quello di Commesse: a fine lavori, sulle commesse dell'anno", () => {
    const commesse = margineCantieriAFine(righe as never, dati.anno, dati.previsti, dati.finite);
    expect(m.percento).toBeCloseTo(commesse.percentage!, 6);
    expect(m.percento).toBeCloseTo(((4000 - 3600) / 4000) * 100, 6);
    expect(m.contate).toBe(3);
    expect(m.conValore).toBe(6);
  });

  it("dal peggiore, dicendo se il conto è finito, previsto o solo «finora»", () => {
    expect(m.elenco.map((r) => [r.id, Math.round(r.percento), r.conto])).toEqual([
      ["persa", -30, "finito"],
      ["finita", 10, "finito"],
      ["aperta", 30, "previsto"],
      ["aperta-cieca", 90, "finora"],
    ]);
    expect(m.elenco[0]).toMatchObject({ nome: "PERSA", margine: -300 });
  });

  it("le fasce contano le stesse commesse del numero", () => {
    expect(m.fasce).toEqual({ perdita: 1, basso: 0, medio: 1, buono: 1 });
  });

  it("sotto il minimo: solo i cantieri aperti, anche vecchi, dal peggiore", () => {
    expect(m.sottoSoglia).toEqual([{ nome: "VECCHIA", percento: expect.closeTo(2, 6) }]);
    expect(marginiCantieri({ ...dati, soglia: 0 }).sottoSoglia).toEqual([]);
  });

  it("aperti senza un costo registrato: da completare, senza contare quelli senza valore", () => {
    expect(m.senzaCosti).toBe(1);
  });

  it("senza niente da calcolare non inventa uno zero", () => {
    const vuoto = marginiCantieri({ ...dati, righe: [riga("aperta-nuda", 1000, 0)] });
    expect(vuoto).toMatchObject({ percento: null, contate: 0, conValore: 1, elenco: [] });
  });
});
