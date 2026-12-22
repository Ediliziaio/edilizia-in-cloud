/** Piano abbonamento (22/12/2026): prezzi veri, e pulsanti Stripe solo a chi ha un abbonamento Stripe. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { BillingInfo } from "@/hooks/useBilling";

const BASE: BillingInfo = {
  planId: "p1", planName: "Starter", planPriceMonthly: 127, planPriceYearly: 1188, trialEndsAt: null, status: "active",
  dunningStatus: null, paymentFailureCount: 0, stripeCustomerId: "cus_1", stripeSubscriptionStatus: "active", paymentMethod: "stripe",
  isInDunning: false, dunningDaysLeft: 0, currentPeriodStart: "2026-12-01T00:00:00Z", currentPeriodEnd: "2027-01-01T12:00:00Z", cancelAtPeriodEnd: false, billingCycle: "monthly",
};
const stato = vi.hoisted(() => ({
  billing: null as unknown, fatture: [] as unknown[], fattureErrore: false, cartaErrore: false,
  portale: vi.fn(), attiva: vi.fn(),
}));
vi.mock("@/hooks/useBilling", async (vero) => ({
  ...(await vero<typeof import("@/hooks/useBilling")>()),
  useBillingInfo: () => ({ data: stato.billing, isLoading: false }),
  useInvoices: () => ({ data: stato.fatture, isLoading: false, isError: stato.fattureErrore, refetch: vi.fn() }),
  useSelectablePlans: () => ({ data: [{ id: "p1", priceMonthly: 127, hasYearlyPrice: true }, { id: "p2", priceMonthly: 247, hasYearlyPrice: true }] }),
  useStripePaymentMethod: () => ({ data: stato.cartaErrore ? undefined : { hasMethod: false }, isLoading: false, isError: stato.cartaErrore, refetch: vi.fn() }),
  useOpenBillingPortal: () => ({ mutate: stato.portale, isPending: false }),
  useStartCardSetup: () => ({ mutate: vi.fn(), isPending: false }),
  useStartPlanCheckout: () => ({ mutate: stato.attiva, isPending: false }),
  useAutoTopupFailure: () => ({ data: null as unknown }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, canViewBilling: true, isLoading: false }) }));
vi.mock("@/hooks/useBillingDetails", () => ({ useBillingDetails: () => ({ data: null as unknown }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isScopriPlan: false, isLoading: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/billing/BillingDetailsCard", () => ({ BillingDetailsCard: (): null => null }));
vi.mock("@/components/billing/SpazioArchiviazioneCard", () => ({ SpazioArchiviazioneCard: (): null => null }));
vi.mock("@/components/billing/PlanChangeDialog", () => ({ PlanChangeDialog: (): null => null, CancelPlanDialog: (): null => null }));

import SettingsSubscriptionBilling from "@/pages/azienda/settings/SettingsSubscriptionBilling";

const apri = (b: Partial<BillingInfo> = {}, query = "") => {
  stato.billing = { ...BASE, ...b };
  render(<MemoryRouter initialEntries={[`/azienda/impostazioni/abbonamento${query}`]}><SettingsSubscriptionBilling /></MemoryRouter>);
};
const cambia = () => screen.queryByRole("button", { name: /Cambia o annulla il piano/ });
const testo = () => document.body.textContent?.replace(/\u00a0/g, " ") ?? "";

beforeEach(() => { stato.fatture = []; stato.fattureErrore = false; stato.cartaErrore = false; stato.portale.mockClear(); stato.attiva.mockClear(); });
afterEach(cleanup);

describe("Piano", () => {
  it("offerto: nessun prezzo e nessun pulsante che porta a Stripe", () => {
    apri({ paymentMethod: "comped", stripeCustomerId: null, stripeSubscriptionStatus: null });
    expect(screen.getByText("Offerto")).toBeInTheDocument();
    expect(testo()).toContain("Piano offerto: nessun pagamento richiesto.");
    expect(testo()).not.toContain("127,00");
    expect(cambia()).toBeNull();
    expect(screen.queryByRole("button", { name: /annuale|Attiva|Vedi tutti/ })).toBeNull();
  });
  it("annuale: mostra il prezzo dell'anno, non quello del mese", () => {
    apri({ billingCycle: "yearly" });
    expect(testo()).toContain("1.188,00 €+ IVA / anno");
    expect(screen.queryByRole("button", { name: "Passa all'annuale" })).toBeNull();
    expect(cambia()).toBeInTheDocument();
  });
  it("«Passa all'annuale» apre la conferma dello stesso piano, col risparmio vero", () => {
    apri();
    expect(testo()).toContain("Con l'annuale risparmi 336,00 € l'anno");
    fireEvent.click(screen.getByRole("button", { name: "Passa all'annuale" }));
    expect(stato.portale).toHaveBeenCalledWith({ flow: "change_plan", planId: "p1", billingPeriod: "yearly" });
  });
  it("i prezzi dicono sempre «+ IVA», anche nel prossimo addebito", () => {
    apri();
    expect(testo()).toContain("127,00 €+ IVA / mese");
    fireEvent.click(cambia()!);
    expect(testo()).toContain("Ora paghi 127,00 € + IVA / mese.");
    expect(testo()).toContain("1.188,00 € + IVA una volta l'anno invece di 1.524,00 € + IVA");
    cleanup();
    apri({}, "?tab=pagamenti");
    expect(testo()).toContain("Prossimo addebito: 127,00 € + IVA il 1 gennaio 2027");
  });
  it("in prova: si sceglie il ciclo e si sa quando parte l'addebito", () => {
    apri({ status: "trial", trialEndsAt: new Date(Date.now() + 10 * 86400000).toISOString(), stripeCustomerId: null, stripeSubscriptionStatus: null, paymentMethod: "none" });
    expect(cambia()).toBeNull();
    expect(testo()).toContain("Il primo addebito parte alla fine della prova");
    fireEvent.click(screen.getByRole("radio", { name: /Annuale/ }));
    fireEvent.click(screen.getByRole("button", { name: "Attiva abbonamento" }));
    expect(stato.attiva).toHaveBeenCalledWith({ planId: "p1", billingPeriod: "yearly" });
  });
  it("prova quasi finita: l'addebito è immediato", () => {
    apri({ status: "trial", trialEndsAt: new Date(Date.now() + 86400000).toISOString(), stripeCustomerId: null, stripeSubscriptionStatus: null, paymentMethod: "none" });
    expect(testo()).toContain("Il primo addebito è immediato.");
  });
  it("disdetta programmata: si vede la data e non si propone l'annuale", () => {
    apri({ cancelAtPeriodEnd: true });
    expect(testo()).toContain("fino al 1 gennaio 2027");
    expect(screen.queryByRole("button", { name: "Passa all'annuale" })).toBeNull();
  });
  it("sollecito: si paga la fattura aperta, e «0 giorni» non si scrive", () => {
    stato.fatture = [{ id: "f", status: "open", amountDue: 12700, amountPaid: 0, currency: "eur", invoiceUrl: "https://invoice.stripe.com/x" }];
    apri({ isInDunning: true, dunningDaysLeft: 0, stripeSubscriptionStatus: "past_due" });
    expect(screen.getByRole("link", { name: /Paga 127,00/ })).toHaveAttribute("href", "https://invoice.stripe.com/x");
    expect(testo()).toContain("I giorni di tolleranza sono finiti");
    expect(testo()).not.toContain("0 giorni");
  });
  it("di ritorno da un pagamento annullato lo dice", () => {
    apri({}, "?payment=cancelled");
    expect(testo()).toContain("non ti è stato addebitato niente");
  });
});

describe("Pagamenti", () => {
  it("un errore non diventa «nessuna carta» né «nessun pagamento»", () => {
    stato.fattureErrore = true; stato.cartaErrore = true;
    apri({}, "?tab=pagamenti");
    expect(screen.getAllByRole("button", { name: "Riprova" })).toHaveLength(2);
    expect(testo()).not.toContain("Nessun pagamento ancora registrato");
    expect(testo()).not.toContain("Nessuna carta");
  });
});
