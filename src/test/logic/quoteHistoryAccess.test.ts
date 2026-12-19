// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto } from "../helpers/edgeFinto";
const env = vi.hoisted(() => ({
  admin: null as unknown as DbMinimo,
  caller: null as unknown as DbMinimo,
  access: vi.fn(),
}));
vi.mock(
  "https://esm.sh/@supabase/supabase-js@2",
  () => ({ createClient: () => env.caller }),
);
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "user", supabaseAdmin: env.admin }),
  requireCompanyAccess: env.access,
}));
const company_id = "11111111-1111-1111-1111-111111111111",
  quote_id = "22222222-2222-2222-2222-222222222222";
const q = { id: quote_id, company_id, created_by: "creator" };
let handle: (r: Request) => Promise<Response>;
beforeEach(async () => {
  vi.resetModules();
  env.caller = new DbMinimo();
  env.admin = new DbMinimo();
  env.caller.tabelle.quotes = [q];
  const row = {
    company_id,
    "metadata->>quote_id": quote_id,
    id: "log",
    metadata: { quote_sender_name: "Ada", secret: "hidden" },
    template_type: "quote_pdf_semplice",
    status: "sent",
    recipient: "test@example.org",
    sent_at: "2026-01-01",
  };
  env.admin.tabelle.email_delivery_log = [
    row,
    { ...row, company_id: "other" },
    { ...row, "metadata->>quote_id": "other" },
    { ...row, template_type: "invoice" },
  ];
  const d = denoFinto({
    SUPABASE_URL: "https://example.invalid",
    SUPABASE_ANON_KEY: "fixture",
  });
  vi.stubGlobal("Deno", d.finto);
  const path = "../../../supabase/functions/quote-send-history/index.ts";
  await import(/* @vite-ignore */ path);
  handle = d.gestore() as typeof handle;
});
afterEach(() => {
  vi.unstubAllGlobals();
});
function history() {
  return handle(
    new Request("https://example.invalid", {
      method: "POST",
      body: JSON.stringify({ company_id, quote_id }),
    }),
  );
}
it("accesso aziendale negato", async () => {
  env.access.mockRejectedValueOnce(new Response("", { status: 403 }));
  expect((await history()).status).toBe(403);
});
it.each([null, { ...q, company_id: "other" }, {
  ...q,
  deleted_at: "2026-01-01",
}])(
  "blocca preventivi esclusi dalla visibilità, di altra azienda o eliminati %#",
  async (r) => {
    env.caller.tabelle.quotes = r ? [r] : [];
    const spy = vi.spyOn(env.admin, "from");
    expect((await history()).status).toBe(404);
    expect(spy).not.toHaveBeenCalled();
  },
);
it("solo invii pertinenti e senza metadati interni", async () => {
  const result = await history();
  expect(result.status).toBe(200);
  const data = await result.json();
  expect(data.invii).toHaveLength(1);
  expect(data.invii[0].mittente).toBe("Ada");
  expect(JSON.stringify(data)).not.toContain("hidden");
});
