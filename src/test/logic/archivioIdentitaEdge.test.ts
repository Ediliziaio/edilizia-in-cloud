// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  gestore: null as null | ((req: Request) => Promise<Response>),
  rpc: vi.fn(),
  rete: vi.fn(),
}));
vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({
  serveConMetricheRapida: (_nome: string, gestore: typeof f.gestore) => { f.gestore = gestore; },
}));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({ requireAuth: async () => ({ userId: "utente" }) }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({ getCorsHeaders: () => ({}) }));
vi.mock("../../../supabase/functions/_shared/chiamataInterna.ts", () => ({}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({
  createClient: () => ({
    rpc: f.rpc,
    from: () => {
      const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: (): { data: null; error: null } => ({ data: null, error: null }) };
      return q;
    },
  }),
}));

const azienda = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const invia = (azione: string, atteso?: string | null) => f.gestore!(new Request("https://test.invalid", {
  method: "POST", body: JSON.stringify({ azione, azienda, id: atteso }),
}));

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "test" } });
  vi.stubGlobal("fetch", f.rete);
  const percorso = "../../../supabase/functions/esporta-tutto/index.ts";
  await import(/* @vite-ignore */ percorso);
});
beforeEach(() => {
  f.rpc.mockReset().mockResolvedValueOnce({ data: true, error: null });
  f.rete.mockReset().mockResolvedValue(new Response(null, { status: 202 }));
});
afterAll(() => vi.unstubAllGlobals());

it.each([
  ["annulla", id], ["avvia", null], ["annulla_verificata", null],
  ["avvia_verificata", undefined], ["annulla_verificata", "non valido"],
] as const)("rifiuta il comando non verificabile %s con %s", async (azione, atteso) => {
  expect((await invia(azione, atteso)).status).toBe(409);
  expect(f.rpc).toHaveBeenCalledOnce();
  expect(f.rete).not.toHaveBeenCalled();
});

it.each(["avvia", "annulla"])("un conflitto su %s non avvia il lavoro", async (azione) => {
  f.rpc.mockResolvedValueOnce({ data: null, error: null });
  expect((await invia(azione + "_verificata", id)).status).toBe(409);
  expect(f.rpc).toHaveBeenLastCalledWith("esporta_tutto_comando", {
    p_azienda: azienda, p_utente: "utente", p_azione: azione, p_atteso: id,
  });
  expect(f.rete).not.toHaveBeenCalled();
});

it("solo l’avvio confermato fa partire il passo per la nuova richiesta", async () => {
  f.rpc.mockResolvedValueOnce({ data: id, error: null });
  expect((await invia("avvia_verificata", null)).status).toBe(200);
  expect(f.rpc).toHaveBeenLastCalledWith("esporta_tutto_comando", expect.objectContaining({ p_atteso: null }));
  expect(f.rete).toHaveBeenCalledOnce();
  expect(JSON.parse(f.rete.mock.calls[0][1].body)).toEqual({ azione: "passo", id });
});

it("mantiene il controllo di accesso prima di eseguire il comando", async () => {
  f.rpc.mockReset().mockResolvedValueOnce({ data: false, error: null });
  expect((await invia("annulla_verificata", id)).status).toBe(403);
  expect(f.rpc).toHaveBeenCalledOnce();
  expect(f.rpc).toHaveBeenCalledWith("esporta_tutto_consentita", { p_azienda: azienda, p_utente: "utente" });
  expect(f.rete).not.toHaveBeenCalled();
});
