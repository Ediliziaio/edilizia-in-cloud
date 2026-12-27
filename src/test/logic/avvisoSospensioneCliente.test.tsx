import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ azienda: { id: "a1", status: "active", payment_method: "stripe", stripe_subscription_status: "past_due" }, amministratore: true, telefono: false, rpc: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stato.rpc } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.telefono }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ isImpersonating: false, effectiveCompany: stato.azienda }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({
  useSubscriptionLimits: () => ({ companyStatus: stato.azienda.status, trialDaysLeft: 10, trialExpired: false }),
}));
vi.mock("@/hooks/useBillingActivationGate", () => ({ useBillingActivationGate: () => ({ needsBillingData: false, canManage: stato.amministratore }) }));
vi.mock("@/hooks/useBilling", () => ({ useOpenBillingPortal: () => ({ mutate: vi.fn(), isPending: false }) }));

import { pagamentoNonRiuscito } from "@/lib/paymentStatus";
import { SubscriptionBanner } from "@/components/layouts/SubscriptionBanner";

const mostra = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><SubscriptionBanner /></MemoryRouter>
  </QueryClientProvider>,
);

describe("avviso di pagamento non riuscito al cliente", () => {
  beforeEach(() => {
    stato.azienda = { id: "a1", status: "active", payment_method: "stripe", stripe_subscription_status: "past_due" };
    stato.amministratore = true; stato.telefono = false; stato.rpc.mockReset(); sessionStorage.clear();
  });
  afterEach(cleanup);

  for (const telefono of [false, true]) {
    const dove = telefono ? "telefono" : "computer";
    it(`${dove}: spenta, non parla di sospensione`, async () => {
      stato.telefono = telefono; stato.rpc.mockResolvedValue({ data: false, error: null });
      mostra();
      await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("sospensione_automatica_attiva"));
      expect(screen.getByText(/Aggiorna il metodo di pagamento/)).toBeTruthy();
      expect(screen.queryByText(/sospensione/)).toBeNull();
    });
    it(`${dove}: accesa, avvisa della sospensione`, async () => {
      stato.telefono = telefono; stato.rpc.mockResolvedValue({ data: true, error: null });
      mostra();
      expect(await screen.findByText(/entro 7 giorni per evitare la sospensione/)).toBeTruthy();
    });
  }

  it("lettura fallita: non annuncia una sospensione", async () => {
    stato.rpc.mockResolvedValue({ data: null, error: { message: "rete" } });
    mostra();
    await waitFor(() => expect(stato.rpc).toHaveBeenCalled());
    expect(screen.queryByText(/sospensione/)).toBeNull();
  });

  it("chi è in regola non fa partire la lettura", () => {
    stato.azienda.stripe_subscription_status = "active";
    mostra();
    expect(screen.queryByText(/Pagamento non riuscito|pagamento non riuscito/)).toBeNull();
    expect(stato.rpc).not.toHaveBeenCalled();
  });

  it("chi non è amministratore non vede niente e non legge niente", () => {
    stato.amministratore = false;
    const { container } = mostra();
    expect(container.textContent).toBe("");
    expect(stato.rpc).not.toHaveBeenCalled();
  });

  it("sospesa: resta il suo avviso, non quello del pagamento", () => {
    stato.azienda.status = "suspended";
    mostra();
    expect(screen.getByText(/abbonamento sospeso/)).toBeTruthy();
    expect(stato.rpc).not.toHaveBeenCalled();
  });
});

describe("pagamentoNonRiuscito", () => {
  const base = { status: "active", payment_method: "stripe", stripe_subscription_status: "past_due" };
  it("vale per i rinnovi non incassati di un'azienda attiva", () => {
    expect(pagamentoNonRiuscito(base)).toBe(true);
    expect(pagamentoNonRiuscito({ ...base, stripe_subscription_status: "unpaid" })).toBe(true);
  });
  it("non vale per chi paga, chi è in omaggio, chi è già scaduto o senza Stripe", () => {
    expect(pagamentoNonRiuscito({ ...base, stripe_subscription_status: "active" })).toBe(false);
    expect(pagamentoNonRiuscito({ ...base, stripe_subscription_status: null })).toBe(false);
    expect(pagamentoNonRiuscito({ ...base, payment_method: "comped" })).toBe(false);
    expect(pagamentoNonRiuscito({ ...base, status: "expired" })).toBe(false);
    expect(pagamentoNonRiuscito(null)).toBe(false);
  });
});
