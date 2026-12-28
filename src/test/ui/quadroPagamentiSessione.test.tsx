import { afterEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useQuadroPagamenti } from "@/hooks/useQuadroPagamenti";

const ctx = vi.hoisted(() => ({ azienda: "A", user: "U1", come: "", revision: 1, loading: false, costs: true, rpc: vi.fn() }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isLoading: ctx.loading, actionPermissionsRevision: ctx.revision, canViewCosts: ctx.costs }),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: ctx.azienda }, user: { id: ctx.user }, viewAsUserId: ctx.come }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: ctx.rpc } }));
afterEach(cleanup);

it("isola i risultati a parità di ordine e conserva l'invalidazione per prefisso", async () => {
  const client = new QueryClient();
  ctx.rpc.mockImplementation(async () => ({ data: { oggi: [ctx.azienda, ctx.user, ctx.come].join("/") } }));
  const { result, rerender } = renderHook(() => useQuadroPagamenti("ordine"), {
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.data?.oggi).toBe("A/U1/"));
  for (const [azienda, user, come] of [["B", "U1", ""], ["B", "U2", ""], ["B", "U2", "U3"]]) {
    Object.assign(ctx, { azienda, user, come });
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data?.oggi).toBe([azienda, user, come].join("/")));
  }
  await client.invalidateQueries({ queryKey: ["order-supplier-payments", "quadro", "ordine"] });
  expect(ctx.rpc).toHaveBeenCalledTimes(5);
  ctx.revision++;
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toBeDefined());
  ctx.costs = false;
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toBeDefined());
  ctx.loading = true;
  rerender();
  expect(result.current.data).toBeUndefined();
  ctx.loading = false;
  ctx.user = "";
  rerender();
  expect(result.current.data).toBeUndefined();
  expect(ctx.rpc).toHaveBeenCalledTimes(7);
});
