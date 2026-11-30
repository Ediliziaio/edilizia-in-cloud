import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MobileLive from "../../mobile-v1/Live";

const fixtures = vi.hoisted(() => ({
  role: "company_staff",
  companyId: "azienda-A",
  permissions: {
    isLoading: false,
    loadError: null as string | null,
    canViewOrders: true,
    canViewCosts: false,
    canViewTesoreria: false,
    canViewBankBalances: false,
    canViewMarketingOpportunities: false,
    canViewPreventivi: false,
    canViewBilling: false,
    canViewScadenzario: false,
  },
  calls: [] as { table: string; method: string; args: unknown[] }[],
  rows: [
    {
      id: "order-1",
      description: "Cantiere reale di collaudo",
      order_code: "CO-1",
      indirizzo_lavori: "Via Roma",
      status: "in_corso",
      percentuale_avanzamento: 45,
      work_start_date: null,
      work_end_date: null,
    },
  ],
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    profile: { first_name: "Elena", company_id: fixtures.companyId },
    effectiveCompany: { id: fixtures.companyId, name: "Impresa collaudo" },
    role: fixtures.role,
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => fixtures.permissions,
}));
vi.mock("@/hooks/useFeatureAccess", () => ({
  useFeatureAccess: () => ({ accessLevel: "enabled", isLoading: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      fixtures.calls.push({ table, method: "from", args: [] });
      const result = {
        data: table === "orders" ? fixtures.rows : [],
        error: null,
      };
      const builder = {
        select: (...args: unknown[]) => {
          fixtures.calls.push({ table, method: "select", args });
          return builder;
        },
        eq: (...args: unknown[]) => {
          fixtures.calls.push({ table, method: "eq", args });
          return builder;
        },
        is: (...args: unknown[]) => {
          fixtures.calls.push({ table, method: "is", args });
          return builder;
        },
        order: () => builder,
        limit: () => Promise.resolve(result),
        then: (resolve: (v: typeof result) => unknown) =>
          Promise.resolve(result).then(resolve),
      };
      return builder;
    },
  },
}));
function mount(path = "/mobile") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <MobileLive />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  fixtures.calls = [];
  fixtures.role = "company_staff";
  fixtures.companyId = "azienda-A";
  fixtures.permissions.canViewOrders = true;
  fixtures.permissions.loadError = null;
  fixtures.permissions.isLoading = false;
});
describe("Mobile V1 · integrazione sessione", () => {
  it("legge la sola azienda della sessione senza selezionare prezzi", async () => {
    mount("/mobile/cantieri");
    await screen.findByRole("heading", { name: "Cantiere reale di collaudo" });
    expect(fixtures.calls).toContainEqual({
      table: "orders",
      method: "eq",
      args: ["company_id", "azienda-A"],
    });
    const fields = String(
      fixtures.calls.find((c) => c.table === "orders" && c.method === "select")
        ?.args[0],
    );
    expect(fields).not.toMatch(/amount|cost|margin|client_email/);
    expect(
      screen.queryByRole("combobox", { name: "Ruolo della preview" }),
    ).not.toBeInTheDocument();
  });
  it("non interroga i cantieri senza il permesso", async () => {
    fixtures.permissions.canViewOrders = false;
    mount("/mobile");
    await screen.findByRole("heading", { name: "Operazioni disponibili" });
    expect(fixtures.calls).toEqual([]);
  });
  it("blocca le letture quando il recupero dei permessi fallisce", async () => {
    fixtures.permissions.loadError = "non disponibili";
    mount("/mobile");
    await screen.findByText(/Permessi non disponibili/);
    expect(fixtures.calls).toEqual([]);
  });
  it("filtra anche le fasi per la stessa azienda e lo stesso cantiere", async () => {
    mount("/mobile/cantieri/order-1/lavorazioni");
    await waitFor(() =>
      expect(fixtures.calls.some((c) => c.table === "order_work_phases")).toBe(
        true,
      ),
    );
    expect(fixtures.calls).toContainEqual({
      table: "order_work_phases",
      method: "eq",
      args: ["company_id", "azienda-A"],
    });
    expect(fixtures.calls).toContainEqual({
      table: "order_work_phases",
      method: "eq",
      args: ["order_id", "order-1"],
    });
  });
  it("consente all’operaio la lettura soggetta alle assegnazioni RLS senza permessi ufficio", async () => {
    fixtures.role = "employee";
    fixtures.permissions.canViewOrders = false;
    mount("/mobile/cantieri");
    await screen.findByRole("heading", { name: "Cantiere reale di collaudo" });
    expect(screen.queryByText("Conti")).not.toBeInTheDocument();
    expect(screen.queryByText("Vendite")).not.toBeInTheDocument();
  });
});
