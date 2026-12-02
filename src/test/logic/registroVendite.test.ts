import { describe, expect, it, vi } from "vitest";
import { documentoNelRegistro, importoConSegno, isDocumentoEmesso, nomeIntestatario, totaliVendite, tutteLePagine, unisciRegistroVendite, type RigaVendite } from "@/lib/fatturazione/registroVendite";
import { classificaClienti, conteggiPreparazione, fatturatoPeriodo } from "@/lib/fatturazione/statisticheVendite";

const riga = (extra: Partial<RigaVendite> = {}): RigaVendite => ({ id: "1", origine: "nativa", numero: "1/26", data_emissione: "2026-10-01", tipo: "fattura", stato: "emessa", cliente_snapshot: { nome: "Mario", cognome: "Rossi", codice_fiscale: "RSSMRA80A01H501U" }, imponibile_totale: 100, iva_totale: 22, totale_documento: 122, importo_pagato: 0, ...extra });
describe("Registro vendite unico", () => {
  it.each([400, -400])("sottrae una NC anche se già negativa (%s)", value => expect(importoConSegno("credit_note", value)).toBe(-400));
  it("esclude bozze, annullate, proforma e autofatture dai ricavi", () => {
    for (const extra of [{ stato: "bozza" }, { stato: "draft" }, { stato: "annullata" }, { stato: "cancelled" }, { tipo: "autofattura" }, { tipo: "proforma" }]) expect(documentoNelRegistro(riga(extra))).toBe(false);
  });
  it.each(["TD02", "TD03", "acconto_fattura", "acconto_parcella", "nota_debito", "fattura_riepilogativa", "fattura_differita_b"])("include il documento di vendita %s", tipo => expect(documentoNelRegistro(riga({ tipo }))).toBe(true));
  it("unisce storico e nativo, netti IVA, senza bozze, NC o anno successivo gonfiati", () => {
    const docs = [riga(), riga({ id: "2", origine: "importata", tipo: "invoice", imponibile_totale: 200 }), riga({ id: "3", tipo: "nota_credito", imponibile_totale: -30 }), riga({ stato: "bozza", imponibile_totale: 999 }), riga({ data_emissione: "2027-01-01", imponibile_totale: 999 })];
    expect(fatturatoPeriodo(docs, "2026-01-01", "2027-01-01")).toEqual({ imponibile: 270, fatture: 2 });
    expect(conteggiPreparazione(docs).bozze).toBe(1);
  });
  it("deduplica solo la copia importata identica di un documento emesso", () => {
    const n = riga();
    expect(unisciRegistroVendite([n], [riga({ origine: "importata", tipo: "invoice" })])).toHaveLength(1);
    for (const extra of [{ numero: "2/26" }, { data_emissione: "2025-10-01" }, { totale_documento: 123 }, { cliente_snapshot: {} }, { tipo: "credit_note" }, { cliente_snapshot: { codice_fiscale: "ALTROCLIENTE" } }]) expect(unisciRegistroVendite([n], [riga({ origine: "importata", ...extra })])).toHaveLength(2);
    expect(unisciRegistroVendite([riga({ stato: "bozza" })], [riga({ origine: "importata" })])).toHaveLength(2);
  });
  it("non confonde fatture, acconti e note di debito con altri tipi fiscali", () => {
    const n = riga();
    for (const tipo of ["nota_debito", "TD05", "TD02"]) expect(unisciRegistroVendite([n], [riga({ id: "2", origine: "importata", tipo })])).toHaveLength(2);
    expect(unisciRegistroVendite([riga({ tipo: "nota_debito" })], [riga({ id: "2", origine: "importata", tipo: "TD05" })])).toHaveLength(1);
  });
  it.each([["fattura_pa", "TD01"], ["acconto_fattura", "TD02"], ["acconto_parcella", "TD03"], ["parcella", "TD06"], ["fattura_riepilogativa", "TD24"], ["fattura_accompagnatoria", "TD24"], ["fattura_differita_b", "TD25"]])("riconosce %s e %s come stesso tipo fiscale", (nativo, xml) => {
    expect(unisciRegistroVendite([riga({ tipo: nativo })], [riga({ id: "2", origine: "importata", tipo: xml })])).toHaveLength(1);
  });
  it("classifica per identità fiscale, mantiene persone omonime separate e non inventa insoluti storici", () => {
    const docs = [riga(), riga({ id: "2", origine: "importata", imponibile_totale: 200 }), riga({ id: "3", tipo: "nota_credito", imponibile_totale: -30 }), riga({ id: "4", cliente_snapshot: { nome: "Mario", cognome: "Rossi", codice_fiscale: "ALTRO" }, imponibile_totale: 50 })];
    const c = classificaClienti(docs, new Map([["1", 61], ["2", 244], ["3", 30]]), "2026-01-01", "2027-01-01", 10);
    expect(c).toHaveLength(2); expect(c[0]).toMatchObject({ nome: "Mario Rossi", fatturato: 270, daIncassare: 61 });
    expect(nomeIntestatario({ nome: "Maria", cognome: "Bianchi" })).toBe("Maria Bianchi");
  });
  it("paginazione oltre il limite e pagina esattamente piena", async () => {
    const fn = vi.fn().mockResolvedValueOnce({ data: [1, 2], error: null }).mockResolvedValueOnce({ data: [3, 4], error: null }).mockResolvedValueOnce({ data: [], error: null });
    expect(await tutteLePagine(fn, 2)).toEqual([1, 2, 3, 4]);
    expect(fn.mock.calls).toEqual([[0, 1], [2, 3], [4, 5]]);
  });
  it("non restituisce totali parziali se una pagina fallisce", async () => {
    const fn = vi.fn().mockResolvedValueOnce({ data: [1, 2], error: null }).mockResolvedValueOnce({ data: null, error: new Error("Rete") });
    await expect(tutteLePagine(fn, 2)).rejects.toThrow("Rete");
  });
});

describe("documento emesso", () => {
  it("lascia fuori bozze, annullati e i documenti che lo SDI ha rifiutato, sta ancora ricevendo o ha dato in errore", () => {
    for (const stato of ["bozza", "draft", "annullata", "cancelled", "rifiutata", "in_invio", "errore", null, ""]) {
      expect(isDocumentoEmesso(stato)).toBe(false);
    }
  });

  it("tiene tutti gli stati di un documento arrivato al cliente, nativo o importato", () => {
    for (const stato of ["emessa", "inviata_sdi", "consegnata", "accettata", "scaduta", "pagata", "parzialmente_pagata", "stornata", "issued", "paid"]) {
      expect(isDocumentoEmesso(stato)).toBe(true);
    }
  });

  it("esclude lo scarto SDI dal registro e conserva l’importata omonima emessa", () => {
    const scartata = riga({ stato: "pagata", sdi_stato: "NS", importo_pagato: 122 });
    const importata = riga({ origine: "importata", tipo: "invoice" });
    const nota = riga({ id: "nc", tipo: "nota_credito", imponibile_totale: -10, iva_totale: -2.20, totale_documento: -12.20 });
    const notaScartata = riga({ id: "nc-sc", tipo: "nota_credito", stato: "parzialmente_pagata", sdi_stato: " ns ", totale_documento: -30 });
    const fonti = unisciRegistroVendite([scartata, nota, notaScartata], [importata]);
    expect(fonti).toHaveLength(4);
    expect(fonti.filter(documentoNelRegistro)).toEqual([nota, importata]);
    expect(totaliVendite(fonti)).toEqual({ imponibile: 9000, iva: 1980, totale: 10980 });
    expect(isDocumentoEmesso("pagata", "RC")).toBe(true);
  });
});
