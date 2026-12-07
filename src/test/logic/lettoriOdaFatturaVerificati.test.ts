import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MODELLO_OCR } from "../../../supabase/functions/_shared/modelloOcr.ts";
const stato = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  risposte: [] as unknown[], router: vi.fn(), rimborso: vi.fn(), pagine: vi.fn(), permesso: vi.fn(), accesso: vi.fn(),
  inserimenti: [] as Record<string, unknown>[], cacheCancellate: [] as unknown[][], db: null as unknown,
  // Il gestore chiede al database se la fattura senza P.IVA è già registrata
  // (`fattura_ricevuta_doppione_senza_piva`). Il db finto deve saper rispondere:
  // senza `rpc` la chiamata non è una funzione, il gestore va in 500 e OGNI test
  // di questo file fallisce — non solo quello sui doppioni.
  rpc: vi.fn(async () => ({ data: [] as unknown[], error: null })),
}));
vi.mock("https://deno.land/x/xhr@0.1.0/mod.ts", () => ({}));
vi.mock("https://deno.land/std@0.190.0/http/server.ts", () => ({ serve: (h: typeof stato.handler) => { stato.handler = h; } }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({ requireAuth: async () => ({ userId: "u", supabaseAdmin: stato.db }), requireCompanyAccess: (...a: unknown[]) => stato.accesso(...a) }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({ getCorsHeaders: () => ({}), jsonResponse: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }), errorResponse: (message: string, status: number) => new Response(JSON.stringify({ error: message }), { status }) }));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/permessoDocumentoFiscale.ts", () => ({ puoCaricareFatturaRicevuta: (...a: unknown[]) => stato.permesso(...a) }));
vi.mock("../../../supabase/functions/_shared/storageAmmesso.ts", () => ({ BUCKET_OCR_FATTURA: [], valutaFile: () => ({ ok: true, conChiaveDiServizio: true }) }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: (...args: unknown[]) => stato.router(...args) }));
vi.mock("../../../supabase/functions/_shared/rimborsoAi.ts", () => ({ rimborsaAddebitoAi: (...args: unknown[]) => stato.rimborso(...args) }));
vi.mock("../../../supabase/functions/_shared/directAiLedger.ts", () => ({ buildStableAiIdempotencyKey: async () => "chiave-stabile" }));
vi.mock("../../../supabase/functions/_shared/documentoTestoPrima.ts", () => ({ testoDentroIlPdf: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/partiRiletturaDocumento.ts", () => ({ pagineDegliOriginali: async () => 1, partiPerRilettura: (...args: unknown[]) => stato.pagine(...args) }));
const ordine = (extra = {}) => ({ numero_documento: "O-7", data_documento: "2026-11-27", fornitore: { ragione_sociale: "Fornitore" },
  righe: [{ descrizione: "Cemento", quantita: 2.5, unita: "kg", prezzo_unitario: 10, importo: 25 }], lettura: { completa: true, pagine_lette: [1], righe_rilevate: 1 }, ...extra });
const fattura = (extra = {}) => ({ numero_fattura: "F-7", data_fattura: "2026-11-27", cedente: { ragione_sociale: "Fornitore", piva: "DE123456789" },
  imponibile_totale: 25, iva_totale: 5.5, totale_documento: 30.5, righe: [{ descrizione: "Cemento", quantita: 2.5, um: "kg", prezzo_unit: 10, totale_riga: 25 }],
  lettura: { completa: true, pagine_lette: [1], righe_rilevate: 1 }, ...extra });
const risposta = (dati: unknown, extra = {}) => ({ content: JSON.stringify(dati), rawResponse: { choices: [{ finish_reason: "stop" }] }, modelUsed: "test", totalTokens: 5, costBilledEur: 0.1, ledgerId: "ledger", ...extra });
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); stato.inserimenti = []; stato.cacheCancellate = []; stato.risposte = []; stato.handler = null;
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Deno", { serve: (h: typeof stato.handler) => { stato.handler = h; }, env: { get: (): undefined => undefined } });
  stato.db = { storage: { from: () => ({ download: async () => ({ data: new NodeBlob(["file"], { type: "image/jpeg" }) }), createSignedUrl: async () => ({ data: { signedUrl: "https://file.invalid/preview" } }) }) },
    rpc: (...a: unknown[]) => stato.rpc(...(a as [])),
    from: (table: string) => {
      if (table === "ai_response_cache") {
        const filtri: unknown[] = [];
        const d = { eq: (...f: unknown[]) => { filtri.push(f); return d; }, then: (resolve: (v: unknown) => void) => { stato.cacheCancellate.push(filtri); resolve({ error: null }); } };
        return { delete: () => d };
      }
      const q = { select: () => q, eq: () => q, in: () => q, limit: () => q,
        maybeSingle: async () => ({ data: table === "profiles" ? { company_id: "co" } : null }),
        insert: (r: Record<string, unknown>) => { stato.inserimenti.push(r); return q; }, single: async () => ({ data: { id: "inserita" } }) };
      return q;
    } };
  stato.router.mockImplementation(async () => stato.risposte.shift()); stato.rimborso.mockResolvedValue({}); stato.pagine.mockResolvedValue([]); stato.permesso.mockResolvedValue(true); stato.accesso.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());
async function chiama(tipo: "oda" | "fattura", extra = {}) {
  if (tipo === "oda") await import("../../../supabase/functions/oda-leggi-documento/index.ts");
  else await import("../../../supabase/functions/ai-fattura-ricevuta-ocr/index.ts");
  const body = tipo === "oda" ? { company_id: "co", document_base64: "ZmlsZQ==", mime_type: "image/jpeg", ...extra }
    : { company_id: "co", storage_path: "co/foto.jpg", mime_type: "image/jpeg", ...extra };
  const res = await stato.handler!(new Request("http://localhost/lettura", { method: "POST", headers: { Authorization: "Bearer test" }, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
it("ODA completo usa una sola lettura e conserva quantità decimale ed evidenze", async () => {
  stato.risposte = [risposta(ordine({ evidenze: [{ campo: "righe.0.quantita", pagina: 1, testo: "2,5 kg" }] }))];
  const r = await chiama("oda"); expect(r.status).toBe(200); expect(stato.router).toHaveBeenCalledTimes(1);
  expect(r.body.ordine.righe[0].quantita).toBe(2.5); expect(r.body.ordine.evidenze[0].testo).toBe("2,5 kg");
  expect(r.body.ordine.revisione.completa).toBe(true); expect(stato.inserimenti).toEqual([]);
});
it("ODA troncato rimborsa e usa un solo secondo tentativo accurato entro il budget", async () => {
  stato.rimborso.mockResolvedValue({rimborsato:true});
  stato.risposte = [risposta(ordine(), { rawResponse: { choices: [{ finish_reason: "length" }] } }), risposta(ordine())];
  const r = await chiama("oda"); expect(r.status).toBe(200); expect(stato.rimborso).toHaveBeenCalledTimes(1);
  expect(stato.router).toHaveBeenCalledTimes(2); expect(stato.router.mock.calls[1][0]).toMatchObject({ forceModel: MODELLO_OCR, disableModelFallback: true });
  expect(stato.router.mock.calls[1][0].params.timeoutMs).toBeLessThanOrEqual(135000);
  expect(r.body.ai_meta.cost_billed_eur).toBeCloseTo(.1);
});
it("fattura incompleta sospende auto_create e non inserisce dati da verificare", async () => {
  stato.risposte = [risposta(fattura({ righe: [{ descrizione: "Cemento", quantita: null, um: "kg" }] })), risposta({ correzioni: [] })];
  const r = await chiama("fattura", { auto_create: true }); expect(r.status).toBe(200);
  expect(r.body.auto_create_sospeso).toBe(true); expect(r.body.created_invoice_id).toBeNull(); expect(stato.inserimenti).toEqual([]);
  expect(r.body.controlli.da_verificare).toContain("righe.0.quantita");
});
it("fattura completa resta anteprima e mantiene cache/versione separate per tentativo", async () => {
  stato.risposte = [risposta(fattura())]; const r = await chiama("fattura"); expect(r.status).toBe(200); expect(stato.inserimenti).toEqual([]);
  expect(stato.router.mock.calls[0][0]).toMatchObject({ cacheTtlDays: 365, cacheSoloSeFinita: true });
  expect(stato.router.mock.calls[0][0].cacheKey).toContain("verificata_v2_0_completa");
});
it("fattura restituisce e registra quantità/importi italiani come numeri, conservando null", async () => {
  stato.risposte = [risposta(fattura({ imponibile_totale: "25,00", iva_totale: "5,50", totale_documento: "30,50",
    righe: [{ descrizione: "Cemento", quantita: "2,5", um: "kg", prezzo_unit: "10,00", totale_riga: "25,00", iva_pct: "22" }] }))];
  const r = await chiama("fattura", { auto_create: true }); expect(r.status).toBe(200);
  expect(r.body.extracted.righe[0]).toMatchObject({ quantita: 2.5, prezzo_unit: 10, totale_riga: 25, iva_pct: 22 });
  expect(stato.inserimenti[0]).toMatchObject({ imponibile_totale: 25, iva_totale: 5.5, totale_documento: 30.5, righe: [{ quantita: 2.5 }] });
});
it("fattura completa si registra solo se richiesto e il permesso è valido", async () => {
  stato.risposte = [risposta(fattura())]; const r = await chiama("fattura", { auto_create: true });
  expect(r.status).toBe(200); expect(stato.inserimenti).toHaveLength(1); expect(r.body.created_invoice_id).toBe("inserita");
});
it("il permesso fiscale negato impedisce auto_create anche dopo una lettura completa", async () => {
  stato.permesso.mockResolvedValue(false); stato.risposte = [risposta(fattura())];
  const r = await chiama("fattura", { auto_create: true }); expect(r.status).toBe(403); expect(stato.inserimenti).toEqual([]);
});
it("fattura JSON malformato terminato rimborsa e cancella solo la sua cache aziendale", async () => {
  stato.risposte = [risposta(null, { content: "{rotto" }), risposta(fattura())];
  const r = await chiama("fattura"); expect(r.status).toBe(200); expect(stato.rimborso).toHaveBeenCalledTimes(1);
  expect(stato.cacheCancellate).toHaveLength(1);
  const primaRichiesta = stato.router.mock.calls[0][0];
  const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(`fattura_ricevuta_ocr|${primaRichiesta.cacheKey}|${JSON.stringify(primaRichiesta.responseFormat)}`));
  const hash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
  expect(stato.cacheCancellate[0]).toEqual([["task_key", "fattura_ricevuta_ocr"], ["company_id", "co"], ["input_hash", hash]]);
  expect(stato.router).toHaveBeenCalledTimes(2);
});

it("fattura senza partita IVA non si registra automaticamente anche se le righe sono complete", async () => {
 stato.risposte=[risposta(fattura({cedente:{ragione_sociale:"Fornitore"}}))];
 const r=await chiama("fattura",{auto_create:true});expect(r.status).toBe(200);expect(r.body.auto_create_sospeso).toBe(true);expect(stato.inserimenti).toEqual([]);
});
