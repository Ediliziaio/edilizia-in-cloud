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
        fattura: { id: "fc", numero_fattura: "C-9", data_fattura: "2026-10-31", totale_documento: 3660, imponibile_totale: 3000, righe: [{ aliquota_iva: "22" }], stato: "contabilizzata", tipo_documento: "TD01" },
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
    const fattura = { id: "fc", numero_fattura: "C-9", data_fattura: "2026-10-31", totale_documento: 3660, imponibile_totale: 3000, righe: [{ aliquota_iva: "22" }], stato: "contabilizzata", tipo_documento: "TD01" };
    DATI = { company_costs: [], fatture_ricevute: [fattura], rate_fornitori: [], fattura_ricevuta_ordini: [{ importo: 1000, fattura }] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda3" totaleOrdine={1220} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText("Fatture e ordine combaciano")).toBeTruthy();
  });

  it("ripartisce anche costo e scadenza quando il costo è già collegato all'ordine", async () => {
    const fattura = { id: "omogenea", numero_fattura: "O-1", imponibile_totale: 200, totale_documento: 244, righe: [{ aliquota_iva: "22" }], stato: "contabilizzata", tipo_documento: "TD01", company_cost_id: "co" };
    DATI = { company_costs: [{ id: "co", amount: 200, is_paid: false }], fatture_ricevute: [fattura], fattura_ricevuta_ordini: [{ importo: 100, fattura }], rate_fornitori: [{ company_cost_id: "co", numero: 1, scadenza: "2026-12-15", importo: 244, stato: "da_pagare" }] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda-omogenea" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText("Fatture e ordine combaciano")).toBeTruthy();
    expect(screen.getByRole("button", { name: /100,00/ })).toBeTruthy();
    expect(screen.getAllByText(/122,00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/244,00/)).toBeNull();
  });

  it("sottrae la quota di una nota di credito con importi negativi", async () => {
    const fattura = { id: "nc", numero_fattura: "NC-1", imponibile_totale: -200, totale_documento: -244, righe: [{ aliquota_iva: "22" }], stato: "contabilizzata", tipo_documento: "TD04" };
    DATI = { company_costs: [], fatture_ricevute: [], fattura_ricevuta_ordini: [{ importo: 100, fattura }], rate_fornitori: [] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda-nota" totaleOrdine={0} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText(/Restano da fatturare/)).toBeTruthy();
    expect(screen.queryByText("Da verificare")).toBeNull();
    expect(screen.getAllByText(/122,00/).length).toBeGreaterThan(0);
  });

  it("non attribuisce IVA media né scadenze a una quota esplicita con aliquote diverse", async () => {
    const fattura = { id: "mista", numero_fattura: "M-1", data_fattura: "2026-10-31", totale_documento: 232, imponibile_totale: 200, righe: [{ aliquota_iva: "22" }, { aliquota_iva: "10" }], stato: "contabilizzata", tipo_documento: "TD01", company_cost_id: "cm" };
    DATI = { company_costs: [{ id: "cm", amount: 200, is_paid: false }], fatture_ricevute: [fattura], fattura_ricevuta_ordini: [{ importo: 100, fattura }], rate_fornitori: [{ company_cost_id: "cm", numero: 1, scadenza: "2026-12-15", importo: 232, stato: "da_pagare" }] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda-mista" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect((await screen.findAllByText("Da verificare")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Fatture e ordine combaciano")).toBeNull();
    expect(screen.queryByText("Prossima uscita")).toBeNull();
    expect(screen.queryByRole("button", { name: /Pagamenti e residuo/ })).toBeNull();
    expect(screen.queryByText(/116,00/)).toBeNull();
    expect(screen.queryByText(/232,00/)).toBeNull();
    expect(screen.getByText(/quota IVA di una fattura non è determinabile/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Apri fattura M-1" }).getAttribute("href")).toBe("/azienda/documenti/fatture-ricevute?fattura=mista");
  });

  it("non inventa il lordo della quota esplicita se mancano le aliquote delle righe", async () => {
    const fattura = { id: "senza-iva", numero_fattura: "S-1", imponibile_totale: 200, totale_documento: 244, stato: "contabilizzata", tipo_documento: "TD01" };
    DATI = { company_costs: [], fatture_ricevute: [], fattura_ricevuta_ordini: [{ importo: 100, fattura }], rate_fornitori: [] };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda-senza-iva" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect((await screen.findAllByText("Da verificare")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Fatture e ordine combaciano")).toBeNull();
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

  it("indica le verifiche della ricezione e apre la fattura interessata", async () => {
    DATI = { company_costs: [], fatture_ricevute: [], fattura_ricevuta_ordini: [], rate_fornitori: [] };
    RICEZIONI = [{ fattura_id: "fr-rettifica", imponibile: 100, da_verificare: true }];
    INDIRETTE = [{ id: "fr-rettifica", numero_fattura: "FR-3", imponibile_totale: 200, totale_documento: 244, righe: [{ aliquota_iva: "22" }], stato: "contabilizzata", tipo_documento: "TD01" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><OdaAccountingCard odaId="oda-rettifica" totaleOrdine={122} stato="ricevuto" /></QueryClientProvider>);
    expect(await screen.findByText(/La valorizzazione o le quantità di una ricezione richiedono verifica/)).toBeTruthy();
    expect(screen.queryByText(/quota IVA di una fattura non è determinabile/)).toBeNull();
    expect(screen.getByRole("link", { name: "Apri fattura FR-3" }).getAttribute("href")).toBe("/azienda/documenti/fatture-ricevute?fattura=fr-rettifica");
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
