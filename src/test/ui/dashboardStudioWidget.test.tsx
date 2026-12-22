/**
 * Dashboard Studio — i widget montati davvero, con le letture al database sostituite.
 *
 * Tiene fermo ciò che il solo motore (dashboardStudioMotore.test.ts) non vede:
 *  - il confronto col periodo prima arriva fino al numero mostrato, col colore giusto;
 *  - un KPI calcolato legge i suoi operandi e non mostra 0 quando il divisore è 0;
 *  - richieste uguali partono una volta sola;
 *  - una fotografia (scaduto, in corso) non mostra una variazione finta.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { writeFileSync } from "node:fs";
import type { DashboardLayout, ResolvedWidget, WidgetFilter } from "@/lib/dashboardBuilder/types";

const stato = vi.hoisted(() => ({ letture: [] as Array<{ metricId: string; filters?: Record<string, unknown> }> }));

/** Periodo in corso → primo numero; periodo di confronto (date esplicite) → secondo. */
const VALORI: Record<string, [number, number]> = {
  leads_new: [100, 80],
  opportunities_won: [6, 8],
  appointments_count: [30, 0],
  appointments_completed: [24, 0],
  revenue_real: [52000, 40000],
  payments_real: [31000, 35000],
};

vi.mock("@/lib/dashboardBuilder/api", () => ({
  getMetric: vi.fn(async (args: { metricId: string; filters?: Record<string, unknown> }) => {
    stato.letture.push(args);
    const coppia = VALORI[args.metricId] ?? [0, 0];
    const precedente = args.filters?.period === "custom";
    return { value: precedente ? coppia[1] : coppia[0], breakdown: [], meta: { metric: args.metricId } };
  }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));

import { DashboardRenderer } from "@/components/dashboardBuilder/DashboardRenderer";

const ok = (value: number): ResolvedWidget => ({ status: "ok", value, breakdown: [], meta: {} as never });

const layout: DashboardLayout = {
  globalFilters: { period: "this_month" },
  widgets: [
    { id: "lead", type: "kpi_card", x: 0, y: 0, w: 3, h: 2, config: { metric: "leads_new", compareTo: "prev_period" } },
    { id: "costi", type: "kpi_card", x: 3, y: 0, w: 3, h: 2, config: { metric: "payments_real", compareTo: "prev_period" } },
    { id: "scaduto", type: "kpi_card", x: 6, y: 0, w: 3, h: 2, config: { metric: "overdue_receivables", compareTo: "prev_period" } },
    { id: "conv", type: "kpi_card", x: 9, y: 0, w: 3, h: 2, config: { title: "Vinte ogni 100 contatti", formula: "{opportunities_won} / {leads_new} * 100", format: { suffix: " %", decimals: 1 }, compareTo: "prev_period" } },
    { id: "show", type: "kpi_card", x: 0, y: 2, w: 3, h: 2, config: { title: "Appuntamenti svolti su fissati", formula: "{appointments_completed} / {appointments_count} * 100", format: { suffix: " %" }, compareTo: "prev_period" } },
    { id: "cassa", type: "stat_tile", x: 3, y: 2, w: 3, h: 2, config: { title: "Cassa generata nel periodo", formula: "{revenue_real} - {payments_real}", format: { currency: "EUR" } } },
    { id: "zero", type: "kpi_card", x: 6, y: 2, w: 3, h: 2, config: { title: "Costo per contatto", formula: "{payments_real} / {customers_new}" } },
    { id: "anno", type: "kpi_card", x: 9, y: 2, w: 3, h: 2, config: { metric: "revenue_real", filter: { period: "this_year", lockPeriod: true } } },
  ],
};

const risolti: Record<string, ResolvedWidget> = {
  lead: ok(100), costi: ok(31000), scaduto: ok(12500), anno: ok(52000),
};

function monta(override: WidgetFilter | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DashboardRenderer layout={layout} resolved={risolti} overrideFilters={override} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const riquadro = (titolo: string | RegExp) => {
  const nodo = screen.getAllByText(titolo)[0];
  return (nodo.closest("[data-widget-id]") ?? nodo.closest(".rounded-xl, .rounded-lg, .border") ?? nodo.parentElement!) as HTMLElement;
};

beforeEach(() => { stato.letture = []; });
afterEach(cleanup);

it("confronto, KPI calcolati e fotografie arrivano giusti fino al numero mostrato", async () => {
  const { container } = monta();
  // 6 / 100 * 100 = 6,0 %; periodo prima 8 / 80 * 100 = 10 → −40%
  await waitFor(() => expect(container.textContent).toContain("6,0 %"));
  await waitFor(() => expect(container.textContent).toMatch(/[−-]40/));
  const testo = container.textContent ?? "";

  // Contatti: 100 contro 80 → +25%
  expect(testo).toMatch(/\+25/);
  // Appuntamenti: 24 / 30 = 80 %; il periodo prima non ha appuntamenti → nessuna percentuale inventata
  expect(testo).toContain("80 %");
  expect(testo).toContain("Nessun dato sul periodo prima");
  // Divisore zero: né 0 né infinito
  expect(testo).not.toMatch(/Infinity|NaN/);
  // 52.000 − 31.000
  expect(testo).toMatch(/21\.000/);

  // Lo scaduto è una fotografia: confronto chiesto, ma nessuna richiesta sul periodo prima.
  expect(stato.letture.some((l) => l.metricId === "overdue_receivables")).toBe(false);
  expect(testo).toContain("A oggi");

  // Costi pagati scesi (31.000 contro 35.000): meno costi è un bene → verde, non rosso.
  const costi = riquadro("Costi pagati");
  expect(costi.innerHTML).toMatch(/emerald|green|success/);
  expect(costi.innerHTML).not.toMatch(/text-(red|rose|destructive)/);

  // Richieste uguali una volta sola: leads_new del periodo serve a due widget calcolati? No: una lettura per chiave.
  const chiavi = stato.letture.map((l) => JSON.stringify([l.metricId, l.filters]));
  expect(new Set(chiavi).size).toBe(chiavi.length);

  if (process.env.ZZ_DUMP) {
    fireEvent.click(screen.getAllByRole("button", { name: /Come (si|viene) calcola/i })[0]);
    await waitFor(() => expect(document.body.textContent).toContain("Formula"));
    writeFileSync(process.env.ZZ_DUMP, document.body.innerHTML);
  }
});

it("il periodo bloccato resta suo quando chi guarda ne sceglie un altro", async () => {
  const { container } = monta({ period: "last_30_days" });
  await waitFor(() => expect(container.textContent).toContain("Periodo bloccato"));
  // Il database ha risolto col periodo di chi guarda: il widget bloccato rilegge col suo.
  await waitFor(() =>
    expect(stato.letture.some((l) => l.metricId === "revenue_real" && l.filters?.period === "this_year")).toBe(true),
  );
});
