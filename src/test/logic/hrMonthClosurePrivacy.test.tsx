import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useHrMonthClosure } from "@/hooks/useHrMonthClosure";

const AZIENDA = "azienda-test";
const MESE = "2026-09";
const CHIAVE_STORICO = ["hr-month-history", AZIENDA, MESE];
const CHIUSURA: NonNullable<ReturnType<typeof useHrMonthClosure>["query"]["data"]> = {
  company_id: AZIENDA,
  mese: "2026-09-01",
  stato: "chiuso" as const,
  revisione: 1,
  chiuso_il: "2026-10-02T09:00:00Z",
  riaperto_il: null,
};
const STORICO: NonNullable<ReturnType<typeof useHrMonthClosure>["history"]["data"]> = [{
  id: "evento-test",
  revisione: 1,
  stato: "chiuso",
  attore: "amministratore-test",
  registrato_il: "2026-10-02T09:00:00Z",
  motivo: "Motivo interno di chiusura del mese.",
}];

const accesso = vi.hoisted(() => ({ admin: true, solaLettura: false, from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-test" }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: accesso.admin, solaLettura: accesso.solaLettura, isLoading: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: accesso.from, rpc: accesso.rpc } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  accesso.admin = true;
  accesso.solaLettura = false;
  vi.clearAllMocks();
});

function cacheConMeseChiuso() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false } },
  });
  client.setQueryData(["hr-month-closure", AZIENDA, MESE], CHIUSURA);
  client.setQueryData(CHIAVE_STORICO, STORICO);
  return client;
}

function montaChiusura(client: QueryClient) {
  return renderHook(() => useHrMonthClosure(MESE), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

it("revocato l’accesso amministratore, restituisce lo stato mese senza eventi o errori dello storico in cache", async () => {
  const client = cacheConMeseChiuso();
  const errore = new Error("Ultima lettura dello storico non disponibile");
  await expect(client.fetchQuery({
    queryKey: CHIAVE_STORICO,
    queryFn: async () => { throw errore; },
  })).rejects.toBe(errore);

  const view = montaChiusura(client);
  try {
    expect(view.result.current.history.data).toEqual(STORICO);
    expect(view.result.current.history.isError).toBe(true);
    expect(view.result.current.history.error).toBe(errore);
    expect(view.result.current.canEdit).toBe(true);

    accesso.admin = false;
    view.rerender();

    expect(view.result.current.query.data).toEqual(CHIUSURA);
    expect(view.result.current.history.data).toBeUndefined();
    expect(view.result.current.history.isError).toBe(false);
    expect(view.result.current.history.error).toBeNull();
    expect(view.result.current.canEdit).toBe(false);
    expect(client.getQueryData(CHIAVE_STORICO)).toEqual(STORICO);
    expect(accesso.from).not.toHaveBeenCalled();
    expect(accesso.rpc).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    client.clear();
  }
});

it("l’amministratore in sola lettura conserva stato e storico senza facoltà di chiusura", () => {
  accesso.solaLettura = true;
  const client = cacheConMeseChiuso();
  const view = montaChiusura(client);
  try {
    expect(view.result.current.query.data).toEqual(CHIUSURA);
    expect(view.result.current.history.data).toEqual(STORICO);
    expect(view.result.current.canEdit).toBe(false);
    expect(accesso.from).not.toHaveBeenCalled();
    expect(accesso.rpc).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    client.clear();
  }
});
