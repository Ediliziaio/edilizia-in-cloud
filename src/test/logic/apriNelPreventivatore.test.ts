import { beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ quote: {} as Record<string, unknown>, copia: null as unknown, scritture: [] as Array<{ t: string; op: string; v: Record<string, unknown> }> }));
const computo = vi.hoisted(() => ({ salva: vi.fn(async () => ({})), leggi: vi.fn(async (): Promise<unknown> => null) }));
vi.mock("@/lib/computo/cloudComputo", () => ({ salvaComputoCloud: computo.salva, leggiComputoCloud: computo.leggi, ConflittoComputoCloud: class extends Error {} }));
vi.mock("@/integrations/supabase/client", () => {
  const da = (t: string) => {
    let op = "select";
    const b: Record<string, unknown> = {};
    let origine = false;
    for (const k of ["is", "order", "limit"]) b[k] = () => b;
    b.eq = (k: string) => { origine ||= k === "origine_quote_id"; return b; };
    b.select = () => b;
    b.insert = (v: Record<string, unknown>) => { op = "insert"; stato.scritture.push({ t, op, v }); return b; };
    b.update = (v: Record<string, unknown>) => { op = "update"; stato.scritture.push({ t, op, v }); return b; };
    b.single = async (): Promise<unknown> => ({ data: stato.quote, error: null });
    b.maybeSingle = async (): Promise<unknown> => ({ data: origine ? stato.copia : null, error: null });
    b.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: [{ id: "x" }], error: null as unknown }).then(ok);
    return b;
  };
  return { supabase: { from: da, rpc: async (t: string, v: Record<string, unknown>) => { stato.scritture.push({ t, op: "rpc", v }); return { error: null as unknown }; } } };
});
import { apriNelPreventivatore, mestiereDelPreventivo } from "@/lib/quotes/apriNelPreventivatore";

const ID = "bfab092a-e5e4-4995-976f-74046a8d5b89";
const riga = (p: Record<string, unknown>) => ({ company_id: "a", quote_id: ID, name: "Fornitura", description: "Materiali", quantity: 1, unit_price: 100, unit_of_measure: "corpo", discount_percent: 0, vat_rate: 22, is_optional: false, mostra_nel_pdf: true, line_total: 100, item_type: "materiale", prezzo_acquisto: 60, ...p });
const quote = (p: Record<string, unknown> = {}, righe = [riga({}), riga({ name: "Posa", item_type: "manodopera", prezzo_acquisto: 40 })]): Record<string, unknown> => ({
  id: ID, company_id: "a", quote_number: "PRV-1", title: "Bagno", client_name: "Giorgia", client_company: null, client_email: null, client_phone: null,
  indirizzo_lavori: "Via X", contact_id: null, customer_id: null, client_tipo: null, client_fiscal_code: null, client_vat_number: null, terms_and_conditions: null,
  discount_percent: 0, discount_amount: 0, prezzo_manuale: null, total: 244, vat_amount: 44, source: "sito", status: "scaduto", updated_at: "u1",
  tipo_lavoro: "bagno", opportunity_id: null, payment_phases: null, quote_items: righe, conteggio: [{ count: righe.length }], ...p });
const scritto = (t: string) => stato.scritture.filter((s) => s.t === t).map((s) => s.v);

beforeEach(() => { stato.scritture = []; stato.copia = null; stato.quote = quote(); computo.salva.mockClear(); computo.leggi.mockReset().mockResolvedValue(null); });

