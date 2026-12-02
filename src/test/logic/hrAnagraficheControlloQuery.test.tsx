import { keepPreviousData, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHrAnagraficheControllo } from "@/hooks/useHrAnagraficheControllo";
import type { ProfiloControlloHr } from "@/lib/personale/hrAnagraficheControllo";

const mock = vi.hoisted(() => ({
  auth: { effectiveCompany: { id: "demo" }, user: { id: "user-1" } },
  permissions: { canViewPersone: true, isLoading: false },
  from: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => mock.auth }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => mock.permissions }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));

interface Lettura {
  table: string;
  select?: string;
  scope?: [string, string];
  order: string[];
  range?: [number, number];
  signal?: AbortSignal;
}

interface EsitoLettura {
  data: ProfiloControlloHr[] | null;
  error: Error | null;
}

const calls: Lettura[] = [];
const clients: QueryClient[] = [];
const profilo = (id: string, company = "demo"): ProfiloControlloHr => ({
  id, company_id: company, nome: "Sofia", cognome: "Omonime", employee_id: null,
  matricola: null, codice_fiscale: null, data_assunzione: null, data_cessazione: null, attivo: null,
});
const payload = (data: ProfiloControlloHr[]): EsitoLettura => ({ data, error: null });
let respond: (call: Lettura) => Promise<EsitoLettura>;

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, placeholderData: keepPreviousData } } });
  clients.push(client);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { ...renderHook(() => useHrAnagraficheControllo(), { wrapper }), client };
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  mock.auth = { effectiveCompany: { id: "demo" }, user: { id: "user-1" } };
  mock.permissions = { canViewPersone: true, isLoading: false };
  respond = async () => payload([profilo("p-1"), profilo("p-2")]);
  mock.from.mockImplementation((table: string) => {
    const call: Lettura = { table, order: [] };
    const builder = {
      select(columns: string) { call.select = columns; return builder; },
      eq(key: string, value: string) { call.scope = [key, value]; return builder; },
      order(key: string) { call.order.push(key); return builder; },
      range(from: number, to: number) { call.range = [from, to]; return builder; },
      abortSignal(signal: AbortSignal) {
        call.signal = signal;
        calls.push(call);
        return respond(call);
      },
    };
    return builder;
  });
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach(client => client.clear());
});

describe("Lettura del controllo anagrafiche", () => {
  it("legge tutte le pagine con selezione minima, per azienda, in ordine stabile e con segnale di annullamento", async () => {
    respond = async call => payload(call.range?.[0] === 0
      ? Array.from({ length: 500 }, (_, i) => ({ ...profilo(`p-${i}`), cognome: `Unico-${i}` }))
      : [profilo("ultimo")]);
    const { result } = mount();
    await waitFor(() => expect(result.current.data?.conteggi.profili).toBe(501));
    expect(calls.map(c => c.range)).toEqual([[0, 499], [500, 999]]);
    for (const call of calls) {
      expect(call.table).toBe("hr_profili");
      expect(call.scope).toEqual(["company_id", "demo"]);
      expect(call.order).toEqual(["cognome", "nome", "id"]);
      expect(call.signal).toBeInstanceOf(AbortSignal);
      expect(call.select?.split(",")).toEqual(expect.arrayContaining(["id", "company_id", "attivo", "employee_id", "codice_fiscale"]));
      expect(call.select).not.toMatch(/\*|iban|pin|password|email|telefono|retribuzione|credenziali/i);
    }
    expect(result.current.data).toMatchObject({ companyId: "demo", userId: "user-1" });
  });

  it("non produce risultati parziali se una pagina successiva fallisce", async () => {
    respond = async call => call.range?.[0] === 0
      ? payload(Array.from({ length: 500 }, (_, i) => profilo(`p-${i}`)))
      : { data: null, error: new Error("Pagina non disponibile") };
    const { result } = mount();
    await waitFor(() => expect(result.current.query.isError).toBe(true));
    expect(calls).toHaveLength(2);
    expect(result.current.data).toBeUndefined();
  });

  it("rifiuta un record fuori azienda anche se il client riceve una pagina riuscita", async () => {
    respond = async () => payload([profilo("p-1"), profilo("other-p-1", "other")]);
    const { result } = mount();
    await waitFor(() => expect(result.current.query.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it("al cambio azienda o utente non mostra i risultati precedenti forniti come placeholder", async () => {
    const { result, rerender, client } = mount();
    await waitFor(() => expect(result.current.data?.companyId).toBe("demo"));
    respond = async () => new Promise<never>(() => {});
    mock.auth.effectiveCompany = { id: "seconda" };
    rerender();
    expect(result.current.query.isPlaceholderData).toBe(true);
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(calls.at(-1)?.scope).toEqual(["company_id", "seconda"]));
    const richiestaSeconda = calls.at(-1)!;
    mock.auth.user = { id: "user-2" };
    rerender();
    expect(richiestaSeconda.signal?.aborted).toBe(true);
    expect(result.current.data).toBeUndefined();
    expect(client.getQueryState(["hr-anagrafiche-controllo", "seconda", "user-2"])).toBeDefined();
  });

  it("con lo stesso tenant ma altro utente scarta un risultato precedente marcato come placeholder", async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.data?.userId).toBe("user-1"));
    respond = async () => new Promise<never>(() => {});
    mock.auth.user = { id: "user-2" };
    rerender();
    expect(result.current.query.isPlaceholderData).toBe(true);
    expect(result.current.data).toBeUndefined();
  });

  it("non interroga durante la verifica dei permessi e non continua a pubblicare cache alla revoca", async () => {
    mock.permissions.isLoading = true;
    const { result, rerender } = mount();
    expect(result.current.allowed).toBe(false);
    expect(mock.from).not.toHaveBeenCalled();
    mock.permissions.isLoading = false;
    rerender();
    await waitFor(() => expect(result.current.data?.conteggi.profili).toBe(2));
    mock.permissions.canViewPersone = false;
    rerender();
    expect(result.current.allowed).toBe(false);
    expect(result.current.data).toBeUndefined();
    expect(mock.from).toHaveBeenCalledOnce();
  });
});
