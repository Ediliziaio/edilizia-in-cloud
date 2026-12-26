import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useDailyHours } from "@/hooks/useDailyHours";

const state = vi.hoisted(() => ({ rev: 1, deny: "", access: true, preview: "", rpc: vi.fn() }));
vi.mock("@/hooks/useOperai", () => ({ oggiRoma: () => "2026-10-10" }));
vi.mock("@/lib/orders/refreshWorkQueries", () => ({ refreshWorkQueries: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({
  effectiveCompany: { id: "c" }, user: { id: "staff" }, viewAsUserId: state.preview, role: "company_staff",
}) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  canViewOrders: state.access, canViewEmployees: true, canViewGiornaleLavori: true,
  canViewCosts: true, canEditOrders: false, isLoading: false, actionPermissionsRevision: state.rev,
  actionPolicy: { version: 1, actions: state.deny ? { [state.deny]: { decision: "deny", scope: "company" } } : {} },
}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: state.rpc,
  from: () => ({
    select() { return this; }, eq() { return this; }, is() { return this; }, order() { return this; },
    limit(): { data: never[]; error: null } { return { data: [], error: null }; },
  }),
} }));

it("maschera i costi senza perdere ore e isola cache, anteprima e revisione", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: 0 } } });
  state.rpc.mockResolvedValue({ data: { company_id: "c", records: [{
    id: "r", order_id: "o", data_lavoro: "2026-10-10", stato: "approvato",
    costo_registrato_at: "2026-10-10", presenze_registrate: [{ employee_id: "e", ore: 2, costo: 90 }],
  }] } });
  const { result, rerender, unmount } = renderHook(() => useDailyHours(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const line = () => result.current.data?.lines[0];
  await waitFor(() => expect(line()?.cost).toBe(90));
  rerender();
  expect(state.rpc).toHaveBeenCalledTimes(1);
  state.deny = "can_view_costs.3";
  rerender();
  expect(result.current.showCosts).toBe(false);
  expect(line()?.cost).not.toBe(90);
  await waitFor(() => expect(line()).toMatchObject({ hours: 2, cost: null }));
  state.preview = "profilo-b";
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(line()?.hours).toBe(2));
  state.rev++;
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(line()?.cost).toBeNull());
  state.access = false;
  rerender();
  result.current.retry();
  expect(result.current.data).toBeUndefined();
  expect(state.rpc).toHaveBeenCalledTimes(4);
  unmount();
  client.clear();
});
