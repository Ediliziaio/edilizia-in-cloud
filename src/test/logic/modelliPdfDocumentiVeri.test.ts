import { beforeEach, describe, expect, it, vi } from "vitest";
type Filtro = [string, ...unknown[]];
const m = vi.hoisted(() => ({ righe: {} as Record<string, unknown[]>, chiamate: [] as { tabella: string; filtri: Filtro[] }[], errore: null as unknown }));
// Un client che risponde con le righe date e tiene nota dei filtri. Qualunque scrittura fa fallire la prova.
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabella: string) => {
    const filtri: Filtro[] = [];
    m.chiamate.push({ tabella, filtri });
    const risposta = (uno = false) => Promise.resolve({ data: uno ? m.righe[tabella]?.[0] ?? null : m.righe[tabella] ?? [], error: m.errore });
    const q: Record<string, unknown> = new Proxy({}, {
      get: (_, nome: string) => {
        if (nome === "then") return (ok: never, ko: never) => risposta().then(ok, ko);
        if (["insert", "update", "upsert", "delete"].includes(nome)) throw new Error("l'anteprima non deve scrivere");
        return (...a: unknown[]) => { filtri.push([nome, ...a]); return nome === "single" || nome === "maybeSingle" ? risposta(true) : q; };
      },
    });
    return q;
  };
  return { supabase: { from, rpc: async (): Promise<{ data: null; error: null }> => ({ data: null, error: null }) } };
});
import { elencaDocumentiVeri, leggiDocumentoVero } from "@/lib/modelliPdf/documentiVeri";
import { TIPI_MODELLI_PDF } from "@/lib/modelliPdf/catalogo";

const viaggio = { id: "r1", order_id: "o1", data: "2026-12-10", numero: 2, stato: "confermato", righe: 2, n_trasporti: 2 };
const lavori = { id: "r2", order_id: "o1", data: "2026-12-09", numero: 1, stato: "bozza", righe: 3, n_trasporti: 1 };
const commessa = { id: "o1", order_code: "C-001", client_name: "Rossi", deleted_at: null as string | null };

describe("Un tuo documento nell'anteprima", () => {
  beforeEach(() => { m.righe = {}; m.chiamate = []; m.errore = null; });

  it("ogni tipo chiede solo i documenti dell'azienda aperta, con un tetto", async () => {
    for (const tipo of TIPI_MODELLI_PDF) {
      m.chiamate = [];
      expect(await elencaDocumentiVeri("azienda-a", tipo)).toEqual([]);
      const [{ filtri }] = m.chiamate;
      expect(filtri, tipo).toContainEqual(["eq", "company_id", "azienda-a"]);
      expect(filtri.some(([n]) => n === "limit"), tipo).toBe(true);
    }
  });
  it("i viaggi stanno in «Trasporti», le altre giornate in «Rendiconto giornaliero»", async () => {
    m.righe = { v_rendiconti_giornalieri: [viaggio, lavori], orders: [commessa] };
    expect(await elencaDocumentiVeri("a", "trasporti")).toEqual([{ id: "r1", nome: "n. 2 · C-001 · Rossi · 10/12/2026" }]);
    expect(await elencaDocumentiVeri("a", "rendiconto_giorno")).toEqual([{ id: "r2", nome: "n. 1 · C-001 · Rossi · 09/12/2026" }]);
    expect(await elencaDocumentiVeri("a", "rendiconto_periodo")).toEqual([{ id: "o1|2026-12", nome: "C-001 · Rossi · 12/2026" }]);
  });
  it("le commesse nel cestino non si propongono", async () => {
    m.righe = { v_rendiconti_giornalieri: [lavori], orders: [{ ...commessa, deleted_at: "2026-12-01" }] };
    expect(await elencaDocumentiVeri("a", "rendiconto_giorno")).toEqual([]);
  });
  it("se la lettura fallisce lo dice, non mostra un elenco vuoto", async () => {
    m.errore = { message: "giù" };
    await expect(elencaDocumentiVeri("a", "materiali")).rejects.toThrow("Non riesco a leggere i tuoi documenti");
  });
  it("una richiesta d'offerta vera esce col fornitore, la commessa e le righe, senza prezzi", async () => {
    m.righe = {
      supplier_rfq_suppliers: [{ id: "f1", rfq_id: "q1", supplier_id: "s1", condizioni_pagamento: "60 giorni", suppliers: { name: "Fornitore Vero", email: "x@esempio.invalid", vat_number: "123" } }],
      supplier_rfqs: [{ rfq_number: "RDO-7", created_at: "2026-12-01T10:00:00Z", order_id: "o1", orders: { order_code: "C-001", work_address: "Via Vera 1" }, descrizione: "Per il tetto", note: null }],
      supplier_rfq_items: [{ descrizione: "Tegole", quantita: 300, unita_misura: "pz" }],
    };
    const c = await leggiDocumentoVero({ id: "a", name: "A" }, "richiesta", "f1", "giorno");
    expect(c).toMatchObject({ genere: "operativo", documento: { tipo: "richiesta", numero: "RDO-7", commessa: "C-001", pagamento: "60 giorni", note: "Per il tetto",
      destinatario: { nome: "Fornitore Vero", partitaIva: "123" }, righe: [{ descrizione: "Tegole", quantita: 300, prezzo: null }] } });
  });
  it("un documento che si stampa con un altro modello non si mostra sotto quello sbagliato", async () => {
    m.righe = {
      purchase_orders: [{ id: "p1", oda_number: "ODA-1", supplier_id: "s1", suppliers: { name: "F" }, document_details: { tipo: "servizi" } }],
      purchase_order_items: [],
    };
    await expect(leggiDocumentoVero({ id: "a", name: "A" }, "materiali", "p1", "giorno")).rejects.toThrow("altro modello PDF");
    await expect(leggiDocumentoVero({ id: "a", name: "A" }, "servizi", "p1", "giorno")).resolves.toMatchObject({ genere: "operativo" });
  });
  it("un rapportino vero si legge senza chiedere costi, con le sue fasi", async () => {
    m.righe = {
      campo_rapportini: [{ id: "x", company_id: "a", order_id: "o1", user_id: "u", data_lavoro: "2026-12-10", fasi_lavorate: [{ phase_id: "f1" }] }],
      order_work_phases: [{ id: "f1", name: "Massetti" }],
    };
    const c = await leggiDocumentoVero({ id: "a", name: "A" }, "rapportino", "x", "giorno");
    expect(c).toMatchObject({ genere: "rapportino", report: { id: "x" }, attorno: { phases: [{ id: "f1", name: "Massetti" }], warnings: [] } });
    const colonne = String(m.chiamate.find((q) => q.tabella === "campo_rapportini")!.filtri.find(([n]) => n === "select")![1]);
    expect(colonne).not.toMatch(/costo_manodopera|presenze_registrate|\*/);
  });
});
