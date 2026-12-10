/**
 * «12 m² dei 40» deve dire la stessa cosa in ogni documento (29/11/2026).
 *
 * I numeri qui sotto sono quelli veri letti dal database dopo la simulazione sulla commessa
 * `SIM-CP-01` di Demo 2 (fase «07 - Pavimenti e rivestimenti», 31.000 € a contratto): il rendiconto
 * del 29/11 ha dichiarato 12 m² dei 40 di gres e 7 dei 55 ml di battiscopa, e il registro dei
 * movimenti ha derivato `order_work_subphases.quantita_fatta` e `percentuale`.
 *
 * Da quella stessa riga leggono tre strade diverse — la pagina Lavorazioni e il rapportino
 * (direttamente), la bozza del verbale SAL (`salSottofasi`), la griglia del giorno
 * (`avanzamentoDelGiorno`) — e qui si controlla che arrivino allo stesso numero. Se una delle tre
 * cambia regola, questo test lo dice prima che il titolare veda due percentuali diverse sullo
 * stesso pavimento.
 */
import { describe, expect, it } from "vitest";
import { percentualeCantiere, percentualeFaseDaSottofasi, sottofasiPerSal, type SottofasePerSal } from "@/lib/orders/salSottofasi";
import { anteprimaAOggi, eseguitoAllaPercentuale, percentualeEsatta, residuoAOggi, type LavorazioneDelGiorno } from "@/lib/rendiconti/avanzamentoDelGiorno";

/** La fase 07 come sta nel database dopo la dichiarazione del 29/11. */
const VENDUTO_FASE = 31000;
const FASE_07: SottofasePerSal[] = [
  { id: "s1", name: "Massetto autolivellante", position: 1, peso: 1, fatta: true, percentuale: 100, quantita_fatta: 180,
    voci: [{ quantita: 180, unita: "m²", importo: 5040 }] },
  { id: "s2", name: "Posa pavimento gres 60x60", position: 2, peso: 1, fatta: false, percentuale: 30, quantita_fatta: 12,
    voci: [{ quantita: 40, unita: "m²", importo: 2480 }] },
  { id: "s3", name: "Rivestimento bagni e cucina", position: 3, peso: 1, fatta: false, percentuale: 0, quantita_fatta: 0,
    voci: [{ quantita: 95, unita: "m²", importo: 7410 }] },
  { id: "s4", name: "Battiscopa in gres", position: 4, peso: 1, fatta: false, percentuale: 13, quantita_fatta: 7,
    voci: [{ quantita: 55, unita: "ml", importo: 770 }] },
  { id: "s5", name: "Pavimento in legno prefinito zona notte", position: 5, peso: 1, fatta: false, percentuale: 25, quantita_fatta: 25,
    voci: [{ quantita: 100, unita: "m²", importo: 15300 }] },
];

/** La stessa lavorazione come la vede la griglia del rendiconto che l'ha dichiarata. */
const gresNelRendiconto: LavorazioneDelGiorno = {
  fase_id: "f07", fase: "07 - Pavimenti e rivestimenti", sottofase_id: "s2", lavorazione: "Posa pavimento gres 60x60",
  livello: "sottofase", modo: "quantita", unita: "m²", quantita_contratto: 40, quantita_fatta: 12, percentuale: 30,
  a_movimenti: true, quantita_del_giorno: 12, percentuale_del_giorno: null, voce_computo_id: "v2",
  voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null,
};

describe("i 40 m² di pavimento, visti da ogni documento", () => {
  const perSal = sottofasiPerSal(FASE_07, VENDUTO_FASE);
  const gresNelSal = perSal.find((s) => s.sottofase_id === "s2")!;

  it("la bozza del verbale SAL dice 12 su 40 m², il 30%, 2.480 € a contratto", () => {
    expect(gresNelSal.quantita_contratto).toBe(40);
    expect(gresNelSal.unita).toBe("m²");
    expect(gresNelSal.quantita_a_oggi).toBe("12");
    expect(gresNelSal.percentuale_avanzamento).toBe("30");
    expect(gresNelSal.importo_contrattuale).toBe(2480);
  });

  it("la pagina Lavorazioni e il rapportino partono dalla stessa riga, e dicono 30", () => {
    // `percentualeCantiere` è il conto che fa la scheda della fase sulla riga del database.
    expect(percentualeCantiere(FASE_07[1], 40)).toBe(30);
  });

  it("la griglia del giorno dice 12 fatti, il 30%, 28 di residuo e 744 € eseguiti", () => {
    expect(anteprimaAOggi(gresNelRendiconto, 12)).toEqual({ quantita: 12, percentuale: 30 });
    expect(residuoAOggi(gresNelRendiconto, 12)).toBe(28);
    expect(eseguitoAllaPercentuale(2480, 30)).toBe(744);
  });

  it("la percentuale della fase è la stessa da una parte e dall'altra", () => {
    // Pesata sugli importi: è il conto del verbale, e il database arrotonda allo stesso intero.
    const dalSal = percentualeFaseDaSottofasi(perSal)!;
    expect(dalSal).toBeCloseTo(31.31, 2);
    expect(Math.round(dalSal)).toBe(31);
  });

  it("le quote del venduto delle lavorazioni sommano esattamente la fase", () => {
    const somma = perSal.reduce((t, s) => t + (s.importo_contrattuale ?? 0), 0);
    expect(Math.round(somma * 100)).toBe(Math.round(VENDUTO_FASE * 100));
  });

  it("dichiarare altri 12 m² lo stesso giorno da un altro documento porta a 24: è doppio conteggio", () => {
    // Il registro somma i documenti diversi; la griglia lo dice prima, non lo nasconde.
    const conIlRapportino: LavorazioneDelGiorno = { ...gresNelRendiconto, quantita_fatta: 24, percentuale: 60 };
    expect(anteprimaAOggi(conIlRapportino, 12)).toEqual({ quantita: 24, percentuale: 60 });
  });
});

describe("l'eseguito in euro non si perde negli arrotondamenti", () => {
  const battiscopa: LavorazioneDelGiorno = {
    ...gresNelRendiconto, sottofase_id: "s4", lavorazione: "Battiscopa in gres", unita: "ml",
    quantita_contratto: 55, quantita_fatta: 7, percentuale: 13, quantita_del_giorno: 7,
  };
  it("usa il rapporto vero fra le quantità, non la percentuale arrotondata", () => {
    // 7 ml su 55 si scrivono «13%» ma valgono 12,7272…%: 770 € × 13% farebbero 100,10 € contro i 98,00 veri.
    expect(percentualeEsatta(battiscopa, 7)).toBeCloseTo(12.7272, 3);
    expect(eseguitoAllaPercentuale(770, percentualeEsatta(battiscopa, 7))).toBe(98);
    expect(anteprimaAOggi(battiscopa, 7).percentuale).toBe(13); // quello che si mostra resta intero
  });
  it("dove la quantità non c'è resta la percentuale dichiarata", () => {
    const fase: LavorazioneDelGiorno = { ...gresNelRendiconto, livello: "fase", sottofase_id: null,
      modo: "percentuale", quantita_contratto: null, quantita_fatta: null, percentuale: 90,
      quantita_del_giorno: null, percentuale_del_giorno: 90 };
    expect(percentualeEsatta(fase, 90)).toBe(90);
  });
});
