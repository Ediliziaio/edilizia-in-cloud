import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAssegnazioniCantieri } from "@/hooks/useAssegnazioniCantieri";
import { FILTRI_CANTIERI, type ElencoCantieri } from "@/lib/programmazione/assegnazioni";

const C = "d2000000-0000-4000-a000-000000000002";
const m = vi.hoisted(() => ({
  auth: { user: { id: "actor-a" }, effectiveCompany: { id: "d2000000-0000-4000-a000-000000000002" }, role: "company_admin", viewAsUserId: null as string | null, viewAsRole: null as string | null },
  permissions: { isLoading: false, loadError: null as Error | null, canViewOrders: true, canViewOperai: true, canEditOrders: true, solaLettura: false },
  rpc: vi.fn(), signals: [] as AbortSignal[],
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => m.auth }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permissions }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => C }));
vi.mock("@/hooks/useOperai", () => ({ chiaviOperai: { tutti: ["operai"] } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => {
  const promise = m.rpc(...args) as Promise<unknown>;
  const builder = Object.assign(promise, { abortSignal: (signal: AbortSignal) => { m.signals.push(signal); return builder; }, setHeader: () => builder });
  return builder;
} } }));

let client: QueryClient;
function wrapper({ children }: { children: React.ReactNode }) { return <QueryClientProvider client={client}>{children}</QueryClientProvider>; }
function elenco(): ElencoCantieri { return {
  cantieri: [{ id: "order-a", codice: "RISERVATO-A", cliente: "Cantiere visibile solo al primo attore", descrizione: null, indirizzo: null, stato: "in_corso", aperta: true, avanzamento: null, fine_prevista: null, prossima_attivita: null, ultimo_rapportino: null, incarichi: [] }],
  totale: 1, indicatori: { aperti: 1, senza_personale: 1, senza_responsabile: 1, senza_programmazione: 1 }, persone: [], squadre: [], ruoli: [],
}; }
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  m.auth.user.id = "actor-a"; m.auth.viewAsUserId = null; m.auth.viewAsRole = null;
  Object.assign(m.permissions, { isLoading: false, loadError: null, canViewOrders: true, canViewOperai: true, canEditOrders: true, solaLettura: false });
  m.signals.length = 0;
  m.rpc.mockReset().mockResolvedValue({ data: elenco(), error: null });
});
afterEach(() => { cleanup(); client.clear(); });

describe("incarichi: autorità corrente, nessun recupero di dati precedenti", () => {
  it("cambio attore nella stessa azienda nasconde subito la risposta del primo attore", async () => {
    const { result, rerender } = renderHook(() => useAssegnazioniCantieri(FILTRI_CANTIERI, 0), { wrapper });
    await waitFor(() => expect(result.current.elenco.data?.cantieri).toHaveLength(1));
    const vuoto = elenco(); vuoto.cantieri = []; vuoto.totale = 0;
    m.rpc.mockResolvedValue({ data: vuoto, error: null });
    m.auth.user.id = "actor-b";
    rerender();
    expect(result.current.elenco.data).toBeUndefined();
    await waitFor(() => expect(result.current.elenco.data?.cantieri).toHaveLength(0));
    expect(m.rpc).toHaveBeenCalledTimes(2);
  });
  it("cambio view-as nella stessa sessione non riutilizza la risposta già consultata", async () => {
    const { result, rerender } = renderHook(() => useAssegnazioniCantieri(FILTRI_CANTIERI, 0), { wrapper });
    await waitFor(() => expect(result.current.elenco.data?.totale).toBe(1));
    const vuoto = elenco(); vuoto.cantieri = []; vuoto.totale = 0;
    m.rpc.mockResolvedValue({ data: vuoto, error: null });
    m.auth.viewAsUserId = "actor-b"; m.auth.viewAsRole = "company_staff";
    rerender();
    expect(result.current.elenco.data).toBeUndefined();
    await waitFor(() => expect(result.current.elenco.data?.cantieri).toHaveLength(0));
    expect(m.rpc).toHaveBeenCalledTimes(2);
  });
  it("errore dopo una lettura valida non ripropone cantieri e persone della vecchia risposta", async () => {
    const { result } = renderHook(() => useAssegnazioniCantieri(FILTRI_CANTIERI, 0), { wrapper });
    await waitFor(() => expect(result.current.elenco.data?.totale).toBe(1));
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Accesso revocato" } });
    await act(async () => { await result.current.elenco.refetch(); });
    await waitFor(() => expect(result.current.elenco.isError).toBe(true));
    expect(result.current.elenco.data).toBeUndefined();
  });
  it("revoca del permesso nasconde i dati senza eseguire un'altra richiesta", async () => {
    const { result, rerender } = renderHook(() => useAssegnazioniCantieri(FILTRI_CANTIERI, 0), { wrapper });
    await waitFor(() => expect(result.current.elenco.data?.totale).toBe(1));
    m.permissions.canViewOrders = false;
    rerender();
    expect(result.current.elenco.data).toBeUndefined();
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });
  it("risposta tardiva del precedente attore non ricompare dopo revoca", async () => {
    let resolve!: (value: { data: ElencoCantieri; error: null }) => void;
    m.rpc.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const { result, rerender } = renderHook(() => useAssegnazioniCantieri(FILTRI_CANTIERI, 0), { wrapper });
    await waitFor(() => expect(m.rpc).toHaveBeenCalled());
    m.auth.user.id = "actor-b"; m.permissions.canViewOrders = false;
    rerender();
    await act(async () => { resolve({ data: elenco(), error: null }); });
    await waitFor(() => expect(result.current.elenco.isFetching).toBe(false));
    expect(result.current.elenco.data).toBeUndefined();
  });
});
