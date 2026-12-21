import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PrimaNotaMese } from "@/components/personale/PrimaNotaMese";
const chiamate: string[] = [];
let conBozza = false;
let solaLettura = true;
let gruppo = false;
const creaGruppo = vi.fn();
const creaConto = vi.fn();
const mastri = [
  {
    id: "c",
    codice: "30",
    descrizione: "Costi personale",
    sezione_cee: "CE",
    natura: "costo",
    attivo: true,
    movimentabile: false,
  },
  {
    id: "p",
    codice: "13",
    descrizione: "Debiti personale",
    natura: "passivo",
    attivo: true,
    movimentabile: false,
  },
];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: { p_azione: string }) => {
      chiamate.push(args.p_azione || nome);
      if (nome === "paghe_crea_conti_standard") {
        creaGruppo(args);
        return { data: { "30.14": "conto-edile" } };
      }
      if (nome === "contabilita_crea_conto") {
        creaConto(args);
        return { data: "conto-test" };
      }
      if (nome === "paghe_mese" && args.p_azione === "anteprima")
        return {
          data: {
            voci: [
              {
                key: gruppo ? "edile" : "salari",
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
            solaLettura,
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
        data:
          table === "contabilita_conti"
            ? mastri
            : ["employees", "hr_cedolini", "scadenze"].includes(table)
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
  gruppo = false;
  creaGruppo.mockClear();
  conBozza = false;
  solaLettura = true;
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
  expect(screen.queryByLabelText(/Crea conto per/)).toBeNull();
  expect(chiamate).toContain("anteprima");
  expect(chiamate).not.toContain("conferma");
});

it("consente di preparare i conti anche con fonte cedolini, senza registrare la bozza", async () => {
  conBozza = true;
  solaLettura = false;
  apri();
  fireEvent.click(
    await screen.findByLabelText("Crea conto per Salari e stipendi"),
  );
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(screen.getByText("Salari e stipendi · costo")).toBeTruthy();
  expect(chiamate).not.toContain("contabilita_crea_conto");
  const mastro = await screen.findByText(
    "Costi personale",
    {},
    { timeout: 10000 },
  );
  expect(screen.queryByText("Debiti personale")).toBeNull();
  fireEvent.click(mastro);
  const codice = screen.getByDisplayValue(/^30.+/);
  fireEvent.change(codice, { target: { value: "13" } });
  const crea = screen.getByText("Crea e usa");
  expect(crea.closest("button")?.disabled).toBe(true);
  fireEvent.change(codice, { target: { value: "30.13" } });
  fireEvent.click(crea);
  await vi.waitFor(() => expect(creaConto).toHaveBeenCalled());
  expect(creaConto).toHaveBeenCalledWith(
    expect.objectContaining({
      p_company: "azienda",
      p_codice: "30.13",
      p_natura: "costo",
      p_mastro: "c",
    }),
  );
  expect(chiamate).not.toContain("conferma");
});

it("il gruppo richiede conferma esplicita e non registra il mese", async () => {
  gruppo = true;
  conBozza = true;
  solaLettura = false;
  apri();
  fireEvent.click(await screen.findByText("Crea conti mancanti (1)"));
  const scelta = await screen.findByRole("checkbox", { name: /30.14/ });
  fireEvent.click(scelta);
  expect(
    screen.getByText("Crea e assegna (0)").closest("button")?.disabled,
  ).toBe(true);
  expect(creaGruppo).not.toHaveBeenCalled();
  fireEvent.click(scelta);
  fireEvent.click(screen.getByText("Crea e assegna (1)"));
  await vi.waitFor(() =>
    expect(creaGruppo).toHaveBeenCalledWith({
      p_company: "azienda",
      p_codici: ["30.14"],
    }),
  );
  expect(chiamate).not.toContain("conferma");
});
it("in assistenza si possono vedere le proposte ma non creare il gruppo", async () => {
  gruppo = true;
  conBozza = true;
  apri();
  fireEvent.click(await screen.findByText("Anteprima conti (1)"));
  expect(await screen.findByText(/Solo anteprima/)).toBeTruthy();
  expect(screen.queryByText(/Crea e assegna/)).toBeNull();
  expect(creaGruppo).not.toHaveBeenCalled();
});

it("simula il mastrino mancante e la variazione senza salvare né creare conti", async () => {
  gruppo = true;
  conBozza = true;
  apri();
  await screen.findByText("Anteprima conti (1)");
  fireEvent.change(screen.getByLabelText("Dettagli della verifica"), {
    target: { value: "Mastrini" },
  });
  const toggle = screen.getByLabelText(/Simula i conti mancanti/);
  fireEvent.click(toggle);
  expect(
    screen.getAllByText(/30.14 · Contributi Cassa Edile \(simulato\)/),
  ).toHaveLength(2);
  fireEvent.click(toggle);
  expect(screen.queryByText(/\(simulato\)/)).toBeNull();
  expect(creaGruppo).not.toHaveBeenCalled();
  expect(chiamate).not.toContain("conferma");
});
