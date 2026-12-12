// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      if (nome === "distinta_documento_registra") return registra();
      return { data: null, error: null };
    }),
    from: vi.fn(),
  },
}));

const registra = vi.fn(async () => ({ data: { gia_caricato: false }, error: null }));
let effettiLetti: Array<{ numero: string | null; fornitore: string | null; importo: number; riga: number }> = [];
vi.mock("@/lib/finance/distintaLeggiFile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/finance/distintaLeggiFile")>()),
  leggiEffettiDaFile: vi.fn(async () => ({ effetti: effettiLetti, via: "pdf_testo", avviso: null })),
  impronta: vi.fn(async () => "abc"),
}));

import { DistinteAddebitiCard } from "@/components/tesoreria/DistinteAddebitiCard";

const riga = (o: object) => ({ movimento_id: "m1", data: "2026-09-30", strumento: "riba", importo_banca: 1000, riba_nostre: 2,
  importo_nostro: 1000, scarto: 0, scarto_pct: 0, stato: "da_abbinare", senza_rate: false, causale: "RITIRO N. 0043", ...o });

function disegna() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DistinteAddebitiCard companyId="c1" /></QueryClientProvider>);
}

describe("DistinteAddebitiCard", () => {
  beforeEach(() => { registro = { permesso: true, totali: {}, righe: [riga({}), riga({ movimento_id: "m2", data: "2026-09-10", importo_banca: 500, stato: "abbinata", causale: "RITIRO RIBA" })] }; });
  afterEach(cleanup);

  it("un solo riquadro con i chip di stato e le righe", async () => {
    disegna();
    expect(await screen.findByText("Distinte e addebiti")).toBeTruthy();
    expect(screen.getByText(/Da chiudere · 1/)).toBeTruthy();
    expect(screen.getByText(/Chiuse · 1/)).toBeTruthy();
    expect(screen.getByText("RITIRO N. 0043")).toBeTruthy();
  });
  it("il filtro «Abbinate» lascia solo le abbinate, e la riga si apre in lettura", async () => {
    disegna();
    fireEvent.click(await screen.findByText(/Chiuse · 1/));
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

  it("gli addebiti senza rate nostre non sono righe: un riepilogo, e sotto «Senza fattura» i gruppi per causale", async () => {
    const sr = (id: string, data: string, causale: string) => riga({ movimento_id: id, data, strumento: "rid", importo_banca: 29.9,
      importo_nostro: 0, scarto: -29.9, riba_nostre: 0, senza_rate: true, causale });
    registro = { permesso: true, totali: {}, righe: [riga({}),
      sr("s1", "2026-09-05", "SDD ABBONAMENTO SOFTWARE 09/2026"), sr("s2", "2026-10-05", "SDD ABBONAMENTO SOFTWARE 10/2026"),
      sr("s3", "2026-11-05", "SDD ABBONAMENTO SOFTWARE 11/2026")] };
    disegna();
    expect(await screen.findByText(/3 addebiti per .* senza fattura collegata/)).toBeTruthy();
    expect(screen.queryByText(/SDD ABBONAMENTO SOFTWARE/)).toBeNull();
    fireEvent.click(screen.getByText(/Senza fattura · 3/));
    expect(screen.getByText(/3 addebiti da/)).toBeTruthy();
    expect(screen.getAllByText("Collega").length).toBe(1);
    expect(screen.queryByText("RITIRO N. 0043")).toBeNull();
  });
  it("la differenza si legge in parole: «Mancano», «In più», e il verbo è «Controlla»", async () => {
    registro = { permesso: true, totali: {}, righe: [
      riga({ movimento_id: "d1", scarto: -120, importo_nostro: 880, stato: "da_abbinare" }),
      riga({ movimento_id: "d2", scarto: 50, importo_nostro: 1050, stato: "da_abbinare", data: "2026-09-01" })] };
    disegna();
    expect(await screen.findByText(/Mancano/)).toBeTruthy();
    expect(screen.getByText(/In più/)).toBeTruthy();
    expect(screen.getAllByText("Controlla").length).toBe(2);
    expect(screen.queryByText("Le rate tornano")).toBeNull();
  });
  it("con tutto chiuso il riquadro resta e dice «Tutto spiegato»", async () => {
    registro = { permesso: true, totali: {}, righe: [riga({ stato: "abbinata", data: "2026-11-30" })] };
    disegna();
    expect(await screen.findByText(/Tutto spiegato/)).toBeTruthy();
    expect(screen.getByText(/Ultimo addebito del/)).toBeTruthy();
  });

  const caricaPdf = (container: HTMLElement) => {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "contabile.pdf", { type: "application/pdf" })] } });
  };
  it("il PDF della banca: la somma degli effetti trova da sola l'addebito e il documento si attacca lì", async () => {
    registra.mockClear();
    effettiLetti = [
      { numero: "1/A", fornitore: "ROSSI SRL", importo: 600, riga: 1 },
      { numero: "7", fornitore: "BIANCHI SPA", importo: 400, riga: 2 },
    ];
    const { container } = disegna();
    await screen.findByText("Distinte e addebiti");
    caricaPdf(container);
    await waitFor(() => expect(registra).toHaveBeenCalledTimes(1));
  });
  it("se la somma non coincide con nessun addebito si sceglie a mano, e non si attacca niente da sola", async () => {
    registra.mockClear();
    effettiLetti = [{ numero: "1/A", fornitore: "ROSSI SRL", importo: 777, riga: 1 }];
    const { container } = disegna();
    await screen.findByText("Distinte e addebiti");
    caricaPdf(container);
    expect(await screen.findByText(/Nessun addebito ha questo importo/)).toBeTruthy();
    expect(registra).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Scegli"));
    await waitFor(() => expect(registra).toHaveBeenCalledTimes(1));
  });
});
