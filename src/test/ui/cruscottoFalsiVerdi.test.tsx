/**
 * Cruscotto economico: niente verdi finti e niente elenchi tagliati in silenzio
 * (18/12/2026, audit `docs/dashboard-builder/03-audit-2026-12.md` §4).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const stato = vi.hoisted(() => ({
  margine: {} as Record<string, unknown>,
  dettaglio: { righe: [] as unknown[], totale: null as number | null },
}));

vi.mock("recharts", () => {
  const Vuoto = (): null => null;
  return {
    ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    BarChart: Vuoto, Bar: Vuoto, XAxis: Vuoto, YAxis: Vuoto, CartesianGrid: Vuoto, Tooltip: Vuoto,
    ReferenceLine: Vuoto, Cell: Vuoto, LabelList: Vuoto, PieChart: Vuoto, Pie: Vuoto,
  };
});
vi.mock("@/hooks/useMarginData", () => ({ useMarginData: () => stato.margine }));
vi.mock("@/hooks/useBreakEvenHistorical", () => ({ useBreakEvenHistorical: () => ({ historicalData: [] as unknown[], isLoading: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: stato.dettaglio, isLoading: false, isError: false, refetch: vi.fn() }) }));

import { PuntoDiPareggio } from "@/components/cruscotto/PuntoDiPareggio";
import { ScadutoPerEtaWidget } from "@/components/cruscotto/ScadutoPerEtaWidget";
import { DrilldownDrawer } from "@/components/cruscotto/DrilldownDrawer";

afterEach(cleanup);

const base = {
  isLoading: false, isError: false, orders: [] as unknown[], avgMarginEur: 0, minMarginOrder: null as unknown, maxMarginOrder: null as unknown,
  stdDeviation: 0, fixedCosts: [{ category: "Affitto", amount: 20_000 }], totalFixedCostsMonthly: 20_000,
  salariesMonthly: 0, companyId: "az1",
  personale: { daAnagrafica: false, lordo: 0, vociEscluse: 0, quotaNelleCommesse: 0, residuo: 0 },
};

describe("Punto di pareggio", () => {
  it("con margine negativo non è verde e non dice «sopra il pareggio»", () => {
    // Come usciva prima: pareggio 0 €, venduto 50.000 € «sopra», riquadro verde.
    stato.margine = {
      ...base, avgMarginPercent: -8, marginePercentuale: -8, statoPareggio: "margine_non_positivo",
      breakEvenRevenue: 0, breakEvenAnnual: 0, breakEvenMonthOfYear: 13, currentMonthlyRevenue: 50_000, breakEvenDelta: 0,
    };
    const { container } = render(<MemoryRouter><PuntoDiPareggio /></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("Il margine delle commesse non è positivo (-8.0%)");
    expect(screen.queryByText(/sopra il punto di pareggio/)).not.toBeInTheDocument();
    expect(container.querySelector('[data-stato-pareggio="margine_non_positivo"]')).not.toBeNull();
    expect(container.innerHTML).not.toMatch(/emerald/);
  });

  it("con margine positivo e venduto sopra il pareggio resta verde", () => {
    stato.margine = {
      ...base, avgMarginPercent: 40, marginePercentuale: 40, statoPareggio: "calcolabile",
      breakEvenRevenue: 50_000, breakEvenAnnual: 600_000, breakEvenMonthOfYear: 9, currentMonthlyRevenue: 70_000, breakEvenDelta: 20_000,
    };
    const { container } = render(<MemoryRouter><PuntoDiPareggio /></MemoryRouter>);
    expect(screen.getByText(/sopra il punto di pareggio/)).toBeInTheDocument();
    expect(container.innerHTML).toMatch(/emerald/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("senza dati lo dice, senza colori", () => {
    stato.margine = {
      ...base, avgMarginPercent: 0, marginePercentuale: null, statoPareggio: "dati_mancanti",
      breakEvenRevenue: 0, breakEvenAnnual: 0, breakEvenMonthOfYear: 13, currentMonthlyRevenue: 0, breakEvenDelta: 0,
    };
    const { container } = render(<MemoryRouter><PuntoDiPareggio /></MemoryRouter>);
    expect(screen.getByText("Dati insufficienti.")).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/emerald|border-red/);
  });
});

describe("Scaduto per età", () => {
  const vuoto = { fasce: [] as Array<{ etichetta: string; importo: number; rate: number }>, totale: 0, rate: 0, ritardoMedio: null as number | null };

  it("se la lettura fallisce dice «dato non disponibile» e fa riprovare, invece di sparire", () => {
    const riprova = vi.fn();
    render(<MemoryRouter><ScadutoPerEtaWidget scaduto={vuoto} isLoading={false} nonDisponibile onRiprova={riprova} /></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("dato non disponibile");
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(riprova).toHaveBeenCalledOnce();
  });

  it("senza scaduto e senza errori non mostra niente", () => {
    const { container } = render(<MemoryRouter><ScadutoPerEtaWidget scaduto={vuoto} isLoading={false} /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Dettaglio dell'acquisito", () => {
  // Gli importi sono quelli del numero in cima (IVA inclusa): il dettaglio legge solo i nomi.
  const acquisito = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, creataIl: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T09:00:00Z`, lordo: 1220 + i }));
  const nome = (i: number) => ({ id: `o${i}`, order_code: `C-${i}`, description: null as string | null, customer: null as null });
  const apri = (n: number) => render(
    <MemoryRouter><DrilldownDrawer type="revenue" onClose={vi.fn()} dateFrom={new Date("2026-01-01")} dateTo={new Date("2026-12-31")} acquisito={acquisito(n)} /></MemoryRouter>,
  );

  it("se l'elenco è tagliato dice quante righe mostra e quante sono", () => {
    stato.dettaglio = { righe: Array.from({ length: 137 }, (_, i) => nome(i)), totale: null };
    apri(137);
    expect(screen.getAllByRole("link")).toHaveLength(50);
    expect(screen.getByRole("status")).toHaveTextContent("Elenco parziale: 50 righe su 137");
  });

  it("se l'elenco è intero non dice niente, e ogni riga apre la sua commessa con lo stesso importo", () => {
    stato.dettaglio = { righe: [nome(0), nome(1)], totale: null };
    apri(2);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const riga = screen.getByRole("link", { name: /C-1/ });
    expect(riga).toHaveAttribute("href", "/azienda/ordini/o1");
    expect(riga).toHaveTextContent("1.221");
  });
});
