import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ azienda: "past_due", telefono: false, rpc: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: stato.rpc } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.telefono }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ isImpersonating: false, effectiveCompany: { id: "a1" } }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({
  useSubscriptionLimits: () => ({ companyStatus: stato.azienda, trialDaysLeft: 10, trialExpired: false }),
}));
vi.mock("@/hooks/useBillingActivationGate", () => ({ useBillingActivationGate: () => ({ needsBillingData: false, canManage: true }) }));
vi.mock("@/hooks/useBilling", () => ({ useOpenBillingPortal: () => ({ mutate: vi.fn(), isPending: false }) }));

import { SubscriptionBanner } from "@/components/layouts/SubscriptionBanner";

const mostra = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><SubscriptionBanner /></MemoryRouter>
  </QueryClientProvider>,
);

describe("avviso di pagamento non riuscito al cliente", () => {
  beforeEach(() => {
    stato.azienda = "past_due"; stato.telefono = false; stato.rpc.mockReset(); sessionStorage.clear();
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
    stato.azienda = "active";
    mostra();
    expect(stato.rpc).not.toHaveBeenCalled();
  });
});
