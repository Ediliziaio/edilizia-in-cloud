/// <reference types="node" />
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MODELLO_LETTURA_ACCURATA } from "../../../supabase/functions/_shared/sceltaModelloLettura.ts";
import { daVerificaDdt, perVerificaDdt } from "../../../supabase/functions/ai-ddt-analyzer/adattatore.ts";
const stato = vi.hoisted(() => ({ handler: null as null | ((req: Request) => Promise<Response>), router: vi.fn(), rimborso: vi.fn(), pagine: vi.fn(), conta: vi.fn(), accesso: vi.fn(), db: null as unknown, filtriStock: [] as unknown[][] }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({ requireAuth: async () => ({ userId: "u", supabaseAdmin: stato.db }), requireCompanyAccess: (...a: unknown[]) => stato.accesso(...a) }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({ getCorsHeaders: (): Record<string, string> => ({}), jsonResponse: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }), errorResponse: (message: string, status: number) => new Response(JSON.stringify({ error: message }), { status }) }));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: (...a: unknown[]) => stato.router(...a) }));
vi.mock("../../../supabase/functions/_shared/rimborsoAi.ts", () => ({ rimborsaAddebitoAi: (...a: unknown[]) => stato.rimborso(...a) }));
vi.mock("../../../supabase/functions/_shared/directAiLedger.ts", () => ({ buildStableAiIdempotencyKey: async () => "key" }));
vi.mock("../../../supabase/functions/_shared/documentoTestoPrima.ts", () => ({ testoDentroIlPdf: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/partiRiletturaDocumento.ts", () => ({ pagineDegliOriginali: (...a: unknown[]) => stato.conta(...a), partiPerRilettura: (...a: unknown[]) => stato.pagine(...a) }));
const item = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ description: "Cemento", quantity: 2.5, unit: "kg", unit_price: 10, code: "C1", barcode: "00123", ...extra });
const documento = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ supplier_name: "Fornitore", supplier_vat: null, ddt_number: "D-1", ddt_date: "2026-11-30", items: [item()], lettura: { completa: true, pagine_lette: [1], righe_rilevate: 1 }, ...extra });
const risposta = (d: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ content: JSON.stringify(d), rawResponse: { choices: [{ finish_reason: "stop" }] }, modelUsed: "test", totalTokens: 5, costBilledEur: 0.2, ledgerId: "l", ...extra });
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); stato.handler = null; stato.filtriStock = [];
  vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("Deno", { serve: (h: typeof stato.handler): void => { stato.handler = h; }, env: { get: (): undefined => undefined } });
  stato.rimborso.mockResolvedValue({ rimborsato: true }); stato.conta.mockResolvedValue(1); stato.pagine.mockResolvedValue([]); stato.accesso.mockResolvedValue(undefined);
  stato.db = { from: (table: string) => { expect(table).toBe("warehouse_stock");
    const q = { select: () => q, eq: (...a: unknown[]) => { stato.filtriStock.push(a); return q; }, limit: async () => ({ data: [{ id: "stock", name: "Cemento", barcode: "00123", internal_code: "C1", tracking_mode: "simple" }] }) }; return q;
  } };
});
afterEach(() => vi.unstubAllGlobals());
async function chiama(extra = {}) {
  await import("../../../supabase/functions/ai-ddt-analyzer/index.ts");
  const res = await stato.handler!(new Request("http://localhost/ddt", { method: "POST", body: JSON.stringify({ company_id: "co", file_base64: "ZmlsZQ==", mime: "image/jpeg", ...extra }) }));
  return { status: res.status, body: await res.json() };
}
it("normalizza numeri italiani senza perdere righe, codice e barcode né inventare unità", () => {
  const d = daVerificaDdt(perVerificaDdt(documento({ items: [item({ quantity: "1.234,50", unit_price: "€ 12,50" }), item({ quantity: null, unit: null, code: null })] })));
  expect(d.items).toEqual([item({ quantity: 1234.5, unit_price: 12.5 }), item({ quantity: null, unit: null, code: null })]);
});
it("il gestore vero preserva matching e tariffa ddt_ocr con una sola lettura completa", async () => {
  stato.router.mockResolvedValue(risposta(documento()));
  const r = await chiama({ warehouse_id: "w" }); expect(r.status).toBe(200); expect(stato.router).toHaveBeenCalledTimes(1);
  expect(stato.router.mock.calls[0][0].taskKey).toBe("ddt_ocr"); expect(r.body.extracted.items[0]).toEqual(item());
  expect(r.body.matches[0]).toMatchObject({ index: 0, stock_item_id: "stock", match_type: "barcode" });
  expect(stato.filtriStock).toEqual([["company_id", "co"], ["warehouse_id", "w"]]);
});
it("JSON troncato viene rimborsato, riletto accuratamente e tutte le righe vengono restituite", async () => {
  stato.router.mockResolvedValueOnce(risposta(documento(), { rawResponse: { choices: [{ finish_reason: "length" }] } }))
    .mockResolvedValueOnce(risposta(documento({ items: [item(), item({ code: "C2", quantity: 3 }), item({ code: "C3", quantity: 4 })], lettura: { completa: true, pagine_lette: [1], righe_rilevate: 3 } })));
  const r = await chiama(); expect(r.status).toBe(200); expect(stato.rimborso).toHaveBeenCalledTimes(1); expect(r.body.extracted.items).toHaveLength(3);
  expect(stato.router.mock.calls[1][0]).toMatchObject({ taskKey: "ddt_ocr", forceModel: MODELLO_LETTURA_ACCURATA, disableModelFallback: true });
  expect(r.body.ai_meta.cost_billed_eur).toBe(0.2);
});
it("recupera righe mancanti e propone una quantità discordante senza sovrascriverla", async () => {
  stato.router.mockResolvedValueOnce(risposta(documento({ lettura: { completa: true, pagine_lette: [1], righe_rilevate: 2 } })))
    .mockResolvedValueOnce(risposta(documento({ items: [item({ quantity: 9 }), item({ code: "C2", quantity: 3 })],
      lettura: { completa: true, pagine_lette: [1], righe_rilevate: 2 }, evidenze: [{ campo: "items.0.quantity", pagina: 1, testo: "9 kg" }] })));
  const r = await chiama(); expect(r.status).toBe(200); expect(r.body.extracted.items).toHaveLength(2);
  expect(r.body.extracted.items[0].quantity).toBe(2.5);
  expect(r.body.extracted.revisione.proposte).toMatchObject([{ campo: "items.0.quantity", prima: 2.5, dopo: 9 }]);
  expect(r.body.extracted.revisione.completa).toBe(false);
});
it("una quantità mancante viene riletta su pagina PDF indicata e mappata al campo flat", async () => {
  stato.conta.mockResolvedValue(2); stato.pagine.mockResolvedValue([{ type: "text", text: "SOLTANTO PAGINA ORIGINALE 2" }]);
  stato.router.mockResolvedValueOnce(risposta(documento({ items: [item({ quantity: null })], lettura: { completa: true, pagine_lette: [1, 2], righe_rilevate: 1 }, evidenze: [{ campo: "items.0.quantity", pagina: 2, testo: "2,5 kg" }] })))
    .mockResolvedValueOnce(risposta({ correzioni: [{ campo: "righe_merce.0.quantita", valore: "2,5", fonte: { pagina: 2, testo: "2,5 kg" } }] }));
  const r = await chiama({ mime: "application/pdf", file_name: "ddt.pdf" }); expect(r.status).toBe(200);
  expect(stato.pagine.mock.calls[0][1]).toEqual([2]); expect(stato.router.mock.calls[1][0].messages[1].content).toContainEqual({ type: "text", text: "SOLTANTO PAGINA ORIGINALE 2" });
  expect(r.body.extracted.items[0].quantity).toBe(2.5); expect(r.body.extracted.evidenze[0].campo).toBe("items.0.quantity");
});
it("un URL senza estensione resta intero in entrambe le letture, senza nuovi fetch", async () => {
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  stato.router.mockResolvedValueOnce(risposta(documento({ items: [item({ unit: null })] }))).mockResolvedValueOnce(risposta({ correzioni: [] }));
  const url = "https://storage.example.test/object/sign/ddt?token=test";
  const r = await chiama({ file_base64: null, mime: null, image_url: url }); expect(r.status).toBe(200);
  for (const [call] of stato.router.mock.calls) expect(call.messages[1].content).toContainEqual({ type: "image_url", image_url: { url, detail: "high" } });
  expect(fetch).not.toHaveBeenCalled(); expect(stato.conta).not.toHaveBeenCalled(); expect(stato.pagine).not.toHaveBeenCalled();
});
it("due risposte illeggibili non diventano un falso successo con righe vuote", async () => {
  stato.router.mockResolvedValue(risposta(null, { content: "nessun JSON" })); const r = await chiama();
  expect(r.status).toBe(502); expect(stato.router).toHaveBeenCalledTimes(2); expect(stato.rimborso).toHaveBeenCalledTimes(2);
});
