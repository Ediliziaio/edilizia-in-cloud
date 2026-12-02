import { beforeEach, describe, expect, it, vi } from "vitest";
import { caricaRegistroVendite } from "@/lib/fatturazione/caricaRegistroVendite";

const mock = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.rpc } }));

const nativa = (id: string) => ({ origine: "nativa", dati: {
  id, numero: id, data_emissione: "2026-12-01", tipo: "fattura", stato: "emessa",
  cliente_snapshot: {}, imponibile_totale: 100, iva_totale: 22, totale_documento: 122, importo_pagato: 0,
} });

beforeEach(() => mock.rpc.mockReset());

describe("Registro vendite in un'unica lettura", () => {
  it("conserva oltre mille documenti senza combinare pagine lette in momenti diversi", async () => {
    mock.rpc.mockResolvedValue({ data: Array.from({ length: 1501 }, (_, i) => nativa(String(i))), error: null });
    const righe = await caricaRegistroVendite("azienda");
    expect(righe).toHaveLength(1501);
    expect(new Set(righe.map(r => r.id)).size).toBe(1501);
    expect(righe.reduce((sum, r) => sum + r.totale_documento, 0)).toBe(1501 * 122);
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("fattura_registro_vendite_snapshot", { p_company: "azienda" });
  });

  it("distingue un registro vuoto da una risposta incompleta", async () => {
    mock.rpc.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: null, error: null });
    expect(await caricaRegistroVendite("azienda")).toEqual([]);
    await expect(caricaRegistroVendite("azienda")).rejects.toThrow("Registro vendite non disponibile");
  });

  it("non restituisce somme parziali o usa letture precedenti se la verifica fallisce", async () => {
    mock.rpc.mockResolvedValue({ data: [nativa("a")], error: new Error("Documenti da verificare") });
    await expect(caricaRegistroVendite("azienda")).rejects.toThrow("Documenti da verificare");
    expect(mock.rpc).toHaveBeenCalledTimes(1);
  });

  it("mantiene distinti i due archivi anche se un documento storico conserva lo stesso UUID", async () => {
    mock.rpc.mockResolvedValue({ data: [nativa("id-comune"), { origine: "importata", dati: {
      id: "id-comune", invoice_number: "ALTRO-NUMERO", issue_date: "2026-12-01", document_type: "invoice", status: "issued",
      subtotal: 100, tax_amount: 22, total: 122, paid_amount: 0,
    } }], error: null });
    const righe = await caricaRegistroVendite("azienda");
    expect(righe.map(r => r.origine)).toEqual(["nativa", "importata"]);
    expect(righe.reduce((sum, r) => sum + r.totale_documento, 0)).toBe(244);
  });

  it("conserva entrambe le fonti quando numero, data, controparte e importi coincidono", async () => {
    const numerata = nativa("nativa");
    mock.rpc.mockResolvedValue({ data: [
      { ...numerata, dati: { ...numerata.dati, numero: "42", cliente_snapshot: { partita_iva: "123" } } },
      { origine: "importata", dati: {
        id: "importata", invoice_number: "42", issue_date: "2026-12-01", document_type: "invoice", status: "issued",
        client_vat_number: "123", subtotal: 100, tax_amount: 22, total: 122, paid_amount: 0,
      } },
    ], error: null });
    const righe = await caricaRegistroVendite("azienda");
    expect(righe.map(r => [r.origine, r.totale_documento])).toEqual([["nativa", 122], ["importata", 122]]);
  });

  it.each([null, undefined, "", "  ", "non disponibile", true, Number.POSITIVE_INFINITY])("non converte un'IVA sconosciuta in zero: %s", async iva => {
    mock.rpc.mockResolvedValue({ data: [nativa("valida"), { origine: "importata", dati: {
      id: "incompleta", invoice_number: "2", issue_date: "2026-12-01", document_type: "invoice", status: "issued",
      subtotal: 100, tax_amount: iva, total: 122, paid_amount: 0,
    } }], error: null });
    await expect(caricaRegistroVendite("azienda")).rejects.toThrow("Importi del registro vendite da verificare");
  });

  it("accetta uno zero esplicito e non tratta una bozza incompleta come un importo emesso", async () => {
    const zero = nativa("zero"); zero.dati.iva_totale = 0;
    mock.rpc.mockResolvedValue({ data: [zero, { origine: "nativa", dati: { id: "bozza", tipo: "fattura", stato: "bozza" } }], error: null });
    const righe = await caricaRegistroVendite("azienda");
    expect(righe).toHaveLength(2);
    expect(righe[0].iva_totale).toBe(0);
    expect(righe[1]).toMatchObject({
      imponibile_totale: null, iva_totale: null, totale_documento: null, importo_pagato: null,
    });
  });

  it("mantiene lo scarto SDI con un incasso reale anche quando gli importi fiscali sono ignoti", async () => {
    mock.rpc.mockResolvedValue({ data: [nativa("valida"), {
      origine: "nativa", dati: {
        ...nativa("scartata").dati, stato: "pagata", sdi_stato: " ns ",
        imponibile_totale: null, iva_totale: null, totale_documento: null, importo_pagato: 122,
      },
    }], error: null });
    const righe = await caricaRegistroVendite("azienda");
    expect(righe[1]).toMatchObject({
      imponibile_totale: null, iva_totale: null, totale_documento: null, importo_pagato: 122,
    });
  });

  it.each(["pagata", "rifiutata"])("sospende un incasso ignoto sullo scarto SDI con stato %s", async (stato) => {
    mock.rpc.mockResolvedValue({ data: [{
      origine: "nativa", dati: {
        ...nativa("scartata").dati, stato, sdi_stato: " NS ", importo_pagato: null,
      },
    }], error: null });
    await expect(caricaRegistroVendite("azienda")).rejects.toThrow("Importi del registro vendite da verificare");
  });
});
