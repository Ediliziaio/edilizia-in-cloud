import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OdaAccountingCard } from "@/components/orders/OdaAccountingCard";

// Un ODA da 10.000 € con la sola fattura d'acconto (3.000 €) e due rate aperte.
let DATI: Record<string, unknown[]> = {
  company_costs: [{ id: "c1", amount: 2459.02, is_paid: false, due_date: "2026-11-15", paid_date: null }],
  fatture_ricevute: [{ id: "f1", numero_fattura: "A-12", data_fattura: "2026-10-20", totale_documento: 3000, stato: "contabilizzata", tipo_documento: "TD02" }],
  rate_fornitori: [
    { numero: 1, scadenza: "2026-11-15", importo: 1500, metodo: "riba", stato: "da_pagare" },
    { numero: 2, scadenza: "2026-12-15", importo: 1500, metodo: "riba", stato: "da_pagare" },
  ],
};
let RICEZIONI: unknown[] = [];
let INDIRETTE: unknown[] = [];
afterEach(() => { RICEZIONI = []; INDIRETTE = []; });
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: RICEZIONI, error: null as null }),
    from: (tabella: string) => {
      let elencoPerId = false;
      const q = { select: () => q, eq: () => q, is: () => q, in: () => { elencoPerId = true; return q; }, then: (resolve: (v: unknown) => void) => Promise.resolve({ data: tabella === "fatture_ricevute" && elencoPerId ? INDIRETTE : DATI[tabella] ?? [], error: null }).then(resolve) };
      return q;
    },
  },
}));
vi.mock("@/components/orders/ExpensePaymentDialog", () => ({ ExpensePaymentDialog: (): null => null }));

describe("Scheda Contabilità dell'ODA", () => {
  it("un acconto non fa scattare l'avviso: dice quanto resta da fatturare e la prossima RiBa", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <OdaAccountingCard odaId="oda1" totaleOrdine={10000} stato="confermato" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Restano da fatturare/)).toBeTruthy();
    expect(screen.queryByText(/Verifica prima di pagare/)).toBeNull();
    expect(screen.getByText("Prossima uscita")).toBeTruthy();
    expect(screen.getByText(/il 15\/11\/2026 · RiBa · 2 rate da pagare/)).toBeTruthy();
  });

  it("una fattura divisa tra più ordini conta solo la quota di questo, IVA compresa", async () => {
    DATI = {
      company_costs: [],
      fatture_ricevute: [],
      rate_fornitori: [],
      fattura_ricevuta_ordini: [{
        importo: 1000,
        fattura: { id: "fc", numero_fattura: "C-9", data_fattura: "2026-10-31", totale_documento: 3660, imponibile_totale: 3000, stato: "contabilizzata", tipo_documento: "TD01" },
      }],
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <OdaAccountingCard odaId="oda2" totaleOrdine={1220} stato="ricevuto" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Fatture e ordine combaciano")).toBeTruthy();
    expect(screen.getByText(/n\. C-9 del 31\/10\/2026/)).toBeTruthy();
  });

  it("se una fattura compare sia in testata sia fra le quote prevale la quota dell'ordine", async () => {
    const fattura = { id: "fc", numero_fattura: "C-9", data_fattura: "2026-10-31", totale_documento: 3660, imponibile_totale: 3000, stato: "contabilizzata", tipo_documento: "TD01" };
    DATI = { company_costs: [], fatture_ricevute: [fattura], rate_fornitori: [], fattura_ricevuta_ordini: [{ importo: 1000, fattura }] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda3" totaleOrdine={1220} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText("Fatture e ordine combaciano")).toBeTruthy();
  });

  it("mostra che il ricevuto è da valorizzare quando le righe non hanno prezzo", async () => {
    DATI = { company_costs: [], fatture_ricevute: [], rate_fornitori: [], fattura_ricevuta_ordini: [] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda4" totaleOrdine={1000} stato="ricevuto" righe={[{ quantity: 10, quantity_received: 10, price_pending: true }]} /></QueryClientProvider>);
    expect(await screen.findByText("Da valorizzare")).toBeTruthy();
    expect(screen.getByText(/1 righe senza prezzo/)).toBeTruthy();
    expect(screen.queryByText(/Finché non arrivano merce e fattura/)).toBeNull();
  });

  it("conta soltanto la quota delle fatture collegate alle ricezioni", async () => {
    DATI = { company_costs: [], fatture_ricevute: [], fattura_ricevuta_ordini: [], rate_fornitori: [] };
    RICEZIONI = [{ fattura_id: "fr", imponibile: 100, da_verificare: false }];
    INDIRETTE = [{ id: "fr", numero_fattura: "FR-1", data_fattura: "2026-10-31", totale_documento: 244, imponibile_totale: 200, righe: [{ aliquota_iva: "22" }], stato: "contabilizzata", tipo_documento: "TD01" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda5" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText("Fatture e ordine combaciano")).toBeTruthy();
    expect(screen.getByText(/n\. FR-1/)).toBeTruthy();
  });

  it("non somma la stessa fattura collegata sia all'ordine sia a una ricezione", async () => {
    const fattura = { id: "fr", numero_fattura: "FR-1", data_fattura: "2026-10-31", totale_documento: 122, imponibile_totale: 100, stato: "contabilizzata", tipo_documento: "TD01" };
    DATI = { company_costs: [], fatture_ricevute: [fattura], fattura_ricevuta_ordini: [], rate_fornitori: [] };
    RICEZIONI = [{ fattura_id: "fr", imponibile: 100, da_verificare: false }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda7" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText("Fatture e ordine combaciano")).toBeTruthy();
    expect(screen.queryByText(/in più dell'ordine/)).toBeNull();
  });

  it("non presenta come certo un totale con IVA mista sulla quota indiretta", async () => {
    DATI = { company_costs: [], fatture_ricevute: [], fattura_ricevuta_ordini: [], rate_fornitori: [] };
    RICEZIONI = [{ fattura_id: "fr", imponibile: 100, da_verificare: false }];
    INDIRETTE = [{ id: "fr", numero_fattura: "FR-2", imponibile_totale: 200, totale_documento: 232, righe: [{ aliquota_iva: "22" }, { aliquota_iva: "10" }] }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda6" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect((await screen.findAllByText("Da verificare")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Fatture e ordine combaciano")).toBeNull();
    expect(screen.queryByText("Non ancora arrivata")).toBeNull();
  });
});
