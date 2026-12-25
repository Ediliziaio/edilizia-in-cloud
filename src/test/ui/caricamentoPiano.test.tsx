import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";

const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({
  effectiveCompany: { id: "company", subscription_plan_id: "plan" },
}) }));

it("carica soltanto i conteggi usati e mantiene stabile il controllo del menu", async () => {
  const client = new QueryClient({defaultOptions:{ queries:{ retry:false } }});
  from.mockImplementation(() => ({
    select() { return this; },
    eq() { return this; },
    abortSignal() { return this; },
    count: 2, error: null as Error | null,
    maybeSingle: async () => ({
      data: { slug: "scopri", included_modules: ["orders"], max_orders: 3, max_users: 5 }, error: null as Error | null,
    }),
  }));
  const { result, rerender, unmount } = renderHook(
    (includeUsageCounts: boolean | "orders") => useSubscriptionLimits({ includeUsageCounts }),
    {initialProps: false as boolean | "orders", wrapper: ({children}: {children: ReactNode}) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>},
  );
  await waitFor(() => expect(result.current.isScopriPlan).toBe(true));
  expect(from.mock.calls).toEqual([["subscription_plans"]]);
  const check = result.current.isModuleEnabled;
  expect(check("orders")).toBe(true);
  expect(check("calendar")).toBe(false);
  rerender("orders");
  await waitFor(() => expect(result.current.remainingOrders).toBe(1));
  expect(from.mock.calls).toEqual([["subscription_plans"], ["orders"]]);
  expect(result.current.isModuleEnabled).toBe(check);
  rerender(true);
  await waitFor(() => expect(result.current.remainingUsers).toBe(3));
  expect(from.mock.calls).toEqual([["subscription_plans"], ["orders"], ["profiles"]]);
  unmount();
  client.clear();
});
