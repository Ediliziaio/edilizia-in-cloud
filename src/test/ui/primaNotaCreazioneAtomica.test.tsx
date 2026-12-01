import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ACCONTI_SU_FATTURE_IN_CLOUD } from "@/lib/fatturazione/incassi";
import { usePrimaNota } from "@/hooks/usePrimaNota";

const m = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), remove: vi.fn(), push: vi.fn(), paid: 40 }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, user: { id: "utente" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (name: string, args: unknown) => name === "prima_nota_registra_manuale"
    ? m.rpc(name, args) : { abortSignal: () => Promise.resolve({ data: [], error: null }) },
  functions: { invoke: m.push },
  from: (table: string) => {
    const q = { select: () => q, eq: () => q, gte: () => q, lte: () => q, order: () => q, range: () => q,
      abortSignal: () => q, insert: m.insert, delete: m.remove,
      maybeSingle: async () => ({ data: table === "invoices" ? { external_provider: "fattureincloud", total: 40, paid_amount: m.paid } : null, error: null as null }),
      then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(r),
    }; return q;
  },
  auth: { getUser: async () => ({ data: { user: { id: "utente" } } }) },
} }));
beforeEach(() => {
  m.paid = 40; m.rpc.mockReset();
  m.rpc.mockResolvedValue({ data: { esito: "creata", id: "pn-1", invoice_id: null, replayed: false }, error: null });
  m.push.mockResolvedValue({ data: { ok: true }, error: null });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const richiesta = { companyId: "demo", id: "f50bf572-0f97-4845-995e-9ef7b6be5c39",
  dati: { direction: "uscita" as const, category: "altro", description: "Pagamento sintetico", amount: 40, entry_date: "2026-12-01" },
  impronta: "snapshot", conferma: false };
function setup() {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return renderHook(() => usePrimaNota({}, 1, 50, { includeMonthlyChart: false }), {
    wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={q}>{children}</QueryClientProvider>,
  });
}
it("crea mediante la sola RPC atomica senza INSERT o compensation DELETE client", async () => {
  const { result } = setup();
  await act(async () => { await result.current.create.mutateAsync(richiesta); });
  expect(m.rpc).toHaveBeenCalledWith("prima_nota_registra_manuale", expect.objectContaining({ p_request: richiesta.id, p_dati: richiesta.dati }));
  expect(m.insert).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
});


it("dopo timeout riusa esattamente UUID e payload senza fallback di scrittura", async () => {
  m.rpc.mockRejectedValueOnce(new Error("Timeout"));
  const { result } = setup();
  await act(async () => { await expect(result.current.create.mutateAsync(richiesta)).rejects.toMatchObject({ definitivo: false }); });
  m.rpc.mockResolvedValueOnce({ data: { esito: "gia_registrata", id: "pn-1", invoice_id: null, replayed: true }, error: null });
  await act(async () => { await result.current.create.mutateAsync(richiesta); });
  expect(m.rpc.mock.calls[1]).toEqual(m.rpc.mock.calls[0]);
  expect(m.insert).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
});

it("un replay Fatture in Cloud non ripete il push e segnala soltanto allineamento da verificare", async () => {
  m.rpc.mockResolvedValue({ data: { esito: "gia_registrata", id: "pn-1", invoice_id: "i1", replayed: true }, error: null });
  const { result } = setup();
  await act(async () => {
    const esito = await result.current.create.mutateAsync({ ...richiesta, dati: { ...richiesta.dati, direction: "entrata", invoice_id: "i1" } });
    expect(esito).toMatchObject({ esito: "gia_registrata", allineamento: "da_verificare" });
  });
  expect(m.push).not.toHaveBeenCalled();
});

it("il primo saldo mantiene il push best effort senza attivare gli acconti remoti", async () => {
  m.rpc.mockResolvedValue({ data: { esito: "creata", id: "pn-1", invoice_id: "i1", replayed: false }, error: null });
  const { result } = setup();
  await act(async () => { await result.current.create.mutateAsync({ ...richiesta, dati: { ...richiesta.dati, direction: "entrata", invoice_id: "i1" } }); });
  expect(m.push).toHaveBeenCalledWith("billing-payment-push", { body: { invoice_id: "i1", paid_date: "2026-12-01" } });
  expect(ACCONTI_SU_FATTURE_IN_CLOUD).toBe(false);
});

it("un acconto locale non genera chiamate incrementali Fatture in Cloud", async () => {
  m.paid = 10;
  m.rpc.mockResolvedValue({ data: { esito: "creata", id: "pn-1", invoice_id: "i1", replayed: false }, error: null });
  const { result } = setup();
  await act(async () => { await result.current.create.mutateAsync({ ...richiesta, dati: { ...richiesta.dati, direction: "entrata", invoice_id: "i1", amount: 10 } }); });
  expect(m.push).not.toHaveBeenCalled();
});

it("da_verificare non viene trattato come registrazione creata", async () => {
  m.rpc.mockResolvedValue({ data: { esito: "da_verificare", candidati: [], impronta: "nuova", replayed: false }, error: null });
  const { result } = setup();
  await act(async () => { expect(await result.current.create.mutateAsync(richiesta)).toMatchObject({ esito: "da_verificare" }); });
  expect(m.push).not.toHaveBeenCalled(); expect(m.insert).not.toHaveBeenCalled();
});

it.each([
  ["PT409", true], ["42501", true], ["PGRST202", true],
])("errore server %s senza INSERT client o perdita del codice", async (code, definitivo) => {
  m.rpc.mockResolvedValue({ data: null, error: { code, message: "Richiesta rifiutata" } });
  const { result } = setup();
  await act(async () => { await expect(result.current.create.mutateAsync(richiesta)).rejects.toMatchObject({ code, definitivo }); });
  expect(m.insert).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
});

it("una risposta finale malformata è un esito incerto e non attiva fallback", async () => {
  m.rpc.mockResolvedValue({ data: { esito: "creata" }, error: null });
  const { result } = setup();
  await act(async () => { await expect(result.current.create.mutateAsync(richiesta)).rejects.toMatchObject({ definitivo: false }); });
  expect(m.insert).not.toHaveBeenCalled();
});

it("una richiesta di un’altra azienda non viene inviata alla RPC", async () => {
  const { result } = setup();
  await act(async () => { await expect(result.current.create.mutateAsync({ ...richiesta, companyId: "altra" })).rejects.toMatchObject({ code: "42501" }); });
  expect(m.rpc).not.toHaveBeenCalled(); expect(m.insert).not.toHaveBeenCalled();
});
