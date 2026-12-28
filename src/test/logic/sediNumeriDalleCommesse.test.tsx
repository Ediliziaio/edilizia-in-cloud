import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useSediAnalytics } from "@/hooks/useSediAnalytics";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/contexts/ActionPermissionsContext", () => ({ useActionPermissions: () => ({ decide: () => ({ allowed: true }) }) }));
vi.mock("@/lib/economiaCommesse", () => ({
  leggiEconomiaAzienda: async () => [
    { id: "c1", preventivo_totale: 1000, consuntivo: 600, margine: 400, created_at: "2026-03-01" },
    { id: "c2", preventivo_totale: 500, consuntivo: 0, margine: 500, created_at: "2026-03-01" }, // senza costi: non conta
  ],
}));
vi.mock("@/integrations/supabase/client", () => {
  const righe = { select: () => righe, eq: () => righe, order: () => righe, range: async () => ({ data: [{ id: "c1", sede_id: "s1" }, { id: "c2", sede_id: "s1" }], error: null as unknown }) };
  return {
    supabase: {
      from: () => righe,
      functions: {
        invoke: async () => ({
          error: null as unknown,
          data: { sedi: [{ sede_id: "s1", ricavi: 429000, margine: 425000, margine_pct: 99, n_preventivi: 11, trend: [] as unknown[] }], totali: { totRicavi: 429000, totMargine: 425000, totLead: 3 } },
        }),
      },
    },
  };
});

describe("Sedi: ricavi e margine", () => {
  it("vengono dalle commesse, non dai preventivi in bozza", async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useSediAnalytics(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data!.sedi[0]).toMatchObject({ ricavi: 1000, margine: 400, margine_pct: 40, n_preventivi: 11 });
    expect(result.current.data!.totali).toMatchObject({ totRicavi: 1000, totMargine: 400, totLead: 3 });
  });
});
