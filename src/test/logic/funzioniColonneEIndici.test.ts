/**
 * I gestori VERI con un database che rifiuta le colonne inesistenti e gli `onConflict` senza indice, come fa produzione:
 * chat di assistenza, approvazione delle campagne Meta, posta in arrivo, sincronizzazione Google Ads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto } from "../helpers/dbFinto";
import { clienteSevero } from "../helpers/clienteSevero";

const c = vi.hoisted(() => ({ client: null as unknown, serve: null as unknown, ai: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => c.client }));
vi.mock("https://esm.sh/@supabase/supabase-js@2.43.4", () => ({ createClient: () => c.client }));
vi.mock("https://deno.land/x/xhr@0.1.0/mod.ts", () => ({}));
vi.mock("https://deno.land/std@0.190.0/http/server.ts", () => ({ serve: (g: unknown) => { c.serve = g; } }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: c.ai }));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({
  checkPaymentMethod: async () => ({ allowed: false, message: "carta mancante" }), gateAiPayment: async (): Promise<null> => null,
}));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({ getPlatformSetting: async () => "token-di-prova" }));
vi.mock("../../../supabase/functions/_shared/encryption.ts", () => ({ getEncryptionKey: () => "k", encrypt: async (v: string) => v, decrypt: async (v: string) => v }));

const A = "azienda-a";
let db: DbFinto;
type Gestore = (r: Request) => Promise<Response>;

async function carica(funzione: string): Promise<Gestore> {
  vi.resetModules();
  c.serve = null;
  const finto = denoFinto({ SUPABASE_URL: "https://finto", SUPABASE_ANON_KEY: "a", SUPABASE_SERVICE_ROLE_KEY: "s", INBOUND_EMAIL_SECRET: "prova" });
  vi.stubGlobal("Deno", finto.deno);
  const percorso = `../../../supabase/functions/${funzione}/index.ts`;
  await import(/* @vite-ignore */ percorso);
  return (c.serve as Gestore | null) ?? finto.gestore();
}
const chiama = (g: Gestore, corpo: unknown, testate: Record<string, string> = {}) =>
  g(new Request("https://finto/f", { method: "POST", headers: { Authorization: "Bearer t", "Content-Type": "application/json", ...testate }, body: JSON.stringify(corpo) }));

