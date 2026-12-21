import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PrimaNotaMese } from "@/components/personale/PrimaNotaMese";
const chiamate: string[] = [];
let conBozza = false;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: { p_azione: string }) => {
      chiamate.push(args.p_azione || nome);
      if (nome === "paghe_mese" && args.p_azione === "anteprima")
        return {
          data: {
            voci: [
              {
                key: "salari",
                nome: "Salari e stipendi",
                cent: 6000000,
                natura: "costo",
              },
              {
                key: "debiti",
                nome: "Debiti verso dipendenti",
                cent: -6000000,
                natura: "passivo",
              },
            ],
            scarto: 0,
            blocchi: [] as string[],
            coerente: true,
          },
        };
      if (nome === "paghe_mese")
        return {
          data: {
            bozza: conBozza ? { hash: "abc", nota: { netto: 6000000 } } : null,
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
  conBozza = false;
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
async function apriFunzione(value: string) {
  fireEvent.change(await screen.findByLabelText("Altre funzioni"), {
    target: { value },
  });
}
it("dal PDF alle scadenze, senza leggere i cantieri", async () => {
  apri();
  await apriFunzione("Scadenze e banca");
  fireEvent.click(await screen.findByText(/Parziali · 1/));
  expect(screen.getByText("Persona Nome1")).toBeTruthy();
  expect(screen.queryByText("Persona Nome2")).toBeNull();
  fireEvent.click(screen.getByText(/Scadenza da verificare · 1/));
  expect(screen.getByText("Persona Nome0")).toBeTruthy();
  expect(chiamate).not.toContain("campo_rapportini");
  expect(chiamate).not.toContain("conferma");
});
it("dal PDF alle ore senza interrogare la banca", async () => {
  apri();
  await apriFunzione("Commesse");
  expect(await screen.findByText(/50 persone/)).toBeTruthy();
  expect(chiamate).not.toContain("bank_transactions");
  expect(chiamate).not.toContain("paghe_riscontri");
});
vi.mock("@/lib/paghe/apriDocumentoPaghe", () => ({
  apriDocumentoPaghe: vi.fn(),
}));

it("guida alle distinte e allo storico senza salvare in assistenza", async () => {
  apri();
  await apriFunzione("Riepilogo");
  fireEvent.click(
    await screen.findByText(/Verifica i pagamenti e le distinte/),
  );
  fireEvent.click(await screen.findByText("Verifica bonifico cumulativo"));
  expect(screen.getByText("Modello CSV di esempio")).toBeTruthy();
  await apriFunzione("Storico");
  expect(await screen.findByText("4/2026")).toBeTruthy();
  expect(chiamate).not.toContain("paghe_collega_distinta");
});

it("il PDF del consulente è raggiungibile senza applicare una fonte o registrare", async () => {
  apri();
  expect(await screen.findByText("Carica PDF del consulente")).toBeTruthy();
  expect(
    screen.queryByRole("navigation", { name: "Dettagli paghe" }),
  ).toBeNull();
  expect(screen.queryByLabelText("Versamento F24")).toBeNull();
  expect(chiamate).not.toContain("contabilita_conti");
  await apriFunzione("Scrittura");
  fireEvent.click(await screen.findByText("Torna al PDF"));
  expect(await screen.findByLabelText("Prima nota PDF (STPRIM)")).toBeTruthy();
  expect(screen.getByText(/Assistenza in sola lettura/)).toBeTruthy();
  expect(screen.queryByText("Salva bozza")).toBeNull();
  expect(chiamate).not.toContain("conferma");
  expect(chiamate).not.toContain("fonte");
});

it("apre una bozza direttamente sulle voci Dare e Avere, senza confermare", async () => {
  conBozza = true;
  apri();
  expect(await screen.findByText("Salari e stipendi")).toBeTruthy();
  expect(screen.getByText("Debiti verso dipendenti")).toBeTruthy();
  expect(screen.getByText("Dare")).toBeTruthy();
  expect(screen.getByText("Avere")).toBeTruthy();
  expect(screen.queryByText("Vai alla conferma")).toBeNull();
  expect(chiamate).toContain("anteprima");
  expect(chiamate).not.toContain("conferma");
});
