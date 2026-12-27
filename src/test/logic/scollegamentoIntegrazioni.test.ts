import { afterEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto } from "../helpers/dbFinto";

const contesto = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => contesto.client }));
vi.mock("../../../supabase/functions/_shared/encryption.ts", () => ({
  getEncryptionKey: () => "k", encrypt: async () => "prova", decrypt: async () => "prova",
}));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({
  getPlatformSetting: async () => "prova",
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const casi = [
  { funzione: "gbp-oauth", provider: "google_business", passi: ["gbp_connections:delete", "integrations:update"] },
  { funzione: "google-ads-oauth", provider: "google_ads", passi: ["google_ads_connections:delete", "integrations:update"] },
  { funzione: "meta-api-proxy", provider: "meta", passi: [
    "integrations:update", "integration_credentials:delete", "meta_lead_forms:update", "integration_audit_log:insert",
  ] },
];

const dettaglio = "dettaglio-riservato";
async function scollega({ funzione, provider }: typeof casi[number], guasto?: string) {
  vi.resetModules();
  const runtime = denoFinto({ SUPABASE_URL: "https://finto", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s" });
  vi.stubGlobal("Deno", runtime.deno);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Rete disabilitata"); }));
  const db = new DbFinto({
    profiles: [{ id: "u", company_id: "a" }],
    integrations: [{ id: "i", company_id: "a", provider, status: "connected" }],
    integration_credentials: [{ integration_id: "i", access_token_encrypted: "prova" }],
    meta_lead_forms: [{ integration_id: "i", company_id: "a", status: "active" }],
    gbp_connections: [{ company_id: "a" }],
    google_ads_connections: [{ company_id: "a" }],
  });
  if (guasto) db.erroriProssimi[guasto] = dettaglio;
  contesto.client = {
    from: (tabella: string) => {
      if (guasto === "eccezione" && tabella === "integrations") throw new Error(dettaglio);
      return db.client.from(tabella);
    },
    auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null as null }) },
  };
  const percorso = `../../../supabase/functions/${funzione}/index.ts`;
  await import(/* @vite-ignore */ percorso);
  const risposta = await runtime.gestore()(new Request("https://finto/f?action=disconnect", {
    method: "POST",
    headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "disconnect", company_id: "a", integration_id: "i" }),
  }));
  expect(fetch).not.toHaveBeenCalled();
  const scritture = db.operazioni
    .filter(op => op.modo !== "select" && op.tabella !== "meta_api_rate_limit")
    .map(op => `${op.tabella}:${op.modo}`);
  return { status: risposta.status, corpo: await risposta.json(), scritture };
}

for (const caso of casi) {
  describe(caso.funzione, () => {
    it("conferma solo dopo tutte le scritture", async () => {
      const risultato = await scollega(caso);
      expect(risultato).toEqual({
        status: 200, corpo: caso.provider === "meta" ? { success: true } : { ok: true }, scritture: caso.passi,
      });
    });

    caso.passi.forEach((passo, indice) => {
      it(`si ferma senza esporre dettagli se fallisce ${passo}`, async () => {
        const { status, corpo, scritture } = await scollega(caso, passo);
        expect(status).toBe(500);
        expect(corpo).toEqual({ error: expect.any(String), partial: indice > 0 });
        expect(corpo.error).not.toContain(dettaglio);
        expect(scritture).toEqual(caso.passi.slice(0, indice + 1));
      });
    });
  });
}

it("protegge i dettagli anche quando il client solleva un’eccezione", async () => {
  const { status, corpo } = await scollega(casi[0], "eccezione");
  expect(status).toBe(500);
  expect(corpo).toEqual({ error: expect.any(String), partial: true });
  expect(corpo.error).not.toContain(dettaglio);
});
