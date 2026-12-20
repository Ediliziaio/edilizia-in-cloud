/**
 * «Vedi le righe» montato davvero: il pulsante compare solo dove la lettura è sicura,
 * le righe si leggono solo aprendo il pannello, e un totale diverso dal numero si dice.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";

const stato = vi.hoisted(() => ({
  /** Ogni richiesta arrivata al database finto: tabella, colonne, filtri, intervallo di righe. */
  richieste: [] as Array<{ tabella: string; colonne: string; filtri: string[]; da: number; a: number }>,
  righe: [] as Array<Record<string, unknown>>,
  errore: null as null | { message: string },
  scaricati: [] as Array<{ nome: string; contenuto: string }>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => ({
      select: (colonne: string) => {
        const filtri: string[] = [];
        const q: Record<string, unknown> = {};
        for (const nome of ["eq", "is", "or", "gte", "lte", "order"]) {
          q[nome] = (...args: unknown[]) => { if (nome !== "order") filtri.push(`${nome} ${args.join(" ")}`); return q; };
        }
        q.range = async (da: number, a: number) => {
          stato.richieste.push({ tabella, colonne, filtri, da, a });
          if (stato.errore) return { data: null as unknown, error: stato.errore };
          return { data: stato.righe.slice(da, a + 1), error: null };
        };
        return q;
      },
    }),
    rpc: vi.fn(),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az-1" } }) }));
vi.mock("@/lib/dashboardBuilder/dettaglioMetrica", async (vero) => ({
  ...(await vero<typeof import("@/lib/dashboardBuilder/dettaglioMetrica")>()),
  scaricaFileCsv: (nome: string, contenuto: string) => { stato.scaricati.push({ nome, contenuto }); },
}));

import { ComeSiCalcola } from "@/components/dashboardBuilder/widgets/SpiegazioneMetrica";
import { TableWidget } from "@/components/dashboardBuilder/widgets/TableWidget";

const META = { period_from: "2026-12-01T00:00:00+00:00", period_to: "2026-12-18T10:15:30.123456+00:00", generated_at: "2026-12-18T10:15:30Z" };
const scheda = (metric: string): DashboardWidget => ({ id: `w-${metric}`, type: "kpi_card", x: 0, y: 0, w: 3, h: 2, config: { metric } });
const risolto = (value: number, meta: Record<string, unknown> = META): ResolvedWidget => ({ status: "ok", value, breakdown: [], meta: meta as never });

function monta(nodo: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);
}

const costo = (i: number, amount: number) => ({ id: `c${String(i).padStart(5, "0")}`, paid_date: "2026-12-05", name: `Costo ${i}`, category: "materiali", payment_method: "bonifico", amount });

async function apriRighe() {
  fireEvent.click(screen.getByRole("button", { name: /Come viene calcolato/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Vedi le righe" }));
}

beforeEach(() => { stato.richieste = []; stato.righe = []; stato.errore = null; stato.scaricati = []; });
afterEach(cleanup);

it("costi pagati: nessuna lettura finché non si apre; poi righe, totale che coincide e CSV", async () => {
  stato.righe = [costo(1, 1000.5), costo(2, 2000), costo(3, -0.5)];
  monta(<ComeSiCalcola widget={scheda("payments_real")} resolved={risolto(3000)} />);
  expect(stato.richieste).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: /Come viene calcolato/i }));
  await screen.findByRole("button", { name: "Vedi le righe" });
  expect(stato.richieste).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Vedi le righe" }));
  await screen.findByText("Il totale delle righe coincide col numero della scheda.");

  // Una sola pagina, con le colonne esplicite e i filtri di get_metric.
  expect(stato.richieste).toHaveLength(1);
  const r = stato.richieste[0];
  expect(r.tabella).toBe("company_costs");
  expect(r.colonne).toBe("id, paid_date, name, category, payment_method, amount");
  expect(r.filtri).toEqual(["eq company_id az-1", "eq is_paid true", "gte paid_date 2026-12-01", "lte paid_date 2026-12-18"]);
  expect([r.da, r.a]).toEqual([0, 999]);

  expect(screen.getByText("Costo 2")).toBeInTheDocument();
  expect(document.body.textContent).toContain("Dal 01/12/2026 al 18/12/2026");

  fireEvent.click(screen.getByRole("button", { name: /Scarica CSV/ }));
  expect(stato.scaricati).toHaveLength(1);
  expect(stato.scaricati[0].nome).toBe("costi-pagati_2026-12-01_2026-12-18.csv");
  expect(stato.scaricati[0].contenuto.split("\r\n")).toEqual([
    "Pagato il;Descrizione;Categoria;Metodo di pagamento;Importo",
    "05/12/2026;Costo 1;materiali;bonifico;1000,50",
    "05/12/2026;Costo 2;materiali;bonifico;2000,00",
    "05/12/2026;Costo 3;materiali;bonifico;-0,50",
  ]);
});

