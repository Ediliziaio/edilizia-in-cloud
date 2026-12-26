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
/** I controlli periodici accesi (uno per sessione): la revoca arriva da lì, senza canali in diretta. */
const controlli = (timers: { mock: { calls: unknown[][] } }) =>
  timers.mock.calls.filter(([, ms]) => ms === 30_000).map(([giro]) => giro as () => void);
it.each([false, true])("due sessioni ricevono la revoca senza duplicare le letture, anteprima %s", async preview => {
  const timers = vi.spyOn(globalThis, "setInterval"), fermati = vi.spyOn(globalThis, "clearInterval");
  vi.spyOn(focusManager, "isFocused").mockReturnValue(true);
  state.preview = preview;
  state.read.mockResolvedValue(row(true));
  const a = session(), b = session();
  try {
    await waitFor(() => expect([a,b].every(s => s.result.current.every(p => p.canViewCosts))).toBe(true));
    expect(state.read).toHaveBeenCalledTimes(2);
    expect(controlli(timers)).toHaveLength(2);
    state.read.mockResolvedValue(row(false));
    act(() => { controlli(timers).forEach(giro => giro()); });
    await waitFor(() => expect([a,b].every(s => s.result.current.every(p =>
      !p.canViewCosts && p.canViewOrders && p.actionPermissionsRevision === 2))).toBe(true));
    expect(state.read).toHaveBeenCalledTimes(4);
  } finally {
    a.unmount(); b.unmount(); a.client.clear(); b.client.clear();
  }
  const accesi = timers.mock.results.filter((_, i) => timers.mock.calls[i][1] === 30_000).map(r => r.value);
  accesi.forEach(id => expect(fermati).toHaveBeenCalledWith(id));
  expect(state.subscriptions.size).toBe(0);
});
it("una lettura lenta iniziata prima della revoca non si raddoppia e viene corretta al giro dopo", async () => {
  const timers = vi.spyOn(globalThis, "setInterval");
  vi.spyOn(focusManager, "isFocused").mockReturnValue(true);
  let complete!: (value: ReturnType<typeof row>) => void;
  state.read.mockReturnValueOnce(new Promise(resolve => { complete = resolve; })).mockResolvedValue(row(false));
  const s = session();
  try {
    await waitFor(() => expect(state.read).toHaveBeenCalledTimes(1));
    const [giro] = controlli(timers);
    act(giro);
    expect(state.read).toHaveBeenCalledTimes(1);
    await act(async () => { complete(row(true)); });
    act(giro);
    await waitFor(() => expect(s.result.current[0].actionPermissionsRevision).toBe(2));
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