describe("«Modifica» porta il classico nel preventivatore nuovo", () => {
  it("un bagno va in Bagni con lo stesso numero, gli stessi prezzi e costi", async () => {
    expect(await apriNelPreventivatore(ID, "a", () => true)).toEqual({ percorso: `/azienda/bagni/${ID}/modifica`, pagamentiDaRifare: false });
    expect(scritto("bgn_progetti")[0]).toMatchObject({ id: ID, code: "PRV-1", iva_pct: 22, totale: 244, origine_quote_id: ID });
    expect(scritto("computo_salva_atomico")[0].p_righe).toMatchObject([
      { prezzo_unitario: 100, costo_materiali: 60, costo_manodopera: 0 }, { prezzo_unitario: 100, costo_materiali: 0, costo_manodopera: 40 }]);
    expect(scritto("quotes")).toEqual([{ source: `modulo:bagni:${ID}` }]);
  });
  it("senza il preventivatore del mestiere va nel computo", async () => {
    expect((await apriNelPreventivatore(ID, "a", () => false)).percorso).toContain(`bozza=${ID}`);
    expect(computo.salva).toHaveBeenCalledOnce();
    expect(scritto("quotes")).toEqual([{ source: `modulo:computo:${ID}` }]);
  });
  it("un rifiutato riparte da bozza, così si può rimandare", async () => {
    stato.quote = quote({ status: "rifiutata" });
    await apriNelPreventivatore(ID, "a", () => true);
    expect(scritto("quotes")[0]).toMatchObject({ status: "bozza" });
  });
  it.each(["accettata", "convertita", "annullata"])("%s non si tocca", async (status) => {
    stato.quote = quote({ status });
    await expect(apriNelPreventivatore(ID, "a", () => true)).rejects.toThrow();
    expect(stato.scritture).toEqual([]);
  });
  it("se il totale non torna non scrive niente", async () => {
    stato.quote = quote({ total: 250 });
    await expect(apriNelPreventivatore(ID, "a", () => true)).rejects.toThrow("Copia interrotta");
    expect(stato.scritture).toEqual([]);
    expect(computo.salva).not.toHaveBeenCalled();
  });
  it("già portato: apre e basta", async () => {
    stato.quote = quote({ source: `modulo:bagni:${ID}` });
    expect((await apriNelPreventivatore(ID, "a", () => true)).percorso).toBe(`/azienda/bagni/${ID}/modifica`);
    expect(stato.scritture).toEqual([]);
  });
  it("porta le rate nel mestiere e nel computo, e avvisa solo se non si possono riprodurre", async () => {
    const rate = [{ label: "Acconto alla firma", percent: 30, amount: 73.2 }, { label: "Al SAL 2", amount: 81.34 }, { label: "Saldo a fine lavori", amount: 89.46 }];
    stato.quote = quote({ payment_phases: rate });
    expect((await apriNelPreventivatore(ID, "a", () => true)).pagamentiDaRifare).toBe(false);
    expect(scritto("bgn_progetti")[0].piano_pagamento).toMatchObject({ modo: "sal", righe: [
      { percent: 30, evento: "firma_contratto" }, { percent: 33.34, evento: "sal_numero", numero: 2 }, { percent: 36.66, evento: "fine_lavori" }] });
    expect((await apriNelPreventivatore(ID, "a", () => false)).pagamentiDaRifare).toBe(false);
    expect((computo.salva.mock.calls[0] as unknown[])[3]).toMatchObject({ pianoPagamenti: { rate: [{ percentuale: "30" }, { numero: 2 }, { evento: "fine_lavori" }] } });
    stato.quote = quote({ payment_phases: [{ label: "Acconto", percent: 30 }] });
    expect((await apriNelPreventivatore(ID, "a", () => true)).pagamentiDaRifare).toBe(true);
  });
  it("vuoto si apre vuoto nel suo preventivatore; con IVA mista va nel computo", async () => {
    stato.quote = quote({ total: 0, vat_amount: 0 }, []);
    expect((await apriNelPreventivatore(ID, "a", () => true)).percorso).toContain("/bagni/");
    expect(scritto("computo_salva_atomico")).toEqual([]);
    stato.quote = quote({ total: 232, vat_amount: 32 }, [riga({}), riga({ vat_rate: 10 })]);
    expect((await apriNelPreventivatore(ID, "a", () => true)).percorso).toContain("bozza=");
  });
  it("se da questo preventivo c'è già un progetto uguale continua lì, se è diverso ne fa uno suo", async () => {
    stato.copia = { id: "11111111-1111-4111-8111-111111111111", totale: 244 };
    expect((await apriNelPreventivatore(ID, "a", () => true)).percorso).toBe("/azienda/bagni/11111111-1111-4111-8111-111111111111/modifica");
    expect(scritto("bgn_progetti")).toEqual([{ code: "PRV-1" }]);
    expect(scritto("computo_salva_atomico")).toEqual([]);
    expect(scritto("quotes")).toEqual([{ source: "modulo:bagni:11111111-1111-4111-8111-111111111111" }]);
    stato.scritture = []; stato.copia = { id: "11111111-1111-4111-8111-111111111111", totale: 300 };
    expect((await apriNelPreventivatore(ID, "a", () => true)).percorso).toContain(ID);
    expect(scritto("bgn_progetti")[0]).not.toHaveProperty("origine_quote_id");
  });
  it("riconosce il mestiere dal tipo di lavoro", () => {
    const si = () => true;
    expect(mestiereDelPreventivo("rifacimento_tetto", si)?.chiave).toBe("tetti");
    expect(mestiereDelPreventivo("Pavimentazione in resina", si)?.chiave).toBe("pav");
    expect(mestiereDelPreventivo("facciata", si)).toBeNull();
    expect(mestiereDelPreventivo(null, si)).toBeNull();
  });
});
