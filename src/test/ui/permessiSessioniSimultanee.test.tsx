import { act, renderHook, waitFor } from "@testing-library/react";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { usePermissions } from "@/hooks/usePermissions";

const state = vi.hoisted(() => ({
  preview: false,
  read: vi.fn(),
  subscriptions: new Set<() => void>(),
  filters: [] as string[],
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: state.preview ? "admin" : "staff" },
    role: state.preview ? "super_admin" : "company_staff",
    effectiveCompany: { id: "c" }, multiCompanyAccesses: [] as never[],
    isImpersonating: state.preview, isImpersonationReady: true,
    viewAsRole: state.preview ? "company_staff" : null,
    viewAsUserId: state.preview ? "staff" : null,
  }),
}));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useCurrentCommercialistaAccessMode: (): { data: null } => ({ data: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query, eq: () => query, abortSignal: () => query,
        returns: () => query, maybeSingle: state.read,
      };
      return query;
    },
    channel: () => {
      const channel = {
        stop: (): void => {},
        on: (_: string, opt: { event: string; filter: string }, callback: () => void) => {
          if (opt.event === "UPDATE") {
            state.subscriptions.add(callback);
            state.filters.push(opt.filter);
            channel.stop = () => { state.subscriptions.delete(callback); };
          }
          return channel;
        },
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: async (channel: { stop: () => void }) => { channel.stop(); },
  },
}));
const row = (allowed: boolean) => ({
  data: { can_view_orders: true, can_view_costs: true,
    action_permissions_revision: allowed ? 1 : 2,
    action_permissions: { version: 1, actions: allowed ? {} : { "can_view_costs.2": { decision: "deny", scope: "company" } } },
  }, error: null as Error | null,
});
function session() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const result = renderHook(() => [usePermissions(), usePermissions()], {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...result, client };
}
afterEach(() => {
  state.read.mockReset();
  state.subscriptions.clear();
  state.filters.length = 0;
  state.preview = false;
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
});
it.each([false, true])("due sessioni ricevono la revoca senza duplicare le letture, anteprima %s", async preview => {
  state.preview = preview;
  state.read.mockResolvedValue(row(true));
  const a = session(), b = session();
  try {
    await waitFor(() => expect([a,b].every(s => s.result.current.every(p => p.canViewCosts))).toBe(true));
    expect(state.read).toHaveBeenCalledTimes(2);
    expect(state.filters).toEqual(["user_id=eq.staff", "user_id=eq.staff"]);
    state.read.mockResolvedValue(row(false));
    act(() => { state.subscriptions.forEach(callback => callback()); });
    await waitFor(() => expect([a,b].every(s => s.result.current.every(p =>
      !p.canViewCosts && p.canViewOrders && p.actionPermissionsRevision === 2))).toBe(true));
    expect(state.read).toHaveBeenCalledTimes(4);
  } finally {
    a.unmount(); b.unmount(); a.client.clear(); b.client.clear();
  }
  expect(state.subscriptions.size).toBe(0);
});
it("una lettura iniziata prima della revoca non sovrascrive i nuovi permessi", async () => {
  let complete!: (value: ReturnType<typeof row>) => void;
  state.read.mockReturnValueOnce(new Promise(resolve => { complete = resolve; })).mockResolvedValue(row(false));
  const s = session();
  try {
    await waitFor(() => expect(state.subscriptions.size).toBe(1));
    act(() => { state.subscriptions.forEach(callback => callback()); });
    await waitFor(() => expect(s.result.current[0].actionPermissionsRevision).toBe(2));
    await act(async () => { complete(row(true)); });
    expect(s.result.current[0].canViewCosts).toBe(false);
    expect(state.read).toHaveBeenCalledTimes(2);
  } finally { s.unmount(); s.client.clear(); }
});
it("una sola verifica periodica in primo piano recupera un evento perso", async () => {
  const timers = vi.spyOn(globalThis, "setInterval");
  state.preview = true;
  state.read.mockResolvedValue(row(true));
  const s = session();
  try {
    await waitFor(() => expect(s.result.current[0].canViewCosts).toBe(true));
    const checks = timers.mock.calls.filter(([, ms]) => ms === 30_000);
    expect(checks).toHaveLength(1);
    const poll = checks[0][0] as () => void;
    state.read.mockResolvedValue(row(false));
    const focused = vi.spyOn(focusManager, "isFocused").mockReturnValue(false);
    act(poll);
    expect(state.read).toHaveBeenCalledTimes(1);
    focused.mockReturnValue(true);
    act(poll);
    await waitFor(() => expect(s.result.current[0].canViewCosts).toBe(false));
    expect(state.read).toHaveBeenCalledTimes(2);
  } finally { s.unmount(); s.client.clear(); }
});
