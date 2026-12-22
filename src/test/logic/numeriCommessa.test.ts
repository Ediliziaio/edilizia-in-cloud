import { describe, expect, it } from "vitest";
import { numeriCommessa, subappaltiNonMaturati } from "@/lib/orders/numeriCommessa";

const base = { ricavo: 120_689.89, costoPrevistoLavorazioni: 80_000, lavorazioniSenzaPrevisto: 0, provvigioni: 5_000, costiReali: 85_533, margineReale: 35_156.89 };

describe("numeri della commessa: previsto e reale", () => {
  it("il previsto è lavorazioni più provvigioni, il reale arriva com'è dal conto della commessa", () => {
    const n = numeriCommessa(base);
    expect(n.previsto).toMatchObject({ costo: 85_000, margine: 35_689.89 });
    expect(n.previsto?.marginePct).toBeCloseTo(29.57, 2);
    expect(n.reale.costi).toBe(85_533);
    expect(n.reale.margine).toBe(35_156.89);
    expect(n.reale.marginePct).toBeCloseTo(29.13, 2);
    expect(n.scostamento).toBe(533);
  });

  it("senza costo previsto delle lavorazioni non c'è un previsto da confrontare (le sole provvigioni non bastano)", () => {
    const n = numeriCommessa({ ...base, costoPrevistoLavorazioni: 0 });
    expect(n.previsto).toBeNull();
    expect(n.scostamento).toBeNull();
    expect(n.aFinire).toBeNull();
  });

  it("dice quante lavorazioni non hanno un previsto", () => {
    expect(numeriCommessa({ ...base, lavorazioniSenzaPrevisto: 4 }).previsto?.lavorazioniSenzaPrevisto).toBe(4);
  });

  it("senza ricavo le percentuali non si inventano", () => {
    const n = numeriCommessa({ ...base, ricavo: 0 });
    expect(n.previsto?.marginePct).toBeNull();
    expect(n.reale.marginePct).toBeNull();
  });

  it("a metà lavori la stima a fine lavori conta il previsto, non il margine ottimista di oggi", () => {
    const n = numeriCommessa({ ...base, costiReali: 30_000, margineReale: 90_689.89 });
    expect(n.aFinire).toMatchObject({ costo: 85_000, margine: 35_689.89, residuo: 55_000, spesoPct: 35 });
    expect(n.aFinire?.marginePct).toBeCloseTo(29.57, 2);
  });

  it("oltre il previsto la stima a fine lavori segue i costi veri", () => {
    const n = numeriCommessa(base);
    expect(n.aFinire).toMatchObject({ costo: 85_533, margine: 35_156.89, residuo: 0, spesoPct: 101 });
  });

  // 09/12/2026: su DEMO2-0025 la scheda diceva «100,0%» con 692 € di costi registrati.
  // pct arrotondava a un decimale PRIMA di mostrare il numero, e 99,9645 diventava 100:
  // nessun formattatore poteva più accorgersene. Ora la percentuale esce com'è.
  it("non arrotonda la percentuale alla fonte: 99,96 non deve diventare 100", () => {
    const n = numeriCommessa({ ...base, ricavo: 1_948_331.82, costiReali: 692, margineReale: 1_947_639.82 });
    expect(n.reale.marginePct).toBeLessThan(100);
    expect(n.reale.marginePct).toBeCloseTo(99.9645, 3);
  });
});

