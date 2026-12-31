import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import AdsManagerBeta from "@/pages/azienda/marketing/AdsManagerBeta";

const google = { campaigns: [] as unknown[], isLoading: true, isError: false, refetch: vi.fn() };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/useAdsNotifications", () => ({ useAdsNotifications: vi.fn() }));
vi.mock("@/hooks/useMetaCampaigns", () => ({ useMetaCampaigns: () => ({ campaigns: [] as unknown[], refetch: vi.fn() }) }));
vi.mock("@/hooks/useGoogleAdsCampaigns", () => ({ useGoogleAdsCampaigns: () => google }));
vi.mock("@/hooks/useMetaPixelConfig", () => ({ useMetaPixelConfig: () => ({}) }));
vi.mock("@/hooks/useMetaInsights", () => ({ useMetaInsights: () => ({}) }));
vi.mock("@/hooks/useAdSpendGuard", () => ({ useAdSpendGuard: () => ({ config: {} }) }));
vi.mock("@/hooks/useDecidiCampagna", () => ({ useDecidiCampagna: () => ({}) }));
vi.mock("@/hooks/useNumeriInserzioni", () => ({ useNumeriInserzioni: () => ({}) }));
vi.mock("@/lib/cruscotto/periodoCruscotti", () => ({ usePeriodoCruscotti: () => ({}) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: null as unknown }) }) },
}));

it.each(["edit", "guidata"])("un link %s non apre una campagna nuova durante la lettura o se la bozza manca", mode => {
  google.isLoading = true;
  google.isError = false;
  google.refetch.mockClear();
  const client = new QueryClient();
  const pagina = () => <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/azienda/marketing/pubblicita?mode=" + mode + "&edit=assente"]}>
      <AdsManagerBeta />
    </MemoryRouter>
  </QueryClientProvider>;
  const { rerender } = render(pagina());
  expect(screen.getByText("Carico la campagna…")).toBeTruthy();
  google.isLoading = false;
  google.isError = true;
  rerender(pagina());
  fireEvent.click(screen.getByText("Riprova"));
  expect(google.refetch).toHaveBeenCalledOnce();
  google.isError = false;
  rerender(pagina());
  expect(screen.getByText("Questa campagna non c'è più.")).toBeTruthy();
  expect(screen.queryByText("Nuova campagna")).toBeNull();
});
