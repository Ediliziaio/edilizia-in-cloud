import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { benvenuto } from "../../../supabase/functions/_shared/waPersonale";
const { auth, resolve, authorize } = vi.hoisted(() => ({
  auth: vi.fn(),
  resolve: vi.fn(),
  authorize: vi.fn(),
}));
vi.mock(
  "../../../supabase/functions/_shared/auth",
  () => ({ requireAuth: auth, requireCompanyAccess: vi.fn() }),
);
vi.mock(
  "../../../supabase/functions/_shared/amministraAzienda",
  () => ({ amministraAzienda: authorize }),
);
vi.mock(
  "../../../supabase/functions/_shared/headers",
  () => ({ corsHeaders: {} }),
);
vi.mock(
  "../../../supabase/functions/whatsapp-ai-processor/identity",
  () => ({ resolveIdentity: resolve }),
);
let handler: (req: Request) => Promise<Response>;
const fetchMock = vi.fn();
beforeAll(async () => {
  vi.stubGlobal("Deno", {
    serve: (fn: typeof handler) => {
      handler = fn;
    },
    env: { get: () => "https://example.invalid" },
  });
  vi.stubGlobal("fetch", fetchMock);
  await import("../../../supabase/functions/whatsapp-personale/index");
});
afterAll(() => vi.unstubAllGlobals());
const phone = "393331111111", sender = "393332222222";
async function simula(
  {
    meta = false,
    sospeso = false,
    duplicato = false,
    admin = true,
    cambiato = false,
    approvato = true,
  } = {},
) {
  fetchMock.mockReset().mockResolvedValue(
    Response.json({ success: true, meta_message_id: "demo" }),
  );
  authorize.mockResolvedValue(admin);
  resolve.mockResolvedValue({
    matched: true,
    employee_id: "1",
    role_grants: ["ddt.write"],
  });
  const rows: Record<string, unknown> = {
    rpc: [{ chiave: "e:1", dip: "1", telefono: phone }],
    wa_personale_accessi: sospeso ? [{ modo: "sospeso" }] : [],
    ai_whatsapp_numbers: [{
      id: "l",
      provider: meta ? "meta" : "openwa",
      numero: sender,
      webhook_verified: true,
      stato: "active",
    }],
    company_openwa_sessions: { phone: sender },
    wa_meta_templates: {
      status: approvato ? "APPROVED" : "PENDING",
      components_json: [{ type: "BODY", text: "Scrivi a {{1}}" }],
      template_language: "it",
    },
  };
  function query(table: string) {
    const q = {
      data: rows[table],
      eq: () => q,
      order: () => q,
      is: () => q,
      select: () => q,
      in: () => q,
      limit: () => q,
      maybeSingle: () => q,
      insert: () => ({ error: duplicato ? { code: "23505" } : null }),
      update: () => q,
      match: () => q,
    };
    return q;
  }
  auth.mockResolvedValue({
    userId: "u",
    supabaseAdmin: { from: query, rpc: () => query("rpc") },
  });
  return handler(
    new Request("https://example.invalid", {
      method: "POST",
      body: JSON.stringify({
        company_id: "a",
        key: "e:1",
        action: "invite",
        confirm: true,
        line: "l",
        sender,
        phone,
        preview: cambiato
          ? "vecchio"
          : meta
          ? "Scrivi a +" + sender
          : benvenuto(sender, ["ddt.write"]),
      }),
    }),
  );
}
describe("Benvenuto al personale", () => {
  it("Locale invia una volta il testo mostrato", async () => {
    expect(await (await simula()).json()).toEqual({ stato: "accettato" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      to: phone,
      text: benvenuto(sender, ["ddt.write"]),
    });
  });
  it("Meta usa il modello con il numero operativo", async () => {
    expect((await simula({ meta: true })).status).toBe(200);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      to: phone,
      template: { name: "silvio_benvenuto", variables: { "1": "+" + sender } },
    });
  });
  it.each([{ sospeso: true }, { duplicato: true }, { admin: false }, {
    cambiato: true,
  }, { meta: true, approvato: false }])(
    "blocca invii non validi %o",
    async (opts) => {
      expect((await simula(opts)).status).toBeGreaterThanOrEqual(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