// 18/12/2026, ORD-2026-001 di Demo 2: la testata diceva +4.699,80 € (16,8%) con un subappalto
// da 28.000 € a contratto e maturato zero. Il firmato è costo certo anche se non è maturato.
describe("stima a fine lavori: i contratti firmati e non maturati sono costo certo", () => {
  const demo = { ricavo: 28_000, costoPrevistoLavorazioni: 0, lavorazioniSenzaPrevisto: 0, provvigioni: 0, costiReali: 23_300.2, margineReale: 4_699.8 };

  it("ricavo 28.000, costi reali 23.300,20, subappalto a contratto 28.000 maturato 0: margine a fine lavori −23.300,20", () => {
    const n = numeriCommessa({ ...demo, impegniNonMaturati: 28_000 });
    expect(n.reale.margine).toBe(4_699.8);
    expect(n.aFinire).toMatchObject({ costo: 51_300.2, margine: -23_300.2, impegniNonMaturati: 28_000 });
    expect(n.aFinire?.marginePct).toBeCloseTo(-83.215, 2);
  });

  it("senza previsto la stima è un minimo di costo (margine al massimo), e lo dice", () => {
    const n = numeriCommessa({ ...demo, impegniNonMaturati: 28_000 });
    expect(n.previsto).toBeNull();
    expect(n.aFinire).toMatchObject({ incompleta: true, oltrePrevisto: false, spesoPct: null, residuo: 0 });
  });

  it("col previsto più basso del certo vince il certo, e il budget risulta sforato", () => {
    const n = numeriCommessa({ ...demo, costoPrevistoLavorazioni: 23_300.2, impegniNonMaturati: 28_000 });
    expect(n.previsto?.margine).toBe(4_699.8);
    expect(n.aFinire).toMatchObject({ costo: 51_300.2, margine: -23_300.2, oltrePrevisto: true, incompleta: false });
  });

  it("un impegno che sta dentro il previsto non si somma al previsto: niente doppio conteggio", () => {
    const n = numeriCommessa({ ...base, costiReali: 30_000, margineReale: 90_689.89, impegniNonMaturati: 40_000 });
    expect(n.aFinire).toMatchObject({ costo: 85_000, margine: 35_689.89, oltrePrevisto: false, residuo: 55_000, spesoPct: 35 });
  });

  it("senza impegni non cambia niente rispetto a prima", () => {
    const senza = numeriCommessa(base);
    expect(numeriCommessa({ ...base, impegniNonMaturati: 0 }).aFinire).toEqual(senza.aFinire);
    expect(senza.aFinire).toMatchObject({ impegniNonMaturati: 0, oltrePrevisto: true, incompleta: false });
    expect(numeriCommessa({ ...demo }).aFinire).toBeNull();
  });

  it("lavorazioni senza previsto: la stima resta incompleta anche col previsto parziale", () => {
    expect(numeriCommessa({ ...base, lavorazioniSenzaPrevisto: 2 }).aFinire?.incompleta).toBe(true);
  });
});

describe("subappalti non maturati dal quadro dei pagamenti", () => {
  type Riga = { origine_tipo: string; contratto: number | null; maturato_lordo: number | null; iva_pct: number | null; reverse_charge: boolean | null };
  const riga = (v: Partial<Riga>): Riga =>
    ({ origine_tipo: "subappalto", contratto: null, maturato_lordo: null, iva_pct: null, reverse_charge: null, ...v });

  it("conta solo i contratti di subappalto: ordini d'acquisto, costi e ditte sono già nei costi reali", () => {
    expect(subappaltiNonMaturati([
      riga({ contratto: 28_000, maturato_lordo: 0, reverse_charge: true, iva_pct: 22 }),
      riga({ origine_tipo: "oda", contratto: 9_000, maturato_lordo: 0 }),
      riga({ origine_tipo: "costo", contratto: 500 }),
      riga({ origine_tipo: "ditta", contratto: 700 }),
    ])).toBe(28_000);
  });

  it("toglie il maturato, non scende sotto zero e ignora i SAL senza contratto", () => {
    expect(subappaltiNonMaturati([
      riga({ contratto: 10_000, maturato_lordo: 4_000, reverse_charge: true }),
      riga({ contratto: 5_000, maturato_lordo: 6_000, reverse_charge: true }),
      riga({ contratto: null, maturato_lordo: 3_000 }),
    ])).toBe(6_000);
  });

  it("il quadro arriva con l'IVA (salvo reverse charge): si torna all'imponibile, la base dei costi", () => {
    expect(subappaltiNonMaturati([riga({ contratto: 12_200, maturato_lordo: 2_440, iva_pct: 22, reverse_charge: false })])).toBe(8_000);
  });
});
