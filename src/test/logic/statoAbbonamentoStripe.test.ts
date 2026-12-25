import { describe, expect, it } from "vitest";
import { cicloDellAbbonamento, disdettaProgrammata, eAbbonamentoDelPiano, pianoPagato, prezzoCambiato } from "../../../supabase/functions/_shared/statoAbbonamentoStripe";
import { abbonamentoSuStripe, pagamentoFuoriDaStripe, risparmioAnnuale, type BillingInfo } from "@/hooks/useBilling";

const sub = (price: string, extra = {}) => ({ status: "active", items: { data: [{ price: { id: price, recurring: { interval: "month" } } }] }, ...extra });
const PIANI = [
  { id: "starter", stripe_price_monthly_id: "price_sm", stripe_price_yearly_id: "price_sy" },
  { id: "pro", stripe_price_monthly_id: "price_pm", stripe_price_yearly_id: "price_py" },
];

describe("abbonamento Stripe: cosa si registra", () => {
  it("il piano segue il prezzo pagato, mensile o annuale", () => {
    expect(pianoPagato(sub("price_pm"), PIANI)?.id).toBe("pro");
    expect(pianoPagato(sub("price_sy"), PIANI)?.id).toBe("starter");
  });
  it("niente piano nuovo a chi non è in regola, per prezzi sconosciuti o ambigui", () => {
    expect(pianoPagato(sub("price_pm", { status: "past_due" }), PIANI)).toBeNull();
    expect(pianoPagato(sub("price_altro"), PIANI)).toBeNull();
    expect(pianoPagato(sub("price_pm"), [...PIANI, { ...PIANI[1], id: "doppio" }])).toBeNull();
  });
  it("un rinnovo non è un cambio di piano: il piano concordato a mano resta", () => {
    expect(prezzoCambiato(sub("price_sm"), {})).toBe(false);
    expect(prezzoCambiato(sub("price_sm"), null)).toBe(false);
    expect(prezzoCambiato(sub("price_sm"), sub("price_sm"))).toBe(false);
    expect(prezzoCambiato(sub("price_pm"), sub("price_sm"))).toBe(true);
  });
  it("la disdetta programmata compare e sparisce se viene ritirata", () => {
    expect(disdettaProgrammata({ cancel_at_period_end: true, canceled_at: 1_790_000_000 })).toBe(new Date(1_790_000_000_000).toISOString());
    expect(disdettaProgrammata({ cancel_at_period_end: false, canceled_at: 1_790_000_000 })).toBeNull();
  });
  it("il ciclo non si inventa e gli add-on non sono il piano", () => {
    expect(cicloDellAbbonamento(sub("price_sm"))).toBe("monthly");
    expect(cicloDellAbbonamento({ items: { data: [] } })).toBeNull();
    expect(eAbbonamentoDelPiano({ metadata: { type: "whatsapp_addon" } })).toBe(false);
    expect(eAbbonamentoDelPiano({ metadata: { type: "ai_subscription" } })).toBe(false);
    expect(eAbbonamentoDelPiano({ metadata: {} })).toBe(true);
  });
});

describe("abbonamento: chi può usare Stripe", () => {
  const b = (x: Partial<BillingInfo>) => x as BillingInfo;
  it("serve il cliente Stripe e un abbonamento in corso", () => {
    expect(abbonamentoSuStripe(b({ stripeCustomerId: "cus", stripeSubscriptionStatus: "past_due" }))).toBe(true);
    expect(abbonamentoSuStripe(b({ stripeCustomerId: "cus", stripeSubscriptionStatus: "canceled" }))).toBe(false);
    expect(abbonamentoSuStripe(b({ stripeCustomerId: null, stripeSubscriptionStatus: "active" }))).toBe(false);
  });
  it("offerto e bonifico sono fuori da Stripe", () => {
    expect(pagamentoFuoriDaStripe(b({ paymentMethod: "comped" }))).toBe(true);
    expect(pagamentoFuoriDaStripe(b({ paymentMethod: "none" }))).toBe(false);
  });
  it("il risparmio è quello vero", () => {
    expect(risparmioAnnuale(127, 1188)).toBe(336);
    expect(risparmioAnnuale(127, 1524)).toBe(0);
  });
});
