// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const { invia, admin } = vi.hoisted(() => ({
  invia: vi.fn().mockResolvedValue({ ok: true }),
  admin: { from: vi.fn(), rpc: vi.fn() },
}));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "test", supabaseAdmin: admin }),
  requireRole: async () => {},
}));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: invia }));
vi.mock("../../../supabase/functions/_shared/outreachMailboxSend.ts", () => ({
  isNativeProvider: () => true, sendViaNativeSender: invia,
}));

let handler: (req: Request) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal("Deno", { serve: (fn: typeof handler) => { handler = fn; }, env: { get: (): undefined => undefined } });
  const percorso = "../../../supabase/functions/outreach-send-single/index.ts";
  await import(percorso);
});
afterAll(() => vi.unstubAllGlobals());

it.each([
  ["dominio escluso", 409], ["disiscritto", 409], ["errore lettura", 503],
  ["email cambiata", 409], ["più destinatari", 400], ["consentito", 200],
] as const)("invio manuale con provider simulato, %s", async (caso, stato) => {
  invia.mockClear();
  admin.from.mockImplementation((table: string) => ({
    or() { return this; }, select() { return this; }, eq() { return this; }, is() { return this; }, ilike() { return this; },
    maybeSingle: () => ({ data: table === "outreach_sender_accounts"
      ? { status: "active", email: "da@example.org" } : { email: "diverso@example.org" } }),
    limit: (): { data: object[] | null; error?: object } => {
      if (caso === "errore lettura") return { error: {}, data: null };
      const bloccato = table === "outreach_suppression" ? caso === "dominio escluso" : caso === "disiscritto";
      return { data: bloccato ? [{}] : [] };
    },
    insert: vi.fn(),
  }));
  const res = await handler(new Request("https://example.org", {
    method: "POST", body: JSON.stringify({
      to: caso === "più destinatari" ? "a@example.org,b@example.org" : "a@example.org",
      sender_account_id: "s", html: "Prova", contact_id: caso === "email cambiata" ? "c" : null,
    }),
  }));
  expect(res.status).toBe(stato);
  expect(invia).toHaveBeenCalledTimes(stato === 200 ? 1 : 0);
});
