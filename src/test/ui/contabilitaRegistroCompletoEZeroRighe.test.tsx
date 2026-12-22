// 21/12/2026: il registro di prima nota esportato si fermava a mille righe, e tre salvataggi dicevano «fatto»
// anche quando le regole di accesso non lasciavano toccare nessuna riga.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TETTO_SERVER = 1000;
const s = vi.hoisted(() => ({
  totale: 0, toccate: 0, erroreRpc: false,
  intervalli: [] as Array<[number, number]>, ordini: [] as string[],
  scritture: [] as Array<{ tabella: string; filtri: Record<string, unknown> }>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: () => {
    const esito = s.erroreRpc
      ? { data: null as unknown, error: { message: "Rete assente" } as unknown }
      : { data: [] as unknown, error: null as unknown };
    return Object.assign(Promise.resolve(esito), { abortSignal: () => Promise.resolve(esito) });
  },
  from: (tabella: string) => {
    let da = 0, a = TETTO_SERVER - 1, scrive = false, export_ = true;
    const filtri: Record<string, unknown> = {}, ordini: string[] = [];
    const q: Record<string, unknown> = {};
    for (const k of ["select", "gte", "lte", "ilike", "in"]) q[k] = () => q;
    q.limit = () => q; // il server ignora i limiti oltre il suo tetto
    q.abortSignal = () => { export_ = false; return q; };
    q.eq = (c: string, v: unknown) => { filtri[c] = v; return q; };
    q.order = (c: string) => { ordini.push(c); return q; };
    q.range = (x: number, y: number) => { da = x; a = y; return q; };
    q.update = () => { scrive = true; return q; };
    q.then = (ok: (x: unknown) => unknown) => {
      if (scrive) {
        s.scritture.push({ tabella, filtri });
        return Promise.resolve({ data: Array.from({ length: s.toccate }, () => ({ id: "r" })), error: null }).then(ok);
      }
      if (export_) { s.intervalli.push([da, a]); s.ordini = ordini; }
      const n = Math.max(0, Math.min(a - da + 1, TETTO_SERVER, s.totale - da));
      return Promise.resolve({ data: Array.from({ length: n }, (_, i) => ({ id: `m${da + i}` })), count: s.totale, error: null }).then(ok);
    };
    return q;
  },
} }));

import { toast } from "sonner";
import { usePrimaNota } from "@/hooks/usePrimaNota";
import { useDismettiCespite } from "@/hooks/controlloGestione/usePatrimonioCespiti";
import { QuadraturaBanca } from "@/components/contabilita/QuadraturaBanca";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
beforeEach(() => { Object.assign(s, { totale: 0, toccate: 0, erroreRpc: false, intervalli: [], ordini: [], scritture: [] }); vi.clearAllMocks(); });
afterEach(cleanup);

describe("registro di prima nota esportato", () => {
  it("contiene tutti i movimenti anche oltre le mille righe per richiesta", async () => {
    s.totale = 2579;
    const { result } = renderHook(() => usePrimaNota(), { wrapper });
    const righe = await result.current.fetchAllForExport();
    expect(righe).toHaveLength(2579);
    expect(new Set(righe.map((r) => r.id)).size).toBe(2579);
    expect(s.intervalli).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    // Senza un ordine univoco due pagine possono ripetere o saltare righe.
    expect(s.ordini.at(-1)).toBe("id");
  });
});

describe("zero righe toccate non è un salvataggio", () => {
  const MOTIVO = "Salvataggio non riuscito: controlla i permessi o riprova.";
  it("nota di prima nota", async () => {
    const { result } = renderHook(() => usePrimaNota(), { wrapper });
    await act(async () => { await expect(result.current.updateNotes("r1", "ciao")).rejects.toThrow(MOTIVO); });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Nota non salvata", { description: MOTIVO });
    s.toccate = 1;
    await act(async () => { await result.current.updateNotes("r1", "ciao"); });
    expect(toast.success).toHaveBeenCalledWith("Nota salvata");
    expect(s.scritture.at(-1)).toEqual({ tabella: "prima_nota_entries", filtri: { id: "r1", company_id: "demo" } });
  });
  it("dismissione di un cespite", async () => {
    const { result } = renderHook(() => useDismettiCespite(), { wrapper });
    await act(async () => { await expect(result.current.mutateAsync("c1")).rejects.toThrow(MOTIVO); });
    s.toccate = 1;
    await act(async () => { await result.current.mutateAsync("c1"); });
    expect(s.scritture.at(-1)).toEqual({ tabella: "cespiti", filtri: { id: "c1", company_id: "demo" } });
  });
});

it("la quadratura di banca che non risponde si vede, non sparisce", async () => {
  s.erroreRpc = true;
  render(<QuadraturaBanca companyId="demo" />, { wrapper });
  await waitFor(() => expect(screen.getByRole("button", { name: /riprova/i })).toBeTruthy());
});
