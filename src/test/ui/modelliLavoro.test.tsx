import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Modelli from "@/components/quotes/ModelliLavoroDialog";
const risultati = vi.hoisted(() => vi.fn(() => [] as unknown[]));
const filtri = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() {
        return this;
      },
      eq(k: string, v: string) {
        filtri(k, v);
        return this;
      },
      in() {
        return this;
      },
      limit() {
        return this;
      },
      async abortSignal() {
        return { data: risultati(), error: null as null };
      },
    }),
    rpc: () => ({
      async abortSignal() {
        return { data: [] as unknown[], error: null as null };
      },
    }),
  },
}));
it("ricalcola, isola la ricerca e richiede una nuova conferma dopo la modifica", async () => {
  const aggiungi = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Modelli
        company="azienda-A"
        items={[]}
        iva={22}
        politica={{
          minimo: 10,
          obiettivo: 25,
          riserva: 0,
          struttura: 0,
          sconto: 0,
        }}
        chiudi={() => {}}
        aggiungi={aggiungi}
      />
    </QueryClientProvider>,
  );
  const ok = screen.getByLabelText(/Ho verificato/),
    salva = screen.getByText("Aggiungi al preventivo");
  fireEvent.click(ok);
  fireEvent.change(screen.getByLabelText("Lunghezza m"), {
    target: { value: "5" },
  });
  expect(salva.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getAllByText("Misure e costi")[0]);
  await screen.findByText(/Nessuna corrispondenza esatta/);
  expect(filtri).toHaveBeenCalledWith("company_id", "azienda-A");
  fireEvent.click(ok);
  fireEvent.click(salva);
  expect(aggiungi).toHaveBeenCalledTimes(1);
  expect(aggiungi.mock.calls[0][0]).toContainEqual(
    expect.objectContaining({ quantity: 10, unit_of_measure: "mq" }),
  );
});

it("propone solo il prezzo univoco della propria azienda, previa scelta esplicita", async () => {
  const v = {
    company_id: "azienda-A",
    descrizione: "Rimozione sanitari, rivestimenti e pavimento esistenti",
    unita_misura: "corpo",
    id: "a",
    prezzo_unitario: 600,
    costo_materiali: 10,
    costo_manodopera: 200,
  };
  risultati.mockReturnValueOnce([
    v,
    { ...v, company_id: "azienda-B", prezzo_unitario: 900 },
    { ...v, unita_misura: "mq", prezzo_unitario: 900 },
  ]);
  const aggiungi = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Modelli
        company="azienda-A"
        items={[]}
        iva={22}
        politica={{
          minimo: 10,
          obiettivo: 25,
          riserva: 0,
          struttura: 0,
          sconto: 0,
        }}
        chiudi={() => {}}
        aggiungi={aggiungi}
      />
    </QueryClientProvider>,
  );
  const usa = await screen.findByText("Usa prezzi aziendali nell’anteprima");
  expect(aggiungi).not.toHaveBeenCalled();
  fireEvent.click(usa);
  fireEvent.click(screen.getByLabelText(/Ho verificato/));
  fireEvent.click(screen.getByText("Aggiungi al preventivo"));
  expect(aggiungi.mock.calls[0][0][0]).toMatchObject({
    prezzo_acquisto: 210,
    unit_price: 600,
    provenienza_prezzo: { origin: "company", manualOverride: false },
  });
});

it("confronta il tempo con la struttura senza sommare due volte le spese", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Modelli
        company="azienda-A"
        items={[]}
        iva={22}
        politica={{
          minimo: 18,
          obiettivo: 30,
          riserva: 0,
          struttura: 8,
          sconto: 0,
        }}
        struttura={{
          fixedCostsMonthly: 1000,
          officeSalariesMonthly: 2000,
          monthlyStructure: 3000,
          directLaborSalariesMonthly: 4000,
          activeOrders: 2,
          monthlyPerActiveOrder: 1500,
          daAttribuire: { righe: 0, totale: 0 },
          giaContati: { righe: 0, totale: 0 },
          fuoriRiparto: { righe: 0, totale: 0 },
          storni: { righe: 0, totale: 0 },
        }}
        chiudi={() => {}}
        aggiungi={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const prima = screen.getByText(/Margine diretto/).textContent;
  expect(screen.getByText(/Quota per durata/).textContent).toMatch(
    /1\.?500,00/,
  );
  fireEvent.change(screen.getByLabelText("Durata prevista in mesi"), {
    target: { value: "2" },
  });
  expect(screen.getByText(/Quota per durata/).textContent).toMatch(
    /3\.?000,00/,
  );
  expect(screen.getByText(/Margine diretto/).textContent).toBe(prima);
});
