import { describe, expect, it } from "vitest";
import { normalizzaNumeriFattura } from "../../../shared/documenti/fattura";
import { valutaPdfPerImportazione } from "@/lib/fatturazione/letturaPdfImportazione";
const estratta = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ numero_fattura: "F/1", data_fattura: "2026-11-27", cedente: { ragione_sociale: "Fornitore" },
  imponibile_totale: "1.000,50", iva_totale: "220,11", totale_documento: "1.220,61", revisione: { completa: true }, ...extra });
const valuta = (extra: Record<string, unknown> = {}, controlli: Record<string, unknown> = {}) => valutaPdfPerImportazione({ ok: true, extracted: estratta(extra), controlli });
describe("selezione fatture PDF verificate", () => {
  it("prepara numeri italiani reali e conserva gli zeri scritti", () => {
    const r = valuta(); expect(r.pronta).toBe(true);
    if (r.pronta) expect(r.dati).toMatchObject({ imponibile: 1000.5, iva: 220.11, totale: 1220.61 });
    expect(valuta({ imponibile_totale: 0, iva_totale: "0,00", totale_documento: 0 }).pronta).toBe(true);
  });
  it.each([null, undefined, "", "illeggibile", false, Infinity])("un importo %j non diventa zero e impedisce l'import cieco", valore => {
    expect(valuta({ iva_totale: valore }).pronta).toBe(false);
  });
  it.each([
    { completa: false }, { completa: true, proposte: [{ campo: "righe.0.quantita" }] },
    { completa: true, problemi: [{ campo: "totale_documento", messaggio: "Totale discordante" }] },
  ])("non preseleziona una revisione aperta: %j", revisione => {
    expect(valuta({ revisione }).pronta).toBe(false);
  });
  it("senza revisione esplicita non certifica un vecchio risultato come completo", () => {
    expect(valuta({ revisione: null }).pronta).toBe(false);
  });
  it("non blocca informazioni senza campi azionabili, ma blocca errori e campi da verificare", () => {
    expect(valuta({}, { warnings: [{ severity: "info", message: "PIVA estera" }], da_verificare: [] as string[] }).pronta).toBe(true);
    expect(valuta({}, { warnings: [{ severity: "warn", message: "Nota informativa" }], da_verificare: [] as string[] }).pronta).toBe(true);
    expect(valuta({}, { warnings: [{ severity: "error", message: "Totali incoerenti" }] }).pronta).toBe(false);
    expect(valuta({}, { da_verificare: ["data_fattura"] }).pronta).toBe(false);
  });
  it("mantiene gli avvisi originali e rifiuta date impossibili", () => {
    expect(valuta({}, { warnings: [{ severity: "error", message: "Totali incoerenti" }] })).toMatchObject({ pronta: false, avvisi: ["Totali incoerenti"] });
    expect(valuta({ data_fattura: "2026-02-31" }).pronta).toBe(false);
  });
  it("un bollo o una ritenuta con soli avvisi informativi non subisce nuovi controlli rigidi", () => {
    expect(valuta({ imponibile_totale: 100, iva_totale: 0, totale_documento: 102, bollo: 2 },
      { warnings: [{ severity: "info", message: "Totale comprensivo di bollo" }], da_verificare: [] as string[] }).pronta).toBe(true);
  });
});
it("normalizza anche quantità/prezzi di righe e riepiloghi nel backend senza perdere righe né cambiare null", () => {
  const raw = estratta({ righe: [{ descrizione: "Cemento", quantita: "2,5", prezzo_unit: "€ 10,00", totale_riga: "25,00", iva_pct: "22", importo: "25,00", prezzo_unitario: "10,00", iva_percentuale: "22" }, { quantita: null, prezzo_unit: "", totale_riga: null, importo: null }],
    riepilogo_iva: [{ aliquota: "22", imponibile: "25,00", imposta: "5,50" }] });
  const prima = structuredClone(raw); const risultato = normalizzaNumeriFattura(raw);
  expect(risultato.righe).toMatchObject([{ quantita: 2.5, prezzo_unit: 10, totale_riga: 25, iva_pct: 22, importo: 25, prezzo_unitario: 10, iva_percentuale: 22 }, { quantita: null, prezzo_unit: null, totale_riga: null, importo: null }]);
  expect(risultato.riepilogo_iva).toEqual([{ aliquota: 22, imponibile: 25, imposta: 5.5 }]); expect(raw).toEqual(prima);
});
