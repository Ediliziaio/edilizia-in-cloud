// Commessa generale a prezzi di elenco con coefficiente e analisi prezzi (07/12/2026).
// I numeri sono quelli del caso pilota, un accordo quadro con un comune (coefficiente
// «dal 2,00 all'1,80» = × 0,90, spese generali 15%, utile 10%, ribasso 5%) e della simulazione
// in Demo Azienda 2 provata sul database (919,09 € netti da tre località).
import { describe, expect, it } from "vitest";
import {
  CONTRATTO_VUOTO, contrattoPerDb, erroriContratto, importoVoce, leggiContratto, prezzoAlCoefficiente, prezzoAnalisi,
} from "@/lib/orders/generali/contratto";
import { leggiEsitoRendiconti } from "@/hooks/useGeneraleContrattoElenco";

describe("prezzi di elenco al coefficiente", () => {
  it("porta il prezzo di elenco al coefficiente come il trigger del database", () => {
    expect(prezzoAlCoefficiente(31.71, 0.9)).toBe(28.539);
    expect(prezzoAlCoefficiente(57.49, 0.9)).toBe(51.741);
    expect(prezzoAlCoefficiente(3.16, 0.9)).toBe(2.844);
  });

  it("un euro di costo in analisi prezzi: 1,15 × 1,10 × 0,90", () => {
    expect(prezzoAnalisi({ analisiSpeseGeneraliPct: 15, analisiUtilePct: 10, coefficientePrezzi: 0.9 })).toBe(1.1385);
    expect(prezzoAnalisi({ analisiSpeseGeneraliPct: 15, analisiUtilePct: 10, coefficientePrezzi: 1 })).toBe(1.265);
  });

  it("il ribasso si applica dopo il coefficiente", () => {
    // 19 ore di operaio + 7 di autocarro + 55,36 € di costi in analisi, ribasso 5%: la simulazione Demo 2.
    const ore = importoVoce(19, { prezzo: 28.539, soggettoRibasso: true }, 5);
    const autocarro = importoVoce(7, { prezzo: 51.741, soggettoRibasso: true }, 5);
    const analisi = importoVoce(55.36, { prezzo: 1.1385, soggettoRibasso: true }, 5);
    expect(ore).toBe(515.13);
    expect(autocarro).toBe(344.08);
    expect(analisi).toBe(59.88);
  });
});

describe("contratto: coefficiente e analisi", () => {
  it("si legge e si salva con le colonne di generale_contratti", () => {
    const c = leggiContratto({ ribasso_pct: 5, coefficiente_prezzi: "0.900000", analisi_spese_generali_pct: "15.000", analisi_utile_pct: "10.000" })!;
    expect(c.coefficientePrezzi).toBe(0.9);
    expect(c.analisiSpeseGeneraliPct).toBe(15);
    expect(c.analisiUtilePct).toBe(10);
    expect(contrattoPerDb(c)).toMatchObject({ coefficiente_prezzi: 0.9, analisi_spese_generali_pct: 15, analisi_utile_pct: 10 });
  });

  it("un contratto senza le colonne nuove vale come prima: coefficiente 1", () => {
    const c = leggiContratto({ ribasso_pct: 5 })!;
    expect(c.coefficientePrezzi).toBe(1);
    expect(CONTRATTO_VUOTO.coefficientePrezzi).toBe(1);
  });

  it("rifiuta un coefficiente zero o fuori misura", () => {
    expect(erroriContratto({ ...CONTRATTO_VUOTO, coefficientePrezzi: 0 }).coefficientePrezzi).toBeTruthy();
    expect(erroriContratto({ ...CONTRATTO_VUOTO, coefficientePrezzi: 6 }).coefficientePrezzi).toBeTruthy();
    expect(erroriContratto({ ...CONTRATTO_VUOTO, coefficientePrezzi: 0.9 }).coefficientePrezzi).toBeUndefined();
    expect(erroriContratto({ ...CONTRATTO_VUOTO, analisiUtilePct: 120 }).analisiUtilePct).toBeTruthy();
  });
});

describe("esito di generale_misure_da_rendiconti", () => {
  it("legge la risposta del database", () => {
    const e = leggiEsitoRendiconti({
      applicato: false, al: "2026-11-30", nuove: 9, aggiornate: 0, invariate: 0, tolte: 0, gia_in_sal: 0,
      importo_netto: 919.09, coefficiente: 0.9, ribasso_pct: 5, prezzo_analisi: 1.1385,
      senza_voce: [{ riga_id: "r1", data: "2026-11-10", localita: "DEMO2-0035 · Via dei Tigli", descrizione: "Operaio specializzato", categoria: "manodopera", quantita: 4, unita: "ora", motivo: "senza codice" }],
      cambiate_dopo_sal: [{ riga_id: "r2", data: "2026-11-03", descrizione: "Operaio livello 3", quantita_sal: 6, quantita_oggi: 8 }],
    });
    expect(e.nuove).toBe(9);
    expect(e.importoNetto).toBe(919.09);
    expect(e.senzaVoce[0]).toMatchObject({ rigaId: "r1", quantita: 4, motivo: "senza codice" });
    expect(e.cambiateDopoSal[0]).toMatchObject({ quantitaSal: 6, quantitaOggi: 8 });
  });

  it("una risposta vuota non rompe la pagina", () => {
    const e = leggiEsitoRendiconti(null);
    expect(e.nuove).toBe(0);
    expect(e.senzaVoce).toEqual([]);
    expect(e.coefficiente).toBe(1);
  });
});
