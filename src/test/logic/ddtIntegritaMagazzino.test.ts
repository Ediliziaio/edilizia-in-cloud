import { expect, it } from "vitest";
import { campoStrutturato, daVerificaDdt, perVerificaDdt, ISTRUZIONI_VERIFICA_MAGAZZINO } from "../../../supabase/functions/ai-ddt-analyzer/adattatore";
import { DDT_EXTRACTION_PROMPT, DDT_EXTRACTION_VERSION } from "../../../supabase/functions/_shared/estrazioneDdt";
import { problemiLetturaDocumento } from "../../../supabase/functions/_shared/letturaDocumentoVerificata";

it("anche il carico rapido conserva natura, doppie quantità e fonti senza compattare gli indici", () => {
  const input = {
    ddt_number: "TEST-42", ddt_date: "2026-11-27", supplier_name: "Fornitore prova", supplier_vat: "DE123456789",
    classificazione_documento: { tipo: "consegna_noleggio", motivazione: "Consegna macchina" },
    documenti_rilevati: [{ numero_documento: "TEST-42", pagine: [1] }],
    items: [{ description: "Merce prova", quantity: 38, unit: "pal", code: "ABC", barcode: "1234567890123", codice_incompleto: true,
      quantita_alternative: [null, { quantita: "2.280", unita_misura: "PZ", testo: "2.280 PZ" }] }],
    lettura: { completa: true, pagine_lette: [1], righe_rilevate: 1 },
    evidenze: [{ campo: "items.0.quantita_alternative.1.quantita", pagina: 1, testo: "2.280 PZ" }],
  };
  const strutturato = perVerificaDdt(input);
  expect(strutturato.righe_merce).toMatchObject([{ quantita: 38, unita_misura: "pal", codice_incompleto: true, quantita_alternative: [null, { quantita: 2280, unita_misura: "pz" }] }]);
  expect(strutturato.evidenze).toMatchObject([{ campo: "righe_merce.0.quantita_alternative.1.quantita" }]);
  expect(problemiLetturaDocumento("ddt", strutturato, 1).map(p => p.codice)).toEqual(expect.arrayContaining(["tipo_documento_da_verificare", "doppia_unita_da_confermare", "codice_articolo_incompleto"]));
  const finale = daVerificaDdt(strutturato);
  expect(finale.items).toMatchObject([{ quantity: 38, unit: "pal", code: "ABC", barcode: "1234567890123", codice_incompleto: true, quantita_alternative: [null, { quantita: 2280 }] }]);
  expect(finale.classificazione_documento).toEqual(input.classificazione_documento);
  expect(finale.documenti_rilevati).toEqual(input.documenti_rilevati);
  expect(finale.evidenze).toMatchObject([{ campo: "items.0.quantita_alternative.1.quantita" }]);
});

it("solo i nomi previsti dell’adattatore vengono rimappati, senza percorsi arbitrari", () => {
  expect(campoStrutturato("items.2.unit")).toBe("righe_merce.2.unita_misura");
  expect(campoStrutturato("items.2.quantita_alternative.0.testo")).toBe("righe_merce.2.quantita_alternative.0.testo");
  expect(campoStrutturato("items.2.__proto__.polluted")).toBe("items.2.__proto__.polluted");
  expect({}).not.toHaveProperty("polluted");
});

it("il contratto esplicita copertura e integrità in entrambi i lettori, con nuova versione cache", () => {
  expect(DDT_EXTRACTION_VERSION).not.toBe("verificata-v1");
  for (const prompt of [DDT_EXTRACTION_PROMPT, ISTRUZIONI_VERIFICA_MAGAZZINO]) {
    for (const campo of ["pagine_stampate_lette", "versioni_conflittuali", "classificazione_documento", "quantita_alternative", "codice_incompleto"]) expect(prompt).toContain(campo);
  }
});
