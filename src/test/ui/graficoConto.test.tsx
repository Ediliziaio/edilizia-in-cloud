import { afterEach, expect, it, vi } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GraficoConto } from "@/components/orders/GraficoConto";
import { progressiviGrafico, composizioneCosti, scenarioGrafico, serieGrafico } from "@/lib/orders/graficoConto";
import { previsioneAFinire } from "@/lib/orders/previsioneAFinire";

const rpc = vi.hoisted(() =>
  vi.fn(() => ({
    setHeader: () => ({ abortSignal: async () => ({ data: [] as unknown[], error: null as Error | null }) }),
  })),
);
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const ore = vi.hoisted(() =>
  vi.fn(async () => [{ data_lavoro: "2026-03-12", order_id: "a", stato: "approvato", costo_manodopera: 120 }]),
);
vi.mock("@/lib/campo/colonneRapportino", () => ({ leggiCostiRapportini: ore }));
const p = previsioneAFinire({
  ricavi: { budget: 6200, finali: 6200, maturati: null },
  struttura: { budget: null, maturata: 5968.89, futura: null },
  voci: [
    { key: "materiali", label: "Materiali", budget: null, maturato: 0, coperto: 5872, libero: null },
    { key: "manodopera", label: "Manodopera", budget: null, maturato: 448, coperto: 0, libero: null },
    { key: "provvigioni", label: "Provvigioni", budget: null, maturato: 310, coperto: 0, libero: 0 },
  ],
});
const apri = vi.fn();
function monta(personale = false) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GraficoConto
        p={p}
        finale
        apri={apri}
        fonti={{ azienda: "demo", ordine: "a", ambito: "demo-a", personale, sal: [] }}
      />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("separa costi registrati, impegni e stime senza duplicare gli ordini", () => {
  expect(composizioneCosti(p, false).totale).toBe(758);
  expect(composizioneCosti(p, true)).toMatchObject({ totale: 6630, parziale: true, torta: true });
  expect(scenarioGrafico(p, 500.01)).toMatchObject({ costo: 7130.01, diretto: -930.01, dopo: null });
  expect(p.costiFinaliNoti).toBe(6630);
});
it("non disegna uno storno come spesa positiva", () => {
  const storno = { ...p, voci: [{ ...p.voci[0], consuntivo: -10 }, p.voci[1]] };
  expect(composizioneCosti(storno, false)).toMatchObject({ totale: 438, torta: false });
});
it("porta al dettaglio e simula senza scrivere né leggere lo storico", () => {
  monta();
  fireEvent.click(screen.getByRole("button", { name: /Materiali/ }));
  expect(apri).toHaveBeenCalledWith("materiali");
  fireEvent.click(screen.getByRole("button", { name: "Margine" }));
  expect(screen.getByText(/≤ -430,00/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Simulazione" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "500,01" } });
  expect(screen.getByText(/≤ -930,01/)).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "-1" } });
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByText("Azzera"));
  expect(screen.getByText(/≤ -430,00/)).toBeTruthy();
  expect(rpc).not.toHaveBeenCalled();
});
it("senza permesso personale non richiede rapportini", async () => {
  monta();
  fireEvent.click(screen.getByText("Andamento"));
  await screen.findByText("Nessun dato");
  expect(ore).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledWith("commessa_margini_settimanali", { p_company: "demo", p_order: "a" });
});
it("usa solo il periodo documentato e consente di cambiare frequenza", async () => {
  monta(true);
  fireEvent.click(screen.getByText("Andamento"));
  await waitFor(() => expect(screen.getByText(/120,00/, {selector:"dd"})).toBeTruthy());
  fireEvent.click(screen.getByText("Settimana"));
  expect(screen.getByText(/120,00/, {selector:"dd"})).toBeTruthy();
});
it("non interpola date mancanti e non somma due SAL progressivi", () => {
  const dati = [
    { giorno: "2026-01-03", valore: 120 },
    { giorno: "2026-01-16", valore: 250 },
    { giorno: "2026-03-01", valore: 500 },
  ];
  expect([...serieGrafico(dati, true).values()].map((r) => r.valore)).toEqual([250, 500]);
  expect([...serieGrafico(dati, true, true).values()].map((r) => r.valore)).toEqual([370, 870]);
  expect(serieGrafico(dati, false).size).toBe(3);
  expect(
    serieGrafico([{ giorno: "2025-03-01", valore: null }, ...dati], true, true).get("2026-03")?.valore,
  ).toBeNull();
});
it("mantiene gli ordini cumulati anche nei mesi con sola manodopera", () => {
  const ordini = serieGrafico([{ giorno: "2026-03-16", valore: 5872 }], true, true);
  const progressivi = progressiviGrafico(ordini, ["2026-02", "2026-03", "2026-04"]);
  expect(progressivi.has("2026-02")).toBe(false);
  expect(progressivi.get("2026-04")?.valore).toBe(5872);
  expect(ordini.size).toBe(1);
});
