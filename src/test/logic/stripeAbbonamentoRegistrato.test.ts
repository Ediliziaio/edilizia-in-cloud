/**
 * Pagamento dell'abbonamento: la riga di company_subscriptions deve nascere, una sola volta, e un errore deve restare
 * visibile (evento «error», risposta 500, Stripe riconsegna). Fino al 25/12/2026 l'upsert falliva con 42P10 in silenzio.
 * Gira il gestore vero del webhook; Stripe è finto (helpers/stripeFinto.ts), nessuna chiamata esce.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, denoFinto } from "../helpers/dbFinto";
import { clienteSevero } from "../helpers/clienteSevero";
import { registraAbbonamento, type RigaAbbonamento } from "../../../supabase/functions/_shared/registraAbbonamento";

const c = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => c.client }));
vi.mock("../../../supabase/functions/_shared/withMetrics.ts", () => ({ conMetriche: (_n: string, g: unknown) => g }));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({ getPlatformSetting: async () => "finta" }));
vi.mock("../../../supabase/functions/_shared/referralStripe.ts", () => ({ ReferralStripeSchemaUnavailable: class extends Error {}, syncReferralStripeEvent: async (): Promise<void> => {} }));
vi.mock("../../../supabase/functions/_shared/platformAutomation.ts", () => ({ emitPlatformEvent: async (): Promise<void> => {}, PLATFORM_EVENTS: {} }));
vi.mock("../../../supabase/functions/_shared/capiPlatform.ts", () => ({ sendPlatformCapiEvent: async (): Promise<void> => {} }));
vi.mock("../../../supabase/functions/_shared/notificaInterna.ts", () => ({ notificaInterna: async (): Promise<void> => {} }));
vi.mock("../../../supabase/functions/_shared/systemEmail.ts", () => ({
  sendSystemEmail: async (): Promise<void> => {}, getCompanyAdminContact: async (): Promise<null> => null, formatEur: String, formatDateIt: String,
}));

const A = "azienda-a";
const INIZIO = 1_766_620_800;
let db: DbFinto;
let statoStripe: string;
let gestore: (r: Request) => Promise<Response>;

const evento = (id: string, metadata: Record<string, string> = { company_id: A, plan_id: "piano-pro" }) => ({
  id, type: "checkout.session.completed",
  data: { object: { id: `cs_${id}`, object: "checkout.session", created: INIZIO, customer: "cus_1", subscription: "sub_1", metadata } },
});
const consegna = (e: unknown) => gestore(new Request("https://finto/stripe-webhook", { method: "POST", headers: { "stripe-signature": "x" }, body: JSON.stringify(e) }));
const righe = () => db.righe("company_subscriptions");
const registro = (id: string) => db.righe("stripe_events_log").find((r) => r.stripe_event_id === id);

beforeEach(async () => {
  statoStripe = "active";
  db = new DbFinto({ companies: [{ id: A, name: "Prova", status: "trial", stripe_customer_id: "cus_1" }] });
  // Come in produzione: company_subscriptions non ha un indice unico su company_id.
  c.client = clienteSevero(db, { stripe_events_log: ["stripe_event_id"], company_auto_topup: ["company_id,wallet_type"] });
  vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(url.includes("/subscriptions/")
    ? { id: "sub_1", status: statoStripe, items: { data: [{ current_period_start: INIZIO, current_period_end: INIZIO + 2_592_000, price: { recurring: { interval: "month" } } }] } }
    : { data: [] })));
  const finto = denoFinto({ SUPABASE_URL: "https://finto", SUPABASE_SERVICE_ROLE_KEY: "s" });
  vi.stubGlobal("Deno", finto.deno);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.resetModules();
  const percorso = "../../../supabase/functions/stripe-webhook/index.ts";
  await import(/* @vite-ignore */ percorso);
  gestore = finto.gestore();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("checkout del piano", () => {
  it("il cliente paga: l'abbonamento viene registrato", async () => {
    expect((await consegna(evento("evt_1"))).status).toBe(200);
    expect(righe()).toEqual([expect.objectContaining({
      company_id: A, plan_id: "piano-pro", status: "active", billing_period: "monthly", stripe_subscription_id: "sub_1",
      current_period_start: new Date(INIZIO * 1000).toISOString(),
    })]);
    expect(registro("evt_1")?.status).toBe("processed");
  });

  it("evento ripetuto, o un secondo evento dello stesso abbonamento: resta una riga sola", async () => {
    await consegna(evento("evt_1"));
    expect(await (await consegna(evento("evt_1"))).json()).toMatchObject({ already_processed: true });
    await consegna(evento("evt_2"));
    expect(righe()).toHaveLength(1);
    expect(db.righe("subscription_logs")).toHaveLength(1);
  });

  it("chi torna dopo una disdetta riusa la sua riga", async () => {
    db.tabelle.company_subscriptions = [{ id: "vecchia", company_id: A, plan_id: "piano-base", status: "canceled", canceled_at: "2026-01-01T00:00:00Z", stripe_subscription_id: "sub_0", current_period_end: "2026-01-01T00:00:00Z" }];
    await consegna(evento("evt_1"));
    expect(righe()).toEqual([expect.objectContaining({ id: "vecchia", plan_id: "piano-pro", status: "active", canceled_at: null, stripe_subscription_id: "sub_1" })]);
  });

  it("se il database rifiuta la riga l'errore si vede, e la riconsegna rimedia", async () => {
    db.erroriProssimi["company_subscriptions:insert"] = "permesso negato";
    expect((await consegna(evento("evt_1"))).status).toBe(500);
    expect(registro("evt_1")).toMatchObject({ status: "error", error_message: expect.stringContaining("permesso negato") });
    expect((await consegna(evento("evt_1"))).status).toBe(200);
    expect(righe()).toHaveLength(1);
    expect(registro("evt_1")?.status).toBe("processed");
  });

  it("riconsegnato quando l'abbonamento è già disdetto: non lo riattiva", async () => {
    statoStripe = "canceled";
    db.righe("companies")[0].status = "expired";
    expect((await consegna(evento("evt_1"))).status).toBe(200);
    expect(righe()).toHaveLength(0);
    expect(db.righe("companies")[0].status).toBe("expired");
  });

  it("iscrizione dall'offerta: riga creata, e una riconsegna non rimette le date provvisorie", async () => {
    const meta = { type: "plan_signup", company_id: A, plan_id: "piano-pro", billing_period: "monthly" };
    db.erroriProssimi["company_subscriptions:insert"] = "guasto";
    expect((await consegna(evento("evt_1", meta))).status).toBe(500);
    expect((await consegna(evento("evt_1", meta))).status).toBe(200);
    expect(righe()).toHaveLength(1);
    righe()[0].current_period_end = "2027-03-03T00:00:00.000Z";
    await consegna(evento("evt_2", meta));
    expect(righe()).toEqual([expect.objectContaining({ current_period_end: "2027-03-03T00:00:00.000Z", status: "active" })]);
  });
});

it("azienda non leggibile: l'evento resta «error», non «azienda inesistente»", async () => {
  db.erroriProssimi["companies:select"] = "database occupato";
  const r = await consegna({ id: "evt_9", type: "customer.subscription.updated", data: { object: { id: "sub_1", object: "subscription", customer: "cus_1", status: "active", metadata: {} } } });
  expect(r.status).toBe(500);
  expect(registro("evt_9")).toMatchObject({ status: "error" });
});

it("due eventi creano la riga nello stesso istante: con l'indice unico proposto, il secondo aggiorna quella nata", async () => {
  const riga: RigaAbbonamento = { company_id: A, plan_id: "p", status: "active", billing_period: "monthly", stripe_subscription_id: "sub_1", current_period_start: null, current_period_end: null, canceled_at: null };
  db.rifiuta = (t, r) => t === "company_subscriptions" && db.righe(t).some((e) => e.company_id === r.company_id) ? { code: "23505", message: "duplicate key" } : null;
  await Promise.all([registraAbbonamento(db.client, riga), registraAbbonamento(db.client, riga)]);
  expect(righe()).toHaveLength(1);
});
