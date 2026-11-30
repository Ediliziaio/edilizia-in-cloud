import { describe, expect, it } from "vitest";
import { controllaDocumento } from "../../../supabase/functions/_shared/controlliDocumento.ts";
import { problemiLetturaDocumento } from "../../../supabase/functions/_shared/letturaDocumentoVerificata.ts";

const oggi = new Date("2026-11-30T12:00:00Z");
const ordine = (extra: Record<string, unknown> = {}) => ({
  numero_documento: "O-7", data_documento: "2026-11-27", data_consegna: null as null,
  fornitore: { ragione_sociale: "Fornitore", partita_iva: "IT01114601006" },
  imponibile: 100, iva: 22, totale: 122,
  righe: [{ descrizione: "Cemento", quantita: 10, unita: "kg", prezzo_unitario: 10, importo: 100 }],
  lettura: { completa: true, pagine_lette: [1], righe_rilevate: 1 },
  ...extra,
});
const controlla = (extra: Record<string, unknown> = {}) => controllaDocumento("ordine_acquisto", ordine(extra), oggi);
describe("controlli nativi ordine d'acquisto", () => {
  it("un ordine coerente senza data consegna non dà falsi allarmi", () => {
    expect(controlla().warnings).toEqual([]);
    expect(controlla({ data_consegna: "2027-06-30" }).warnings).toEqual([]);
    expect(controlla({ data_documento: null, fornitore: { partita_iva: null } }).warnings).toEqual([]);
  });
  it("usa date native e controlla anche l'esistenza della consegna futura", () => {
    expect(controlla({ data_documento: "2026-02-31", data_consegna: "2027-02-29" }).warnings)
      .toMatchObject([{ code: "data_non_valida", field: "data_documento" }, { code: "data_non_valida", field: "data_consegna" }]);
  });
  it("controlla la PIVA se presente e non rifiuta fornitori esteri o senza PIVA", () => {
    expect(controlla({ fornitore: { partita_iva: "12345678901" } }).warnings).toMatchObject([{ code: "invalid_piva_fornitore", field: "fornitore.partita_iva" }]);
    expect(controlla({ fornitore: { piva: "12345678901" } }).warnings).toHaveLength(1);
    expect(controlla({ fornitore: { partita_iva: "DE123456789" } }).warnings).toEqual([]);
    expect(controlla({ fornitore: {} }).warnings).toEqual([]);
  });
  it("la fixture prima certificata come completa ora richiede la rilettura", () => {
    const problemi = problemiLetturaDocumento("ordine_acquisto", ordine({ data_documento: "2026-02-31", fornitore: { partita_iva: "12345678901" }, totale: 12.2 }), 1);
    expect(problemi.map(p => p.codice)).toEqual(expect.arrayContaining(["data_non_valida", "invalid_piva_fornitore", "ordine_totale_mismatch"]));
  });
  it("se imponibile+IVA non coincide con totale indica il campo nativo", () => {
    expect(controlla({ totale: 12.2 }).warnings).toMatchObject([{ code: "ordine_totale_mismatch", field: "totale" }]);
    expect(controlla({ totale: 122.03 }).warnings).toEqual([]);
    expect(controlla({ iva: null, totale: null }).warnings).toEqual([]);
  });
  it("confronta tutte le righe valorizzate e riconosce numeri italiani", () => {
    expect(controlla({ imponibile: "1.000,50", iva: "220,11", totale: "1.220,61", righe: [{ importo: "1.000,50" }] }).warnings).toEqual([]);
    expect(controlla({ imponibile: 120, iva: 26.4, totale: 146.4 }).warnings).toMatchObject([{ code: "ordine_righe_imponibile_mismatch", field: "righe" }]);
  });
  it("non confronta importi parziali con l'intero imponibile e non deduce importi mancanti", () => {
    expect(controlla({ righe: [{ importo: 50 }, { quantita: 5, prezzo_unitario: 10, importo: null }] }).warnings).toEqual([]);
    expect(controlla({ righe: [] }).warnings).toEqual([]);
  });
  it.each([
    { prezzo_unitario: 10, importo: 90 }, // Prezzo lordo, importo già netto.
    { prezzo_unitario: 9, importo: 90 }, // Prezzo e importo già netti.
    { prezzo_unitario: 10, importo: 100 }, // Importo lordo con sconto a fianco.
  ])("uno sconto di riga non si sottrae due volte: %j", riga => {
    const d = ordine({ imponibile: 90, iva: 19.8, totale: 109.8, righe: [{ quantita: 10, sconto_percentuale: 10, ...riga }] });
    const prima = structuredClone(d);
    expect(controllaDocumento("ordine_acquisto", d, oggi).warnings).toEqual([]);
    expect(d).toEqual(prima);
  });
  it("accetta importi già netti pur se è ancora indicato lo sconto", () => {
    expect(controlla({ righe: [{ quantita: 10, prezzo_unitario: 10, importo: 100, sconto_percentuale: 10 }] }).warnings).toEqual([]);
  });
  it("ammette arrotondamenti accumulati ma segnala scarti sostanziali", () => {
    const righe = Array.from({ length: 20 }, () => ({ importo: 5 }));
    expect(controlla({ righe, imponibile: 100.08, iva: 0, totale: 100.08 }).warnings).toEqual([]);
    expect(controlla({ righe, imponibile: 101, iva: 0, totale: 101 }).warnings).toMatchObject([{ code: "ordine_righe_imponibile_mismatch" }]);
  });
});
