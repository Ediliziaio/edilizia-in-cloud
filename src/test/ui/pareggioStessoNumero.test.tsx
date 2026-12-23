/**
 * Lo stesso punto di pareggio nei due riquadri del Cruscotto (23/12/2026).
 *
 * Gli indicatori guida chiamano `useMarginData({ conVendutoMensile: false })`, il riquadro
 * del pareggio `useMarginData()`. Da quando i costi fissi tolgono le ore interne delle
 * commesse sulla finestra del venduto, dipendono dalle date di vendita: senza leggerle gli
 * indicatori ripiegavano su created_at e, per chi ha importato lo storico in un giorno,
 * toglievano in un mese le ore di dodici. Qui: stesso numero nelle due chiamate, nessun
 * numero finché le date non ci sono, nessun numero se la lettura fallisce, e le ore delle
 * commesse interne restano nei costi fissi.
 */
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const giorno = (mesiFa: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() - mesiFa);
  return d.toLocaleDateString("en-CA");
};
const ieri = new Date(Date.now() - 86_400_000).toISOString();

const m = vi.hoisted(() => ({
  rate: vi.fn(),
  ordini: [] as Array<Record<string, unknown>>,
  economia: [] as Array<Record<string, unknown>>,
  squadre: [] as Array<Record<string, unknown>>,
  costi: [] as Array<Record<string, unknown>>,
  dipendenti: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az-prova" } }) }));
vi.mock("@/lib/orders/archivedOrderScope", () => ({ loadArchivedOrderIds: async (): Promise<string[]> => [] }));
vi.mock("@/hooks/useParametriCostoPersonale", () => ({ useParametriCostoPersonale: () => ({ data: undefined as unknown }) }));
vi.mock("@/lib/costoPersonale", () => ({ costoMensileVero: (e: { gross_salary: number }) => e.gross_salary }));
vi.mock("@/lib/economiaCommesse", () => ({
  leggiEconomiaCommesse: async (ids: string[]) => m.economia.filter((r) => ids.includes(r.id as string)),
}));
vi.mock("@/integrations/supabase/client", () => {
  const tabella = (nome: string) => {
    const filtri: Array<(r: Record<string, unknown>) => boolean> = [];
    const b: Record<string, unknown> = {};
    for (const k of ["select", "eq", "is", "gte", "order", "range", "or"]) b[k] = () => b;
    b.neq = (col: string, val: unknown) => { filtri.push((r) => r[col] !== val); return b; };
    b.in = (col: string, vals: unknown[]) => { filtri.push((r) => vals.includes(r[col])); return b; };
    const righe = () => {
      const base = nome === "orders" ? m.ordini : nome === "order_external_teams" ? m.squadre
        : nome === "company_costs" ? m.costi : nome === "employees" ? m.dipendenti : [];
      return base.filter((r) => filtri.every((f) => f(r)));
    };
    b.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
      Promise.resolve({ data: righe(), error: null }).then(ok, ko);
    return b;
  };
  return { supabase: { from: tabella, rpc: (...a: unknown[]) => m.rate(...a) } };
});

import { useMarginData } from "@/hooks/useMarginData";

const avvolgi = (client: QueryClient) => ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const nuovoClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  // Storico importato in un giorno: tutte le commesse create ieri, vendute nei mesi prima.
  m.ordini = [
    { id: "o-vecchia", order_type: "privato", created_at: ieri, work_start_date: giorno(18), deposit_expected_date: null, deposit_paid_date: null },
    { id: "o-recente", order_type: "privato", created_at: ieri, work_start_date: giorno(6), deposit_expected_date: null, deposit_paid_date: null },
    { id: "o-interna", order_type: "interna", created_at: ieri, work_start_date: giorno(3), deposit_expected_date: null, deposit_paid_date: null },
  ];
  m.economia = [
    { id: "o-vecchia", created_at: ieri, preventivo_totale: 50_000, consuntivo: 30_000, margine: 20_000, margine_perc: 40, costo_manodopera: 0 },
    // 30.000 di manodopera, di cui 6.000 squadre esterne: 24.000 di ore interne.
    { id: "o-recente", created_at: ieri, preventivo_totale: 100_000, consuntivo: 40_000, margine: 60_000, margine_perc: 60, costo_manodopera: 30_000 },
    // Commessa interna: nessuna vendita la copre, le sue ore restano nei costi fissi.
    { id: "o-interna", created_at: ieri, preventivo_totale: 0, consuntivo: 12_000, margine: -12_000, margine_perc: 0, costo_manodopera: 12_000 },
  ];
  m.squadre = [{ order_id: "o-recente", total_cost: 7_320, vat_rate: 22 }];
  m.costi = [
    { id: "c1", amount: 2_000, category: "Affitto", recurrence: "monthly", allocations: null, quota_magazzino: null, ripartizione_categorie: null },
    { id: "c2", amount: 6_000, category: "Stipendi", recurrence: "monthly", allocations: null, quota_magazzino: null, ripartizione_categorie: null },
  ];
  m.dipendenti = [{ gross_salary: 6_000 }];
  m.rate.mockReset();
  m.rate.mockResolvedValue({ data: [], error: null });
});
afterEach(cleanup);

// Ore interne in finestra: 24.000 su 12 mesi pieni (c'è una commessa più vecchia) = 2.000/mese.
// Costi fissi: affitto 2.000 + stipendi 6.000 − 2.000 = 6.000. La voce «Stipendi» non si somma.
const ATTESO = 6_000;

describe("useMarginData: stesso pareggio con e senza il venduto mensile", () => {
  it("gli indicatori e il riquadro danno gli stessi costi fissi e lo stesso pareggio", async () => {
    const indicatori = renderHook(() => useMarginData({ conVendutoMensile: false }), { wrapper: avvolgi(nuovoClient()) });
    const riquadro = renderHook(() => useMarginData(), { wrapper: avvolgi(nuovoClient()) });
    await waitFor(() => expect(indicatori.result.current.isLoading).toBe(false));
    await waitFor(() => expect(riquadro.result.current.isLoading).toBe(false));

    for (const r of [indicatori.result.current, riquadro.result.current]) {
      expect(r.isError).toBe(false);
      expect(r.totalFixedCostsMonthly).toBeCloseTo(ATTESO, 6);
      expect(r.personale.quotaNelleCommesse).toBeCloseTo(2_000, 6);
      expect(r.personale.vociEscluse).toBe(6_000);
    }
    expect(indicatori.result.current.breakEvenAnnual).toBeCloseTo(riquadro.result.current.breakEvenAnnual, 6);
    expect(indicatori.result.current.statoPareggio).toBe("calcolabile");
    // Gli indicatori leggono le date perché ci sono ore interne.
    expect(m.rate).toHaveBeenCalled();
  });

  it("senza ore interne gli indicatori non leggono le date", async () => {
    m.economia = m.economia.map((r) => ({ ...r, costo_manodopera: 0 }));
    const { result } = renderHook(() => useMarginData({ conVendutoMensile: false }), { wrapper: avvolgi(nuovoClient()) });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(m.rate).not.toHaveBeenCalled();
    expect(result.current.totalFixedCostsMonthly).toBeCloseTo(8_000, 6);
  });

  it("finché le date non arrivano non c'è un numero provvisorio", async () => {
    m.rate.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useMarginData({ conVendutoMensile: false }), { wrapper: avvolgi(nuovoClient()) });
    await waitFor(() => expect(m.rate).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.statoPareggio).toBe("dati_mancanti");
  });

  it("se la lettura delle date fallisce è un errore, non un pareggio", async () => {
    m.rate.mockResolvedValue({ data: null, error: { message: "timeout" } });
    const { result } = renderHook(() => useMarginData({ conVendutoMensile: false }), { wrapper: avvolgi(nuovoClient()) });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.statoPareggio).toBe("dati_mancanti");
    expect(result.current.breakEvenAnnual).toBe(0);
  });

  it("le ore della commessa interna restano nei costi fissi", async () => {
    // Se la commessa interna fosse contata, 12.000 in più di ore: quota 3.000, costi fissi 5.000.
    const { result } = renderHook(() => useMarginData(), { wrapper: avvolgi(nuovoClient()) });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.orders.map((o) => o.orderId)).not.toContain("o-interna");
    expect(result.current.totalFixedCostsMonthly).toBeCloseTo(ATTESO, 6);
  });
});
