import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const dati: Record<string, unknown[]> = {
  fatture_ricevute: [
    { id: "f1", numero_fattura: "101", data_fattura: "2026-09-01", tipo_documento: "TD01", totale_documento: 1220, netto_a_pagare: 1220, stato: "contabilizzata", company_cost_id: "c1", storico_esterno: false, costo: { is_paid: false, paid_date: null } },
    { id: "f2", numero_fattura: "102", data_fattura: "2026-10-20", tipo_documento: "TD01", totale_documento: 500, netto_a_pagare: 500, stato: "non_letta", company_cost_id: null, storico_esterno: false, costo: null },
  ],
  residui: [{ id: "r1", residuo: 0 }, { id: "r2", residuo: 510 }],
  rate_fornitori: [
    { id: "r1", fattura_ricevuta_id: "f1", company_cost_id: "c1", numero: 1, scadenza: "2026-09-30", importo: 610, metodo: "riba", stato: "pagata", pagata_il: "2026-09-30" },
    { id: "r2", fattura_ricevuta_id: "f1", company_cost_id: "c1", numero: 2, scadenza: "2026-10-31", importo: 610, metodo: "riba", stato: "da_pagare", pagata_il: null },
  ],
};
// Le letture a pagine (range) restituiscono i dati della tabella; quella delle rate per fattura nessuna in più.
let tabella = "", aPagine = false;
const catena: Record<string, unknown> = {};
for (const m of ["select", "eq", "or", "order", "in", "abortSignal"]) catena[m] = () => catena;
catena.range = () => { aPagine = true; return catena; };
catena.then = (ok: (v: unknown) => unknown) => {
  const data = aPagine ? dati[tabella] : [];
  aPagine = false;
  return Promise.resolve({ data, error: null }).then(ok);
};
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (t: string) => { tabella = t; return catena; },
  // Il residuo del server: sulla RiBa aperta è già stato versato un acconto di 100 euro.
  rpc: () => { tabella = "residui"; return catena; },
} }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: (): string => "az1" }));

import { FattureDebitiFornitore } from "@/components/suppliers/FattureDebitiFornitore";

describe("scheda fornitore: Fatture e debiti", () => {
  it("mostra stato, residuo, RiBa aperte ed estratto conto", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FattureDebitiFornitore supplierId="s1" partitaIva="IT01234567890" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Scaduta")).toBeTruthy();
    expect(screen.getAllByText("Da registrare")).toHaveLength(1); // la fattura 102: il totale lo dice l'avviso
    expect(screen.getByText(/di fatture da registrare/)).toBeInTheDocument();
    expect(screen.getByText("Rate e RiBa da pagare")).toBeTruthy();
    fireEvent.click(screen.getByText("Estratto conto"));
    expect(screen.getByText("Pagamento Fattura 101 · rata 1")).toBeTruthy();
    expect(screen.getByText("Acconto Fattura 101 · rata 2")).toBeTruthy();
    // 1220 − 610 − 100 + 500 = 1010 di saldo finale
    expect(screen.getAllByText(/1\.010,00/).length).toBeGreaterThan(0);
  });

  it("fatture tutte pagate: il credito di una nota resta in evidenza", async () => {
    const prima = { fatture: dati.fatture_ricevute, residui: dati.residui, rate: dati.rate_fornitori };
    dati.fatture_ricevute = [prima.fatture[0], { id: "n1", numero_fattura: "NC1", data_fattura: "2026-10-25", tipo_documento: "TD04", totale_documento: 122, netto_a_pagare: 122, stato: "contabilizzata", company_cost_id: null, storico_esterno: false, costo: null }];
    dati.rate_fornitori = prima.rate.map((r) => ({ ...(r as object), stato: "pagata", pagata_il: "2026-10-31" }));
    dati.residui = [{ id: "r1", residuo: 0 }, { id: "r2", residuo: 0 }];
    dati.note_credito_storni = [];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><FattureDebitiFornitore supplierId="s1" partitaIva="IT01234567890" /></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Credito a tuo favore: .*122,00/)).toBeInTheDocument();
    Object.assign(dati, { fatture_ricevute: prima.fatture, rate_fornitori: prima.rate, residui: prima.residui });
  });
});
