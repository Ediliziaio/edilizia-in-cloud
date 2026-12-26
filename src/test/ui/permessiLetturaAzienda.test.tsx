import { act, renderHook, waitFor } from "@testing-library/react";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { usePermissions } from "@/hooks/usePermissions";

const fixture = vi.hoisted(() => {
  const responses = new Map<string, { data: Record<string, unknown> | null; error: Error | null }>();
  return { aperto: vi.fn(), chiuso: vi.fn(), responses, deleghe: {} as Record<string, string>, auth: { user: { id: "utente" }, role: "company_staff", effectiveCompany: { id: "a" }, multiCompanyAccesses: [] as unknown[] } };
});

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => fixture.auth }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({ useCurrentCommercialistaAccessMode: (azienda: string | null) => ({ data: azienda ? fixture.deleghe[azienda] ?? null : null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      let company = "";
      const query = {
        select: () => query,
        eq: (key: string, value: string) => {
          if (key === "company_id") company = value;
          return query;
        },
        abortSignal: () => query,
        returns: () => query,
        maybeSingle: async () => fixture.responses.get(company) ?? { data: null, error: null },
      };
      return query;
    },
    channel: () => {
      fixture.aperto();
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: fixture.chiuso,
  },
}));

it("distingue un errore durante il cambio azienda, una rilettura riuscita e una riga assente", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  fixture.responses.set("a", { data: { can_view_orders: true, can_view_order_amounts: true }, error: null });
  fixture.responses.set("b", { data: null, error: new Error("Errore del servizio") });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result, rerender, unmount } = renderHook(() => usePermissions(), { wrapper });

  try {
    await waitFor(() => expect(result.current.canViewOrders).toBe(true));
    expect(result.current.canViewOrderAmounts).toBe(true);
    fixture.auth.effectiveCompany = { id: "b" };
    rerender();

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.canViewOrderAmounts).toBe(false);
    expect(result.current.canViewOrderPaymentStatus).toBe(false);
    expect(result.current.loadError).toBe("Errore del servizio");

    fixture.responses.set("b", { data: { can_view_orders: true, can_view_order_amounts: false, can_view_order_payment_status: true }, error: null });
    await act(() => client.invalidateQueries({ queryKey: ["staff-permissions", "utente", "b"] }));
    await waitFor(() => expect(result.current.canViewOrderPaymentStatus).toBe(true));
    expect(result.current.canViewOrderAmounts).toBe(false);
    expect(result.current.loadError).toBeFalsy();

    fixture.auth.effectiveCompany = { id: "c" };
    rerender();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.loadError).toBeFalsy();
    expect(result.current.canViewOrders).toBe(false);
    expect(result.current.canViewOrderAmounts).toBe(false);
  } finally {
    unmount();
    client.clear();
  }
});

it("non apre canali per i permessi, che non sono pubblicati in tempo reale: si rileggono ogni 30 secondi", () => {
  fixture.aperto.mockClear();
  const intervallo = vi.spyOn(globalThis, "setInterval"), fermato = vi.spyOn(globalThis, "clearInterval");
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  // Due componenti insieme: un timer solo, che si ferma quando se ne va l'ultimo.
  const primo = renderHook(usePermissions, { wrapper }), secondo = renderHook(usePermissions, { wrapper });
  expect(fixture.aperto).not.toHaveBeenCalled();
  const timer = intervallo.mock.results.filter((_, i) => intervallo.mock.calls[i][1] === 30_000).map(r => r.value);
  expect(timer).toHaveLength(1);
  const rilettura = vi.spyOn(client, "refetchQueries").mockResolvedValue();
  const aFuoco = vi.spyOn(focusManager, "isFocused").mockReturnValue(true);
  (intervallo.mock.calls.find(c => c[1] === 30_000)![0] as () => void)();
  expect(rilettura.mock.calls.map(([f]) => (f as { queryKey: unknown[] }).queryKey.slice(0, 2))).toContainEqual(["staff-permissions", "utente"]);
  primo.unmount();
  expect(fermato).not.toHaveBeenCalledWith(timer[0]);
  secondo.unmount();
  expect(fermato).toHaveBeenCalledWith(timer[0]);
  aFuoco.mockRestore(); rilettura.mockRestore(); intervallo.mockRestore(); fermato.mockRestore();
  client.clear();
});

it("gestire acquisti non autorizza il riepilogo dei debiti della commessa", async () => {
  const { mapDbRowToPermissions } = await import("@/hooks/usePermissions");
  const acquisti = mapDbRowToPermissions({can_manage_purchasing:true, can_view_orders:true, can_view_costs:false});
  expect(acquisti.canViewCosts).toBe(true);
  expect(acquisti.canViewOrderPayables).toBe(false);
  expect(mapDbRowToPermissions({can_view_costs:true}).canViewOrderPayables).toBe(false);
  expect(mapDbRowToPermissions({can_view_orders:true,can_view_costs:true}).canViewOrderPayables).toBe(true);
});

it("lo studio tiene la delega operativa anche dove l'indirizzo non dice l'azienda", () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const prima = { role: fixture.auth.role, effectiveCompany: fixture.auth.effectiveCompany };
  fixture.auth.role = "accountant";
  fixture.auth.effectiveCompany = { id: "cliente-aperto" };
  fixture.deleghe["cliente-aperto"] = "operational";
  fixture.deleghe["altro-cliente"] = "read_only";
  try {
    // Un collegamento interno porta alla pagina senza «commercialistaCompany»: vale l'azienda aperta.
    window.history.replaceState(null, "", "/azienda/tesoreria");
    const senza = renderHook(() => usePermissions(), { wrapper });
    expect(senza.result.current.canReconcileBankTransactions).toBe(true);
    expect(senza.result.current.isAdmin).toBe(false);
    senza.unmount();
    // L'azienda scritta nell'indirizzo vince su quella aperta: la delega è la sua.
    window.history.replaceState(null, "", "/azienda/tesoreria?commercialistaMode=1&commercialistaCompany=altro-cliente");
    const con = renderHook(() => usePermissions(), { wrapper });
    expect(con.result.current.canReconcileBankTransactions).toBe(false);
    expect(con.result.current.canViewTesoreria).toBe(true);
    con.unmount();
  } finally {
    window.history.replaceState(null, "", "/");
    Object.assign(fixture.auth, prima);
    client.clear();
  }
});
