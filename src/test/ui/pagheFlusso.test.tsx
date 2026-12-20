import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PrimaNotaMese } from "@/components/personale/PrimaNotaMese";
const chiamate: string[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: { p_azione: string }) => {
      chiamate.push(args.p_azione || nome);
      if (nome === "paghe_mese")
        return {
          data: {
            fonte: "cedolini",
            solaLettura: true,
            versione: {},
            f24: [] as unknown[],
            storico: [] as unknown[],
            accessi: [] as unknown[],
            mappa: {},
            invertite: [] as unknown[],
            netti: 6000000,
            diagnosi: {
              totale: 50,
              aperte: 50,
              mancanti: 1,
              difformi: 1,
              pagato: 500,
            },
          },
        };
      return {
        abortSignal: () => ({
          data: { occupati: [] as string[], gestiti: [] as string[] },
        }),
      };
    },
    from: (table: string) => {
      chiamate.push(table);
      const data = Array.from({ length: 50 }, (_, i) => ({
        id: String(i),
        employee_id: String(i),
        first_name: "Persona",
        last_name: "Nome" + i,
        netto: 1200,
        ore_lavorate: 160,
        scadenza_id: i ? String(i) : null,
        amount: 1200,
        paid_amount: i === 1 ? 500 : 0,
        due_date: "2026-10-12",
        status: "aperta",
        stato: "emesso",
      }));
      const result = {
        data: ["employees", "hr_cedolini", "scadenze"].includes(table)
          ? data
          : [],
        error: null as Error | null,
      };
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        order: () => q,
        or: () => q,
        is: () => q,
        lt: () => q,
        gte: () => q,
        lte: () => q,
        limit: () => q,
        range: () => q,
        in: () => q,
        abortSignal: () => q,
        overrideTypes: () => result,
        then: (resolve: (r: typeof result) => void) => resolve(result),
      };
      return q;
    },
  },
}));
vi.mock("@/lib/campo/colonneRapportino", () => ({
  leggiCostiRapportini: async () => [] as unknown[],
}));
afterEach(() => {
  cleanup();
  chiamate.length = 0;
});
function apri() {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PrimaNotaMese company="azienda" anno={2026} mese={9} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
it("dal riepilogo alle scadenze, senza leggere i cantieri", async () => {
  apri();
  fireEvent.click(await screen.findByText("Controlla stipendi"));
  fireEvent.click(await screen.findByText(/Parziali · 1/));
  expect(screen.getByText("Persona Nome1")).toBeTruthy();
  expect(screen.queryByText("Persona Nome2")).toBeNull();
  fireEvent.click(screen.getByText(/Scadenza da verificare · 1/));
  expect(screen.getByText("Persona Nome0")).toBeTruthy();
  expect(chiamate).not.toContain("campo_rapportini");
  expect(chiamate).not.toContain("conferma");
});
it("dal riepilogo alle ore senza interrogare la banca", async () => {
  apri();
  fireEvent.click(await screen.findByText("Verifica ore e costi"));
  expect(await screen.findByText(/50 persone/)).toBeTruthy();
  expect(chiamate).not.toContain("bank_transactions");
  expect(chiamate).not.toContain("paghe_riscontri");
});
vi.mock("@/lib/paghe/apriDocumentoPaghe", () => ({
  apriDocumentoPaghe: vi.fn(),
}));

it("guida alle distinte e allo storico senza salvare in assistenza", async () => {
  apri();
  fireEvent.click(
    await screen.findByText(/Verifica i pagamenti e le distinte/),
  );
  fireEvent.click(await screen.findByText("Verifica bonifico cumulativo"));
  expect(screen.getByText("Modello CSV di esempio")).toBeTruthy();
  fireEvent.click(screen.getByText("Storico"));
  expect(await screen.findByText("4/2026")).toBeTruthy();
  expect(chiamate).not.toContain("paghe_collega_distinta");
});
