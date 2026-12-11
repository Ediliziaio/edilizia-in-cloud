// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let registro: unknown;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async (nome: string) => {
      if (nome === "distinte_registro") return { data: registro, error: null };
      if (nome === "distinta_dettaglio_registro") return { data: { trovata: true,
        testa: { data: "2026-09-10", strumento: "riba", importo_banca: 500, importo_nostro: 500, scarto: 0, causale: "RITIRO RIBA" },
        effetti: [{ rata_id: "r1", scadenza: "2026-09-10", importo: 500, stato: "pagata", pagata_il: "2026-09-10", numero_rata: 1, fornitore: "ROSSI SRL", fattura: "12/26", commessa: null }],
        documenti: [], correzioni: [] }, error: null };
      return { data: null, error: null };
    }),
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ is: async () => ({ data: [], error: null }) }) }) })),
  },
}));

import { DistinteAddebitiCard } from "@/components/tesoreria/DistinteAddebitiCard";

const riga = (o: object) => ({ movimento_id: "m1", data: "2026-09-30", strumento: "riba", importo_banca: 1000, riba_nostre: 2,
  importo_nostro: 1000, scarto: 0, scarto_pct: 0, stato: "da_abbinare", senza_rate: false, causale: "RITIRO N. 0043", ...o });

function disegna() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><DistinteAddebitiCard companyId="c1" /></QueryClientProvider>);
}

describe("DistinteAddebitiCard", () => {
  beforeEach(() => { registro = { permesso: true, totali: {}, righe: [riga({}), riga({ movimento_id: "m2", data: "2026-09-10", importo_banca: 500, stato: "abbinata", causale: "RITIRO RIBA" })] }; });
  afterEach(cleanup);

  it("un solo riquadro con i chip di stato e le righe", async () => {
    disegna();
    expect(await screen.findByText("Distinte e addebiti")).toBeTruthy();
    expect(screen.getByText(/Da abbinare · 1/)).toBeTruthy();
    expect(screen.getByText(/Abbinate · 1/)).toBeTruthy();
    expect(screen.getByText("RITIRO N. 0043")).toBeTruthy();
  });
  it("il filtro «Abbinate» lascia solo le abbinate, e la riga si apre in lettura", async () => {
    disegna();
    fireEvent.click(await screen.findByText(/Abbinate · 1/));
    expect(screen.queryByText("RITIRO N. 0043")).toBeNull();
    fireEvent.click(screen.getByText("Apri"));
    expect(await screen.findByText("ROSSI SRL")).toBeTruthy();
  });
  it("senza distinte, o senza permesso, il riquadro non c'è", async () => {
    registro = { permesso: false, totali: {}, righe: [] };
    disegna();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("Distinte e addebiti")).toBeNull();
  });
});
