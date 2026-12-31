/**
 * La contabile della banca letta dal TESTO, senza AI (01/12/2026).
 *
 * È il primo gradino di «prima il testo, poi la vista»: se il PDF ha lo strato
 * di testo, `distinta-leggi-documento` legge da qui e non chiama nessun
 * modello. Il secondo gradino — la visione sulle scansioni — non si può provare
 * qui, perché vuole una chiamata a pagamento su un'azienda vera; questo invece
 * si prova, e deve restare prudente.
 *
 * Le dodici contabili del caso che ha scritto il lotto sono TUTTE scansioni
 * (zero frammenti di testo con pdfjs), quindi il testo qui sotto è scritto come
 * lo stampa un gestionale bancario: colonna dell'importo per ultima, righe di
 * totale, spese e intestazione in mezzo.
 */
import { describe, expect, it } from "vitest";

import {
  effettiDalTesto, importoIt, MINIMO_EFFETTI_DAL_TESTO,
} from "../../../supabase/functions/_shared/distintaTestoEffetti";

const CONTABILE = `
BANCA DI PROVA S.P.A. - Filiale di Lonate Pozzolo
RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0043 DEL 30/09/26
Pagina 1 di 3

N. Fattura   Beneficiario                      Importo
123          ALFA SNC DI SALONNA                  305,00
13126        BETA SRL                             180,00
808/A        GAMMA E METALLI S.N.C.               307,44
FTV/00862    DELTA SRL                          6.000,00
2000005296   EPSILON CALCESTRUZZI S.R.L.        8.283,80
Commissioni                                        12,50
Spese di incasso                                    3,00
TOTALE EFFETTI                                 15.076,24
`;

describe("gli effetti nel testo di una contabile", () => {
  const letti = effettiDalTesto(CONTABILE);

  it("legge un effetto per riga, con numero, nome e importo", () => {
    expect(letti).toHaveLength(5);
    expect(letti[0]).toMatchObject({ numero: "123", importo: 305 });
    expect(letti[0].fornitore).toContain("ALFA");
    expect(letti[2]).toMatchObject({ numero: "808/A", importo: 307.44 });
    expect(letti[3]).toMatchObject({ numero: "FTV/00862", importo: 6000 });
  });

  it("salta totale, commissioni, spese, intestazione e numero di pagina", () => {
    const nomi = letti.map((e) => (e.fornitore ?? "").toLowerCase()).join(" ");
    expect(nomi).not.toContain("totale");
    expect(nomi).not.toContain("commissioni");
    expect(nomi).not.toContain("spese");
    expect(nomi).not.toContain("pagina");
    expect(letti.some((e) => e.importo === 15076.24)).toBe(false);
  });

  it("una data o un numero di distinta non sono soldi", () => {
    // «PER N. 0043 DEL 30/09/26» non deve diventare un effetto da 30,09.
    expect(letti.some((e) => e.importo === 30.09)).toBe(false);
    expect(letti.some((e) => e.importo === 43)).toBe(false);
  });

  it("dice da quale riga del documento viene ogni effetto", () => {
    for (const e of letti) expect(e.riga).toBeGreaterThan(0);
    expect(new Set(letti.map((e) => e.riga)).size).toBe(letti.length);
  });

  it("un testo che non è una tabella non produce effetti inventati", () => {
    expect(effettiDalTesto("Gentile cliente, la informiamo che il servizio\nsarà sospeso.")).toHaveLength(0);
    expect(effettiDalTesto("")).toHaveLength(0);
  });

  it("sotto tre effetti il testo non basta, e si guarda il documento", () => {
    // La soglia è la ragione per cui una contabile mal stampata non passa per
    // buona: si ricade sulla visione invece di leggere due righe su venti.
    expect(MINIMO_EFFETTI_DAL_TESTO).toBe(3);
    expect(effettiDalTesto("Fattura 1 ALFA 100,00\nFattura 2 BETA 200,00").length)
      .toBeLessThan(MINIMO_EFFETTI_DAL_TESTO);
  });
});

describe("gli importi di una contabile", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["15.076,24", 15076.24],
    ["305,00", 305],
    ["0,01", 0.01],
    ["1234.56", 1234.56],
    ["1.234", 1234],
    ["30/09/26", null],
    ["", null],
    ["abc", null],
  ])("«%s» → %s", (scritto, atteso) => {
    expect(importoIt(scritto)).toBe(atteso);
  });
});

it("separa la prima colonna dal nome anche dopo l'estrazione PDF", () => {
  const letti = effettiDalTesto("FTV/00862 Impresa Alfa 100,00\nStudio 123 Beta 200,00");
  expect(letti[0]).toMatchObject({numero:"FTV/00862",fornitore:"Impresa Alfa"});
  expect(letti[1].fornitore).toBe("Studio 123 Beta");
});