beforeEach(() => {
  db = new DbFinto({
    profiles: [{ id: "u1", company_id: A, first_name: "Anna", last_name: "Bianchi" }],
    user_roles: [{ user_id: "u1", role: "company_admin" }],
  });
  c.client = {
    ...clienteSevero(db, {
      google_ads_campaigns: ["company_id,google_campaign_id"],
      // email_inbox: solo indici parziali, che un onConflict non può usare.
    }),
    rpc: async () => ({ data: true, error: null as unknown }),
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "anna@esempio.it" } }, error: null as unknown }) },
  };
  c.ai.mockReset().mockResolvedValue({ content: "Ciao, ecco come fare.", modelUsed: "m" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("chat di assistenza", () => {
  const apri = () => carica("support-ai-chat");
  const domanda = { action: "chat", conversation: [{ role: "user", content: "Come creo una commessa?" }] };

  it("risponde a chi ha un'azienda", async () => {
    const r = await chiama(await apri(), domanda);
    expect(r.status).toBe(200);
  });
  it("il ticket porta nome e cognome", async () => {
    const r = await chiama(await apri(), { action: "escalate", conversation: [], titolo: "Aiuto", descrizione: "Non va", priorita: "alta" });
    expect(r.status).toBe(200);
    expect(JSON.stringify(db.righe("support_messages"))).toContain("Anna Bianchi");
  });
  it("una lettura fallita non diventa «azienda non trovata»", async () => {
    const g = await apri();
    db.erroriProssimi["profiles:select"] = "database non raggiungibile";
    expect((await chiama(g, domanda)).status).toBe(503);
  });
});

describe("approvazione delle campagne Meta", () => {
  const apri = () => carica("meta-ads-approval-decide");
  beforeEach(() => { db.tabelle.meta_campaigns = [{ id: "camp", company_id: A, name: "Infissi", status: "review", meta_campaign_id: null }]; });

  it("l'amministratore approva la proposta della sua azienda", async () => {
    const r = await chiama(await apri(), { company_id: A, campaign_id: "camp", decision: "approve" });
    expect(r.status).toBe(200);
    expect(db.righe("meta_campaigns")[0]).toMatchObject({ status: "draft", approved_by: "u1" });
  });
  it("chi è di un'altra azienda resta fuori", async () => {
    db.righe("profiles")[0].company_id = "azienda-b";
    const r = await chiama(await apri(), { company_id: A, campaign_id: "camp", decision: "approve" });
    expect(r.status).toBe(403);
    expect(db.righe("meta_campaigns")[0].status).toBe("review");
  });
});

describe("posta in arrivo", () => {
  const apri = () => carica("email-triage-ai");
  const email = (to: string) => ({ from: { email: "cliente@esempio.it" }, to, subject: "Preventivo", text: "Vorrei un preventivo", message_id: "<m1>" });
  const testate = { "x-inbound-secret": "prova" };
  beforeEach(() => {
    db.tabelle.companies = [{ id: A, email: "info@rossiserramenti.it", inbound_email_address: null }, { id: "azienda-b", email: "mario@gmail.com", inbound_email_address: null }];
    db.rifiuta = (t, r) => t === "email_inbox" && db.righe(t).some((e) => e.message_id === r.message_id && e.company_id === r.company_id)
      ? { code: "23505", message: "duplicate key" } : null;
  });

  it("l'email si salva; la stessa, riconsegnata, è un doppione e non un errore", async () => {
    const g = await apri();
    expect((await chiama(g, email("ufficio@rossiserramenti.it"), testate)).status).toBe(202);
    expect(db.righe("email_inbox")).toHaveLength(1);
    const seconda = await chiama(g, email("ufficio@rossiserramenti.it"), testate);
    expect(await seconda.json()).toEqual({ status: "duplicate_skipped" });
    expect(db.righe("email_inbox")).toHaveLength(1);
  });
  it("una casella gmail non dice di quale azienda è la posta, e nemmeno un dominio di due aziende", async () => {
    const g = await apri();
    expect((await chiama(g, email("altro@gmail.com"), testate)).status).toBe(404);
    db.righe("companies").push({ id: "azienda-c", email: "sede2@rossiserramenti.it", inbound_email_address: null });
    expect((await chiama(g, email("ufficio@rossiserramenti.it"), testate)).status).toBe(404);
  });
});

describe("sincronizzazione delle campagne Google Ads", () => {
  it("legge la spesa giornaliera dal conto dell'azienda senza modificare le campagne", async () => {
    db.tabelle.google_ads_connections = [{ id: "conn", company_id: A, customer_id: "123", status: "connected",
      customer_currency_code: "EUR", access_token_encrypted: "t", token_expires_at: "2099-01-01T00:00:00Z" }];
    const g = await carica("google-ads-sync-campaigns");
    const api = vi.fn(async (_url: string, o: { body: string }) => new Response(JSON.stringify([{
      results: o.body.includes("segments.date") ? [{ campaign: { id: "77" }, segments: { date: "2026-01-06" }, metrics: { costMicros: "12500000" } }]
        : [{ customer: { currencyCode: "EUR" }, campaign: { id: "77", name: "Bagni" } }],
    }])));
    vi.stubGlobal("fetch", api);
    const richiesta = { action: "spesa", company_id: A, date_start: "2026-01-05", date_end: "2026-01-06" };
    expect((await chiama(g, { ...richiesta, date_start: "2026-02-31" })).status).toBe(400);
    expect(api).not.toHaveBeenCalled();
    const res = await chiama(g, richiesta);
    expect(await res.json()).toMatchObject({ cliente: "123", valuta: "EUR", giorni: [{ codice: "77", giorno: "2026-01-06", micros: 12500000 }] });
    expect(api.mock.calls[1][0]).toContain("/customers/123/");
    expect(api.mock.calls[1][1].body).toContain("segments.date BETWEEN '2026-01-05' AND '2026-01-06'");
    expect(db.righe("google_ads_campaigns")).toHaveLength(0);
  });

  it("salva le campagne nelle colonne vere, le aggiorna al giro dopo e dice quante ne ha saltate", async () => {
    db.tabelle.google_ads_connections = [{ id: "conn", company_id: A, customer_id: "1", access_token_encrypted: "t", token_expires_at: "2099-01-01T00:00:00Z" }];
    const g = await carica("google-ads-sync-campaigns");
    let nome = "Bagni";
    vi.stubGlobal("fetch", async (_u: string, o: { body: string }) => new Response(JSON.stringify([{
      results: o.body.includes("metrics.") ? [{ campaign: { id: "77" }, metrics: { impressions: "10", clicks: "2", costMicros: "5000000" } }] : [
        { campaign: { id: "77", name: nome, status: "ENABLED", advertisingChannelType: "SEARCH" }, campaignBudget: { amountMicros: "12500000" } },
        { campaign: { id: "78", name: "Nuovo canale", status: "ENABLED", advertisingChannelType: "DEMAND_GEN" } },
      ],
    }])));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const prima = await chiama(g, {});
    expect(await prima.json()).toMatchObject({ ok: true, campaigns: 1, saltate: 1 });
    nome = "Bagni Milano";
    await chiama(g, {});
    expect(db.righe("google_ads_campaigns")).toEqual([expect.objectContaining({
      company_id: A, google_campaign_id: "77", name: "Bagni Milano", status: "active", advertising_channel: "SEARCH", daily_budget_cents: 1250,
      raw: expect.objectContaining({ risultati: expect.objectContaining({ clicks: 2, cost_micros: 5000000 }) }),
    })]);
  });
});

describe("controllo AI del contratto", () => {
  beforeEach(() => {
    db.tabelle.contratti_documents = [{ id: "k1", company_id: A, order_id: "o1", numero_contratto: "1", contenuto_md: "testo" }];
    db.tabelle.orders = [{ id: "o1", company_id: A, description: "Bagno", total_amount: 1000 }];
    // Dal 27/12 la funzione chiede se chi la chiama vede la commessa.
    db.tabelle.orders_visibili = [{ id: "o1", company_id: A }];
    db.tabelle.computo_uploads = [
      { id: "cu1", company_id: A, order_id: "o1", stato: "contrattuale", created_at: "2026-01-01T00:00:00Z" },
      { id: "cu2", company_id: A, order_id: "o2", stato: "contrattuale", created_at: "2026-02-01T00:00:00Z" },
    ];
    db.tabelle.computo_voci_estratte = [
      { id: "v1", company_id: A, computo_upload_id: "cu1", descrizione_breve: "Massetto", quantita: 10, prezzo_unitario_computo: 30, importo_computo: 300 },
      { id: "v2", company_id: A, computo_upload_id: "cu2", descrizione_breve: "Tetto", quantita: 1, prezzo_unitario_computo: 9000, importo_computo: 9000 },
    ];
    c.ai.mockResolvedValue({ content: "{}", modelUsed: "m" });
  });
  const apri = () => carica("ai-contratto-review");

  it("manda all'AI le voci del computo di quella commessa, non quelle delle altre", async () => {
    const r = await chiama(await apri(), { company_id: A, contratto_id: "k1" });
    expect(await r.json()).toMatchObject({ success: true, contesto_review: { voci_computo_count: 1 } });
    expect(c.ai.mock.calls[0][0].messages[1].content).toContain('"totale_voci_computo_eur": 300');
  });
  it("se le voci non si leggono si ferma prima di chiamare l'AI", async () => {
    const g = await apri();
    db.erroriProssimi["computo_voci_estratte:select"] = "guasto";
    expect((await chiama(g, { company_id: A, contratto_id: "k1" })).status).toBe(503);
    expect(c.ai).not.toHaveBeenCalled();
  });
});
