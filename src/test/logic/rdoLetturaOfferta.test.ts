import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ handler: null as null | ((r: Request) => Promise<Response>), router: vi.fn(), usi: 0 }));
const filtri: unknown[][] = [];
/** Che la riga si debba poter vedere lo prova funzioniColPermessoDiChiChiama.test.ts. */
vi.mock("../../../supabase/functions/_shared/permessoChiamante.ts", () => ({
  clientDelChiamante: () => ({}),
  richiediRigaVisibile: async (): Promise<void> => {},
}));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireCompanyAccess: async (): Promise<void> => undefined,
  requireAuth: async () => ({ userId: "u", supabaseAdmin: { from: (tabella: string) => {
    const q = { select: () => q, eq: (...a: unknown[]) => { filtri.push([tabella, ...a]); return q; },
      single: async () => ({ data: { id: "rs", rfq_id: "rfq", company_id: "co" }, error: null as null }),
      order: async () => ({ data: [{ id: "voce-1", descrizione: "Cemento", quantita: 2 }, { id: "voce-2", descrizione: "Sabbia", quantita: 1 }] }),
      gte: async () => ({ count: stato.usi }) };
    return q;
  } } }),
}));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({
  getCorsHeaders: () => ({}), jsonResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: (...a: unknown[]) => stato.router(...a) }));

beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks(); filtri.length = 0; stato.usi = 0;
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Deno", { serve: (h: typeof stato.handler) => { stato.handler = h; } });
  await import("../../../supabase/functions/rdo-ai-estrai-offerta/index.ts");
});
afterEach(() => vi.unstubAllGlobals());

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
const chiama = async (document_base64 = PNG) => {
  const r = await stato.handler!(new Request("http://localhost/rdo", { method: "POST", body: JSON.stringify({ rfq_supplier_id: "rs", document_base64 }) }));
  return { status: r.status, body: await r.json() };
};
const risponde = (righe: unknown[]) => stato.router.mockResolvedValue({ content: JSON.stringify({ righe, totale_documento: "1.234,50" }), totalTokens: 9 });

it("manda la foto col suo tipo vero e legge i numeri italiani", async () => {
  risponde([{ voce_numero: 1, voce_documento: "Cem.", prezzo_unitario: "12,50", confidenza: 90 }]);
  const r = await chiama();
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({ totale_documento: 1234.5, righe: [{ rfq_item_id: "voce-1", prezzo_unitario: 12.5, aliquota_iva: 22, confidenza: 90, nota: null }] });
  const chiamata = stato.router.mock.calls[0][0];
  expect(chiamata).toMatchObject({ modelloUnico: true, disableModelFallback: true });
  expect(chiamata.messages[1].content[1].image_url.url).toMatch(/^data:image\/png;base64,/);
  expect(chiamata).toMatchObject({ taskKey: "rdo_estrai_offerta", companyId: "co", userId: "u" });
});

it("prezzo negativo e voce abbinata due volte restano visibili ma non preselezionati", async () => {
  risponde([{ voce_numero: 1, prezzo_unitario: -5, confidenza: 95 }, { voce_numero: 2, prezzo_unitario: 3, confidenza: 95 }, { voce_numero: 2, prezzo_unitario: 4, confidenza: 95 }]);
  const { body } = await chiama();
  expect(body.righe.map((x: { prezzo_unitario: number }) => x.prezzo_unitario)).toEqual([null, 3, 4]);
  expect(body.righe.every((x: { confidenza: number; nota: string }) => x.confidenza < 60 && x.nota)).toBe(true);
});

it("risposta illeggibile, file di altro tipo e limite giornaliero danno errori distinti", async () => {
  stato.router.mockResolvedValue({ content: "non riesco" });
  expect(await chiama()).toMatchObject({ status: 502, body: { code: "lettura_non_riuscita" } });
  stato.router.mockClear();
  expect((await chiama(Buffer.from("testo semplice").toString("base64"))).status).toBe(400);
  stato.usi = 20;
  expect((await chiama()).status).toBe(429);
  expect(stato.router).not.toHaveBeenCalled();
  expect(filtri).toContainEqual(["ai_call_ledger", "task_key", "rdo_estrai_offerta"]);
});
