import { describe, expect, it, vi } from "vitest";
import { normalizeDdtPayload } from "../../../supabase/functions/_shared/estrazioneDdt";
import { leggiDocumentoVerificato, problemiLetturaDocumento } from "../../../supabase/functions/_shared/letturaDocumentoVerificata";

const documento = () => ({
  intestazione: { numero_ddt: "TEST-42", data_ddt: "2026-11-27", n_pagine: 1 },
  mittente: { ragione_sociale: "Fornitore prova", partita_iva: "DE123456789" },
  destinatario: { ragione_sociale: "Impresa prova" },
  righe_merce: [{ codice_articolo: "TEST-A", descrizione: "Materiale", quantita: 10, unita_misura: "kg" }],
  lettura: { completa: true, righe_rilevate: 1, pagine_lette: [1] },
});
const codici = (d: Record<string, unknown>, pagine = 1) => problemiLetturaDocumento("ddt", d, pagine).map(p => p.codice);
const estrattore = (d: unknown) => vi.fn().mockResolvedValue({ content: JSON.stringify(d), rawResponse: { choices: [{ finish_reason: "stop" }] } });

describe("integrità DDT: errori riprodotti dal confronto degli originali", () => {
  it("segnala m/ML sospetti sul calcestruzzo a prestazione senza cambiare unità o quantità", () => {
    const d = { ...documento(), righe_merce: [{ codice_articolo: "CLS-PROVA", descrizione: "OPTIMIO XC2 C 25/30 S4 DMAX 31,5", quantita: 10, unita_misura: "ml" }] };
    expect(codici(d)).toContain("unita_dimensionale_sospetta");
    expect(d.righe_merce[0]).toMatchObject({ quantita: 10, unita_misura: "ml" });
  });
  it.each(["mc", "m3", "m³"])("accetta l’unità volumetrica %s sullo stesso materiale", unita_misura => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], descrizione: "Calcestruzzo C25/30 S4 DMAX31,5", unita_misura }] };
    expect(codici(d)).not.toContain("unita_dimensionale_sospetta");
  });
  it("non deduce metri cubi per tubi e manufatti venduti a metro", () => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], descrizione: "Tubo in calcestruzzo prefabbricato C25/30 S4 DMAX31,5", unita_misura: "ml" }] };
    expect(codici(d)).not.toContain("unita_dimensionale_sospetta");
  });
  it("usa la citazione della cella UM per segnalare una dimensione discordante", () => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], unita_misura: "m" }], evidenze: [{ campo: "righe_merce.0.unita_misura", pagina: 1, testo: "m³" }] };
    expect(codici(d)).toContain("unita_dimensionale_sospetta");
    expect(d.righe_merce[0].unita_misura).toBe("m");
  });
  it.each([0, -2])("una quantità %s non viene dichiarata verificata", async quantita => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], quantita }] };
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi: estrattore(d) });
    expect(r.dati.revisione).toMatchObject({ completa: false });
    expect(codici(d)).toContain("quantita_non_positiva");
    expect((r.dati.righe_merce as Array<{ quantita: number }>)[0].quantita).toBe(quantita);
  });
  it("segnala righe in più rispetto al conteggio dichiarato", () => {
    const d = { ...documento(), righe_merce: [...documento().righe_merce, { codice_articolo: null, descrizione: "CANTIERE VIA ESEMPIO", quantita: 1, unita_misura: "pz" }] };
    expect(codici(d)).toEqual(expect.arrayContaining(["righe_eccedenti", "riga_logistica_sospetta"]));
    expect(d.righe_merce).toHaveLength(2);
  });
  it("il totale pagine in testata non si perde se manca il metadato dedicato", async () => {
    const d = { ...documento(), intestazione: { ...documento().intestazione, n_pagine: 3 }, lettura: { ...documento().lettura, pagine_lette: [1, 2] } };
    const leggi = estrattore(d);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 2, leggi });
    expect(codici(d, 2)).toContain("pagine_originale_mancanti");
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale" });
    expect(leggi).toHaveBeenCalledTimes(1); // Una seconda chiamata non aggiunge la pagina che manca dal file.
  });
  it("noleggi e resi non diventano acquisti automatici né fanno spendere una rilettura inutile", async () => {
    const d = { ...documento(), classificazione_documento: { tipo: "consegna_noleggio", motivazione: "Verbale di consegna macchina" } };
    const leggi = estrattore(d);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi });
    expect(codici(d)).toContain("tipo_documento_da_verificare");
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale" });
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("rileva due fotografie con la stessa numerazione stampata anche se il totale è uno", async () => {
    const d = { ...documento(), lettura: { ...documento().lettura, pagine_lette: [1, 2], pagine_stampate_lette: [1, 1], pagine_totali_dichiarate: 1 } };
    const leggi = estrattore(d);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 2, leggi });
    expect(codici(d, 2)).toContain("pagine_stampate_ripetute");
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale" });
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("segnala il noleggio anche nei payload precedenti che hanno solo la causale", () => {
    expect(codici({ ...documento(), intestazione: { ...documento().intestazione, causale: "Restituzione noleggio" } })).toContain("tipo_documento_da_verificare");
  });
  it("un PDF con più numeri documento richiede separazione, conservando l’originale", async () => {
    const d = { ...documento(), documenti_rilevati: [{ numero_documento: "A-1", data_documento: "2026-11-27", pagine: [1] }, { numero_documento: "A-2", data_documento: "2026-11-27", pagine: [2] }] };
    const leggi = estrattore(d);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 2, leggi });
    expect(codici(d, 2)).toContain("documenti_multipli");
    expect(r.dati.documenti_rilevati).toEqual(d.documenti_rilevati);
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("non confonde numerazioni diverse eliminando barre o trattini", () => {
    const d = { ...documento(), documenti_rilevati: [{ numero_documento: "1/23", data_documento: "2026-11-27" }, { numero_documento: "12/3", data_documento: "2026-11-27" }] };
    expect(codici(d)).toContain("documenti_multipli");
  });
  it("due versioni discordanti dello stesso DDT restano da scegliere manualmente", async () => {
    const d = { ...documento(), lettura: { ...documento().lettura, versioni_conflittuali: true } };
    const leggi = estrattore(d);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi });
    expect(codici(d)).toContain("versioni_documento_conflittuali");
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale" });
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("conserva 38 pallet e 2280 pezzi separatamente, senza sommarli o convertire", async () => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], quantita: 38, unita_misura: "pal", quantita_alternative: [{ quantita: "2.280", unita_misura: " PZ ", testo: "2.280 PZ" }] }] };
    const normalizzato = normalizeDdtPayload(d);
    expect(normalizzato.righe_merce).toMatchObject([{ quantita: 38, unita_misura: "pal", quantita_alternative: [{ quantita: 2280, unita_misura: "pz", testo: "2.280 PZ" }] }]);
    const leggi = estrattore(normalizzato);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi });
    expect(codici(normalizzato)).toContain("doppia_unita_da_confermare");
    expect(leggi).toHaveBeenCalledTimes(1);
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale" });
  });
  it("sinonimi della stessa unità con la stessa quantità non creano falsi conflitti", () => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], quantita: 2, unita_misura: "mq", quantita_alternative: [{ quantita: 2, unita_misura: "m²", testo: "2 m²" }] }] };
    expect(codici(d)).not.toContain("doppia_unita_da_confermare");
  });
  it("un codice esplicitamente tagliato non si ricostruisce dalla descrizione", async () => {
    const d = { ...documento(), righe_merce: [{ ...documento().righe_merce[0], codice_articolo: "CARTONGESSO200X1", codice_incompleto: true }] };
    const leggi = estrattore(d);
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi });
    expect(codici(d)).toContain("codice_articolo_incompleto");
    expect((r.dati.righe_merce as Array<{ codice_articolo: string }>)[0].codice_articolo).toBe("CARTONGESSO200X1");
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("conserva i valori prima della normalizzazione per la verifica", () => {
    const d = normalizeDdtPayload({ ...documento(), righe_merce: [{ ...documento().righe_merce[0], quantita: "1.000", unita_misura: " KG " }] });
    expect(d.righe_merce).toMatchObject([{ quantita: 1000, unita_misura: "kg", _valori_estratti: { quantita: "1.000", unita_misura: " KG " } }]);
  });
  it.each(["codice", "natura"])("una rilettura può aumentare la cautela del metadato %s, senza alterare quantità", async caso => {
    const prima = { ...documento(), confidence: .4, classificazione_documento: { tipo: "ddt" }, righe_merce: [{ ...documento().righe_merce[0], codice_incompleto: false }], lettura: { ...documento().lettura, completa: false, righe_rilevate: 2 } };
    const seconda = { ...documento(), classificazione_documento: { tipo: caso === "natura" ? "consegna_noleggio" : "ddt" }, righe_merce: [{ ...documento().righe_merce[0], codice_incompleto: caso === "codice" }, { codice_articolo: "TEST-B", descrizione: "Altro materiale", quantita: 1, unita_misura: "kg", codice_incompleto: false }], lettura: { ...documento().lettura, righe_rilevate: 2 } };
    const leggi = vi.fn().mockResolvedValueOnce({ content: JSON.stringify(prima) }).mockResolvedValueOnce({ content: JSON.stringify(seconda) });
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi });
    expect(leggi).toHaveBeenCalledTimes(2);
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale" });
    if (caso === "codice") expect(r.dati.righe_merce).toMatchObject([{ codice_incompleto: true, quantita: 10 }, {}]);
    else expect(r.dati.classificazione_documento).toMatchObject({ tipo: "consegna_noleggio" });
  });
  it("non sposta le fonti quando una quantità alternativa è illeggibile", () => {
    const campo = "righe_merce.0.quantita_alternative.1.quantita";
    const d = normalizeDdtPayload({ ...documento(), righe_merce: [{ ...documento().righe_merce[0], quantita_alternative: [null, { quantita: "2.280", unita_misura: "pz", testo: "2.280 PZ" }] }], evidenze: [{ campo, pagina: 1, testo: "2.280 PZ" }] });
    expect(d.righe_merce).toMatchObject([{ quantita_alternative: [null, { quantita: 2280 }] }]);
    expect(d.evidenze).toMatchObject([{ campo, testo: "2.280 PZ" }]);
    expect(codici(d)).toContain("metadati_integrita_non_validi");
  });
  it("non nasconde le nuove anomalie di una rilettura respinta, senza sostituire la prima tabella", async () => {
    const prima = { ...documento(), confidence: .4 };
    const seconda = { ...documento(), classificazione_documento: { tipo: "consegna_noleggio" }, righe_merce: [{ ...documento().righe_merce[0], codice_incompleto: true, quantita: 999 }] };
    const leggi = vi.fn().mockResolvedValueOnce({ content: JSON.stringify(prima) }).mockResolvedValueOnce({ content: JSON.stringify(seconda) });
    const r = await leggiDocumentoVerificato({ tipo: "ddt", pagineAttese: 1, leggi });
    expect(r.dati.righe_merce).toEqual(prima.righe_merce);
    expect(r.dati.revisione).toMatchObject({ completa: false, modalita: "manuale", problemi: expect.arrayContaining([expect.objectContaining({ codice: "tipo_documento_da_verificare" }), expect.objectContaining({ codice: "codice_articolo_incompleto" })]) });
  });
  it.each([{ classificazione_documento: { tipo: true } }, { lettura: { ...documento().lettura, versioni_conflittuali: "false" } }, { righe_merce: [{ ...documento().righe_merce[0], codice_incompleto: "false" }] }])("non certifica metadati presenti con tipi errati", extra => {
    expect(codici({ ...documento(), ...extra })).toContain("metadati_integrita_non_validi");
  });
});
