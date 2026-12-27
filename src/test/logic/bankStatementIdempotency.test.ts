/// <reference types="node" />
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  router: vi.fn(),
  access: vi.fn(),
  db: null as unknown,
  company: "company-a",
  user: "user-a",
}));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: state.user, supabaseAdmin: state.db }),
  requireCompanyAccess: (...args: unknown[]) => state.access(...args),
}));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({
  getCorsHeaders: (): Record<string, string> => ({}),
  jsonResponse: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  errorResponse: (message: string, status: number) => new Response(JSON.stringify({ error: message }), { status }),
}));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: (...args: unknown[]) => state.router(...args) }));
vi.mock("../../../supabase/functions/_shared/erroriAi.ts", () => ({ erroreAiPerUtente: (): null => null }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  state.handler = null;
  state.company = "company-a";
  state.user = "user-a";
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Deno", { serve: (handler: typeof state.handler) => { state.handler = handler; } });
  state.db = {
    from: (table: string) => {
      expect(table).toBe("bank_accounts");
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: { id: "account-a", company_id: state.company, is_manual: true }, error: null as null }),
      };
      return query;
    },
  };
  state.access.mockResolvedValue(undefined);
  state.router.mockResolvedValue({
    content: JSON.stringify({ transactions: [{ date: "2026-11-30", description: "Movimento di prova", amount: -25 }] }),
    modelUsed: "test-model",
    totalTokens: 20,
  });
});
afterEach(() => vi.unstubAllGlobals());

async function parse(file: string, account = "account-a", mime = "application/pdf") {
  await import("../../../supabase/functions/ai-bank-statement-parser/index.ts");
  const response = await state.handler!(new Request("http://localhost/bank-statement", {
    method: "POST",
    body: JSON.stringify({ account_id: account, file_base64: file, mime_type: mime }),
  }));
  expect(response.status).toBe(200);
  expect((await response.json()).transactions).toEqual([{ date: "2026-11-30", description: "Movimento di prova", amount: -25 }]);
  return state.router.mock.calls[state.router.mock.calls.length - 1]![0];
}

it("due estratti con gli stessi primi 4000 caratteri e movimenti successivi diversi hanno identità distinte", async () => {
  const commonHeader = "A".repeat(4000);
  const first = await parse(commonHeader + "AQID");
  const second = await parse(commonHeader + "BAUG");
  expect(first.idempotencyKey).not.toBe(second.idempotencyKey);
  expect(first).toMatchObject({ taskKey: "bank_statement_ocr", companyId: "company-a", userId: "user-a" });
  expect(second.messages[1].content[1]).toEqual({ type: "file", file: { filename: "estratto-conto.pdf", file_data: `data:application/pdf;base64,${commonHeader}BAUG` } });
});

it("manda le foto come immagini e normalizza il MIME del PDF senza cambiare modello",async()=>{
  const image=await parse('AQID','account-a','image/jpeg');
  expect(image.messages[1].content[1]).toEqual({type:'image_url',image_url:{url:'data:image/jpeg;base64,AQID'}});
  const pdf=await parse('AQID','account-a','APPLICATION/PDF; charset=binary');
  expect(pdf.messages[1].content[1]).toEqual({type:'file',file:{filename:'estratto-conto.pdf',file_data:'data:application/pdf;base64,AQID'}});
  expect(pdf.taskKey).toBe('bank_statement_ocr');
});

it("ripetere lo stesso estratto completo mantiene la chiave di addebito stabile", async () => {
  const file = "A".repeat(4000) + "AQID";
  const first = await parse(file);
  const retry = await parse(file);
  expect(retry.idempotencyKey).toBe(first.idempotencyKey);
  expect(first.idempotencyKey).toMatch(/^bank_statement_ocr_[a-f0-9]{64}:ocr-haiku-5\.5-v1$/);
});

it("la medesima lettura resta distinta per conto, azienda e utente", async () => {
  const file = "A".repeat(4000) + "AQID";
  const keys = [(await parse(file)).idempotencyKey, (await parse(file, "account-b")).idempotencyKey];
  state.company = "company-b";
  keys.push((await parse(file)).idempotencyKey);
  state.company = "company-a";
  state.user = "user-b";
  keys.push((await parse(file)).idempotencyKey);
  expect(new Set(keys).size).toBe(4);
  expect(state.access).toHaveBeenCalledWith(state.db, "user-a", "company-a", {}, { soloInterni: true });
  expect(state.access).toHaveBeenCalledWith(state.db, "user-b", "company-a", {}, { soloInterni: true });
});

it("un estratto di cinque pagine si legge a blocchi, col periodo passato avanti, e i saldi vengono controllati", async () => {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 5; i++) pdf.addPage();
  const blocco = (dati: unknown) => ({ content: JSON.stringify(dati), modelUsed: "test-model", totalTokens: 20 });
  state.router
    .mockResolvedValueOnce(blocco({ transactions: [{ date: "2026-12-01", description: "Bonifico", amount: 100 }], saldo_iniziale: 50, periodo: "01/12/2026 - 31/12/2026", confidenza_estrazione: "alta" }))
    .mockResolvedValueOnce(blocco({ transactions: [{ date: "2026-12-20", description: "Spesa", amount: "30,00-" }, { date: null, description: "Macchiata", amount: 5 }], saldo_finale: 120, confidenza_estrazione: "media" }));
  await import("../../../supabase/functions/ai-bank-statement-parser/index.ts");
  const r = await state.handler!(new Request("http://localhost/bank-statement", { method: "POST",
    body: JSON.stringify({ account_id: "account-a", file_base64: Buffer.from(await pdf.save()).toString("base64"), mime_type: "application/pdf" }) }));
  expect(await r.json()).toMatchObject({
    transactions: [{ amount: 100 }, { date: "2026-12-20", amount: -30 }], confidenza_estrazione: "media",
    lettura: { pagine_totali: 5, pagine_mancanti: [], righe_scartate: 1 }, quadratura: { quadra: true, differenza: 0 },
  });
  const [primo, secondo] = state.router.mock.calls.map(([c]) => c);
  expect(secondo.messages[1].content[0].text).toContain("pagine 4-5 di 5");
  expect(secondo.messages[1].content[0].text).toContain("01/12/2026 - 31/12/2026");
  expect(primo.idempotencyKey).not.toBe(secondo.idempotencyKey);
});