it("se le righe non danno il numero della scheda lo dice, con la differenza", async () => {
  stato.righe = [costo(1, 1000), costo(2, 500)];
  monta(<ComeSiCalcola widget={scheda("payments_real")} resolved={risolto(4500)} />);
  await apriRighe();
  const avviso = await screen.findByRole("alert");
  expect(avviso.textContent).toContain("non coincide col numero della scheda");
  expect(avviso.textContent).toMatch(/−\s*3\.?000,00/);
  expect(avviso.textContent).toContain("righe che non hai il permesso di vedere");
  expect(screen.queryByText("Il totale delle righe coincide col numero della scheda.")).toBeNull();
});

it("oltre 5.000 righe: cinque pagine, avviso «mostrate le prime», nessun confronto", async () => {
  stato.righe = Array.from({ length: 5200 }, (_, i) => costo(i, 1));
  monta(<ComeSiCalcola widget={scheda("payments_real")} resolved={risolto(5200)} />);
  await apriRighe();
  await screen.findByText(/Mostrate le prime 5\.?000 righe/);
  // Cinque pagine da mille più una riga per sapere se ce ne sono altre.
  expect(stato.richieste.map((r) => [r.da, r.a])).toEqual([[0, 999], [1000, 1999], [2000, 2999], [3000, 3999], [4000, 4999], [5000, 5000]]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("Il totale delle righe coincide col numero della scheda.")).toBeNull();
  expect(document.body.textContent).toContain("A schermo le prime 300 righe");
});

it("un errore di lettura non diventa «nessuna riga»", async () => {
  stato.errore = { message: "permission denied" };
  monta(<ComeSiCalcola widget={scheda("bank_inflows")} resolved={risolto(100)} />);
  await apriRighe();
  await screen.findByText(/Non sono riuscito a leggere le righe/);
  expect(screen.queryByText("Nessuna riga nel periodo.")).toBeNull();
});

it("il pulsante non compare dove la lettura non è dimostrata, né senza periodo", async () => {
  for (const [metrica, meta] of [["revenue_total", META], ["orders_count", META], ["overdue_receivables", META], ["payments_real", {}]] as const) {
    const { unmount } = monta(<ComeSiCalcola widget={scheda(metrica)} resolved={risolto(10, meta)} />);
    fireEvent.click(screen.getByRole("button", { name: /Come viene calcolato/i }));
    await waitFor(() => expect(document.body.textContent).toContain("Formula"));
    expect(screen.queryByRole("button", { name: "Vedi le righe" }), metrica).toBeNull();
    unmount();
  }
  expect(stato.richieste).toHaveLength(0);
});

it("widget tabella: scarica le righe che mostra, col numero grezzo", () => {
  const widget: DashboardWidget = { id: "t", type: "table", x: 0, y: 0, w: 6, h: 4, config: { metric: "payments_real", breakdown: "category", title: "Costi per categoria", format: { currency: "EUR" } } };
  const resolved: ResolvedWidget = { status: "ok", value: null, breakdown: [{ key: "a", label: "Materiali; ferro", value: 1234.5 }, { key: "b", label: "Noli", value: 300 }] };
  monta(<TableWidget widget={widget} resolved={resolved} />);
  fireEvent.click(screen.getByRole("button", { name: "Scarica CSV" }));
  expect(stato.scaricati).toEqual([{ nome: "costi-per-categoria.csv", contenuto: 'Categoria;Valore\r\n"Materiali; ferro";1234,5\r\nNoli;300' }]);
});

it("widget tabella vuoto: niente pulsante", () => {
  const widget: DashboardWidget = { id: "t", type: "table", x: 0, y: 0, w: 6, h: 4, config: { metric: "payments_real", breakdown: "category" } };
  monta(<TableWidget widget={widget} resolved={{ status: "ok", value: null, breakdown: [] }} />);
  expect(screen.queryByRole("button", { name: "Scarica CSV" })).toBeNull();
});
