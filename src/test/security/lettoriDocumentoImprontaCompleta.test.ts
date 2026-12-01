import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  handler: null as null | ((req: Request) => Promise<Response>),
  router: vi.fn(), access: vi.fn(), db: null as unknown, company: "company-a", user: "user-a",
}));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({ requireAuth: async () => ({ userId: state.user, supabaseAdmin: state.db }), requireCompanyAccess: (...args: unknown[]) => state.access(...args) }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({
  getCorsHeaders: () => ({}), jsonResponse: (body: unknown, status: number) => new Response(JSON.stringify(body), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: (...args: unknown[]) => state.router(...args) }));
vi.mock("../../../supabase/functions/_shared/erroriAi.ts", () => ({ erroreAiPerUtente: (): null => null, letturaNonRiuscita: () => ({ body: {}, status: 422 }) }));
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); state.handler = null; state.company = "company-a"; state.user = "user-a";
  vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("Deno", { serve: (fn: typeof state.handler) => { state.handler = fn; } });
  state.db = {
    rpc: vi.fn(async () => ({ data: true })),
    from: (table: string) => {
      const query = {
        select: () => query, eq: () => query, is: () => query, order: () => query, limit: () => query,
        maybeSingle: async () => ({ data: table === "profiles" ? { company_id: state.company } : { id: "order-a", order_code: "A", description: "Test" } }),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [] }).then(resolve),
      }; return query;
    },
  };
  state.router.mockResolvedValue({ content: JSON.stringify({ rapportini: [], avvisi: [], importo: 12, data: "2026-11-30", tipo: "pasto", esercente: "Test" }), modelUsed: "test", totalTokens: 10, costBilledEur: 0 });
});
afterEach(() => { vi.unstubAllGlobals(); });
async function readRapportini(files: Array<{ base64: string; mime?: string; name?: string }>, testo = "", order = "order-a") {
  await import("../../../supabase/functions/ai-rapportini-da-documento/index.ts");
  const response = await state.handler!(new Request("https://local.test/rapportini", { method: "POST", body: JSON.stringify({ company_id: state.company, order_id: order, files, testo }) }));
  expect(response.status).toBe(200); return state.router.mock.calls.at(-1)![0];
}
async function readScontrino(base64: string, mime = "image/jpeg") {
  await import("../../../supabase/functions/campo-scontrino-leggi/index.ts");
  const response = await state.handler!(new Request("https://local.test/scontrino", { method: "POST", body: JSON.stringify({ base64, mime, company_id: "ignored-client-company" }) }));
  expect(response.status).toBe(200); return state.router.mock.calls.at(-1)![0];
}
describe("Rapportini: SHA completo nel vero handler", () => {
  it("file di uguale prefisso4000 e lunghezza ma coda diversa restano distinti", async () => {
    const prefix = "A".repeat(4000), a = await readRapportini([{ base64: `${prefix}AQID`, name: "r.pdf" }]), b = await readRapportini([{ base64: `${prefix}BAUG`, name: "r.pdf" }]);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey);
    expect(b.messages[1].content[1].file.file_data).toBe(`data:application/pdf;base64,${prefix}BAUG`);
  });
  it("testo oltre4000 diverso cambia identità senza modificare il payload letto", async () => {
    const prefix = "Lavoro ".repeat(600), a = await readRapportini([], `${prefix}giorno1`), b = await readRapportini([], `${prefix}giorno2`);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey); expect(b.messages[1].content[0].text).toContain(`${prefix}giorno2`);
  });
  it("retry identico conserva chiave e scope azienda/utente/commessa", async () => {
    const file = [{ base64: "A".repeat(4000) + "AQID", name: "r.pdf" }];
    const a = await readRapportini(file, "Test"), retry = await readRapportini(file, "Test"); expect(a.idempotencyKey).toBe(retry.idempotencyKey);
    const keys = [a.idempotencyKey, (await readRapportini(file, "Test", "order-b")).idempotencyKey];
    state.company = "company-b"; keys.push((await readRapportini(file, "Test")).idempotencyKey);
    state.company = "company-a"; state.user = "user-b"; keys.push((await readRapportini(file, "Test")).idempotencyKey);
    expect(new Set(keys).size).toBe(4); expect(a).toMatchObject({ taskKey: "rapportini_da_documento", companyId: "company-a", userId: "user-a" });
  });
  it("identità comprende MIME, nome e ordine dei file realmente inoltrati", async () => {
    const file = { base64: "AQID", mime: "application/pdf", name: "r.pdf" };
    const keys = [(await readRapportini([file])).idempotencyKey,
      (await readRapportini([{ ...file, mime: "image/jpeg" }])).idempotencyKey,
      (await readRapportini([{ ...file, name: "altro.pdf" }])).idempotencyKey,
      (await readRapportini([file, { ...file, base64: "BAUG" }])).idempotencyKey,
      (await readRapportini([{ ...file, base64: "BAUG" }, file])).idempotencyKey];
    expect(new Set(keys).size).toBe(5);
  });
});
describe("Scontrino: SHA completo nel vero handler", () => {
  it("foto stessa lunghezza e primi6000caratteri ma coda diversa hanno chiavi diverse", async () => {
    const prefix = "A".repeat(6000), a = await readScontrino(`${prefix}AQID`), b = await readScontrino(`${prefix}BAUG`);
    expect(a.idempotencyKey).not.toBe(b.idempotencyKey); expect(b.messages[1].content[1].image_url.url).toBe(`data:image/jpeg;base64,${prefix}BAUG`);
  });
  it("retry mantiene chiave e MIMEeffettivo resta parte dell'identità", async () => {
    const photo = "A".repeat(6000) + "AQID", a = await readScontrino(photo), retry = await readScontrino(photo), png = await readScontrino(photo, "image/png");
    expect(a.idempotencyKey).toBe(retry.idempotencyKey); expect(a.idempotencyKey).not.toBe(png.idempotencyKey);
    expect(a.idempotencyKey.split(":")[0]).toMatch(/^campo_scontrino_[a-f0-9]{64}$/);
  });
  it("azienda è quella del profilo e scope azienda/utente restano separati", async () => {
    const keys = [(await readScontrino("AQID")).idempotencyKey]; state.company = "company-b"; keys.push((await readScontrino("AQID")).idempotencyKey);
    state.company = "company-a"; state.user = "user-b"; keys.push((await readScontrino("AQID")).idempotencyKey);
    expect(new Set(keys).size).toBe(3); expect(state.router.mock.calls[0][0]).toMatchObject({ companyId: "company-a", userId: "user-a", taskKey: "campo_scontrino" });
  });
});
