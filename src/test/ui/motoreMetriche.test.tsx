/** I numeri e i grafici delle metriche dentro una dashboard: si leggono sul periodo della cornice, gli andamenti su dodici mesi. */
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreeInUso } from "@/components/dashboard/AreeInUso";
import type { Blocco } from "@/lib/cruscotto/blocchi";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import type { DashboardWidget } from "@/lib/dashboardBuilder/types";

interface Chiesta { metricId: string; breakdown?: string; filters?: Record<string, unknown> }
const m = vi.hoisted(() => ({ chieste: [] as Chiesta[], negate: [] as string[] }));
vi.mock("@/lib/dashboardBuilder/api", () => ({
  getMetric: async (r: Chiesta) => {
    m.chieste.push(r);
    if (m.negate.includes(r.metricId)) throw new Error("Permesso negato per la metrica");
    const passato = String(r.filters?.from).startsWith("2026-12-07");
    return { value: passato ? 5 : 10, breakdown: r.breakdown === "month" ? [{ key: "2026-12", label: "dic 26", value: 10 }] : [], meta: { metric_id: r.metricId, period_from: null as string | null, period_to: null as string | null, generated_at: "2026-12-23T10:00:00Z" } };
  },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, isAdmin: true }) }));

const w = (id: string, type: DashboardWidget["type"], config: DashboardWidget["config"]): DashboardWidget => ({ id, type, x: 0, y: 0, w: 3, h: 2, config });
const numero = (id: string, metric: string, altro = {}): Blocco => ({ tipo: "numeri", id: `g-${id}`, titolo: "", voci: [{ id, widget: w(id, "kpi_card", { metric, ...altro }) }] });
const grafico = (id: string, metric: string, breakdown: "month" | "source"): Blocco => ({ tipo: "widget", id, widget: w(id, "chart_bar", { metric, breakdown }) });

function monta(blocchi: Blocco[], inPiu?: DashboardWidget[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let periodo: ReturnType<typeof usePeriodoCruscotti>;
  function Prova() {
    periodo = usePeriodoCruscotti();
    return <AreeInUso blocchi={blocchi} inPiu={inPiu}>{(a) => <output>{JSON.stringify(Object.fromEntries(Object.entries(a.metriche).map(([id, r]) => [id, [r.status, r.value ?? null, r.meta?.previous_value ?? null]])))}</output>}</AreeInUso>;
  }
  render(<QueryClientProvider client={client}><Prova /></QueryClientProvider>);
  return { scegli: (da: Date, a: Date) => act(() => periodo.scegliGiorni(da, a)) };
}
const letto = () => JSON.parse(screen.getByRole("status").textContent!) as Record<string, [string, number | null, number | null]>;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 23, 12)); m.chieste = []; m.negate = []; sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("metriche di una dashboard", () => {
  it("un numero segue il periodo scelto, con date sole, e si confronta con i giorni prima", async () => {
    const { scegli } = monta([numero("n", "orders_count", { compareTo: "prev_period" })]);
    scegli(new Date(2026, 11, 14), new Date(2026, 11, 20));
    await waitFor(() => expect(letto().n).toEqual(["ok", 10, 5]));
    const ultime = m.chieste.slice(-2).map((r) => r.filters);
    expect(ultime[0]).toMatchObject({ period: "custom", from: "2026-12-14", to: "2026-12-20" });
    expect(String(ultime[1]!.from).slice(0, 10)).toBe("2026-12-07");
    expect(String(ultime[1]!.to).slice(0, 10)).toBe("2026-12-13");
  });

  it("un andamento resta su dodici mesi qualunque sia il periodo", async () => {
    const { scegli } = monta([grafico("a", "contracts_value", "month"), grafico("f", "contracts_signed", "source")]);
    scegli(new Date(2026, 11, 14), new Date(2026, 11, 20));
    await waitFor(() => expect(letto()).toMatchObject({ a: ["ok", 10, null], f: ["ok", 10, null] }));
    const di = (id: string) => m.chieste.filter((r) => r.metricId === id).map((r) => r.filters!);
    expect(di("contracts_value").every((f) => f.from === "2026-01-01" && f.to === "2026-12-23")).toBe(true);
    expect(di("contracts_signed").at(-1)).toMatchObject({ from: "2026-12-14", to: "2026-12-20" });
  });

  it("chi non ha il permesso lo si vede dall'esito, le altre arrivano lo stesso", async () => {
    m.negate = ["cash_balance"];
    monta([numero("no", "cash_balance"), numero("si", "orders_open")]);
    await waitFor(() => { expect(letto().no[0]).toBe("error"); expect(letto().si[0]).toBe("ok"); });
  });

  it("le misure in prova nella finestra si leggono anche se non sono ancora nella dashboard", async () => {
    monta([], [w("prova", "kpi_card", { metric: "stock_low" })]);
    await waitFor(() => expect(letto().prova).toEqual(["ok", 10, null]));
  });

  it("senza metriche non parte nessuna lettura", async () => {
    monta([{ tipo: "titolo", id: "t", titolo: "Vendite" }]);
    await Promise.resolve();
    expect(m.chieste).toEqual([]);
    expect(letto()).toEqual({});
  });
});
