import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SettingsBilling from "@/pages/azienda/settings/SettingsBilling";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: false }) }));
vi.mock("@/components/impostazioni/BarraImpostazioni", () => ({ BarraImpostazioni: (): null => null }));
vi.mock("@/components/billing/ItalaPlatformConnection", () => ({ ItalaPlatformConnection: (): null => null }));
vi.mock("@/components/billing/MassiveImportPanel", () => ({ MassiveImportPanel: (): null => null }));
vi.mock("@/components/billing/StoricoGiaRegistrato", () => ({ StoricoGiaRegistrato: (): null => null }));

afterEach(cleanup);

it.each([
  { active: true, granted: false, show: true },
  { active: true, granted: true, show: false },
  { active: false, granted: false, show: false },
])("Ricollega con stato $active e permesso incassi $granted", async ({ active, granted, show }) => {
  const row = {
    id: "fic", provider: "fattureincloud", created_at: "2026-01-01",
    is_active: active, scrittura_incassi_autorizzata: granted,
  };
  db.from.mockImplementation((table: string) => ({
    select(columns: string) {
      const fields = columns.split(",").map(key => key.trim());
      const selected = Object.fromEntries(Object.entries(row).filter(([key]) => fields.includes(key)));
      return {
        eq() { return this; },
        neq() { return this; },
        order() { return table === "billing_integrations" ? { data: [selected] } : { limit: (): { data: never[] } => ({ data: [] }) }; },
      };
    },
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsBilling /></QueryClientProvider></MemoryRouter>);
  await screen.findAllByText(active ? "Attivo" : "Disattivato");
  expect(!!screen.queryByRole("button", { name: "Ricollega" })).toBe(show);
});
