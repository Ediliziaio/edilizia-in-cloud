// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rata = (id: string, forn: string, n: number, imp: number): Record<string, unknown> => ({
  via: "pagamento", stato: "da_pagare", motivo: null, importo: imp, rata_id: id, scadenza: "2026-10-31",
  fornitore: forn, numero_rata: n, numero_fattura: null, importo_proposto: imp, fattura_ricevuta_id: null,
});
const PROPOSTA = {
  data: "2026-11-03", strumento: "riba", residuo: 18230, riconciliato: false, importo_banca: 18230, altri_addebiti_quel_giorno: 0,
  rate: [rata("a", "Fornitore Uno", 1, 7300), rata("b", "Fornitore Due", 2, 11050)],
};
const CONFRONTO = (conDocumenti: boolean): Record<string, unknown> => ({
  data: "2026-11-03", loro: conDocumenti ? 18230 : 0, nostro: 18350, residuo: 18230, strumento: "riba",
  da_decidere: conDocumenti ? 1 : 0, riconciliato: false, scarto_banca: -120, importo_banca: 18230,
  scarto_documenti: 0, altri_addebiti_quel_giorno: 0,
  righe: conDocumenti
    ? [
        { chiave: "x", stato: "da_decidere", famiglia: null, azione: null, automatica: false, nostro: null, scarto: 500, prova: "p",
          loro: { riga: 3, numero: "9", importo: 500, documento: "contabile.pdf", fornitore: "Fornitore Tre", effetto_id: "e3" } },
        { chiave: "y", stato: "da_decidere", famiglia: null, azione: null, automatica: false, loro: null, scarto: -70, prova: "p",
          nostro: { importo: 70, fornitore: "Fornitore Due", scadenza: "2026-10-31", numero_fattura: null, rata_id: "b" } },
      ]
    : [],
  documenti: conDocumenti
    ? [{ id: "d1", genere: "contabile", effetti: 2, nome_file: "contabile.pdf", caricato_il: "2026-12-12T06:00:00Z", via_lettura: "pdf_visione", importo_totale: 18230 }]
    : [],
});

let conDocumenti = false;
let proposta: Record<string, unknown> = PROPOSTA;
vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b: any = { select: () => b, eq: () => b, is: () => b, in: () => b, order: () => b, limit: () => b,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      then: (res: any) => res({ data: conDocumenti ? [{ id: "d1" }] : [], error: null }) };
    return b;
  };
  return { supabase: { from: vi.fn(() => chain()), functions: { invoke: vi.fn() }, rpc: vi.fn(async (nome: string) => {
    if (nome === "distinta_proposta") return { data: proposta, error: null };
    if (nome === "distinta_confronto") return { data: CONFRONTO(conDocumenti), error: null };
    if (nome === "distinta_abbina") return { data: { rate: 2, importo: 18350 }, error: null };
    if (nome === "distinta_disfa") return { data: { rate: 2 }, error: null };
    return { data: null, error: null };
  }) } };
});

import { DistintaRibaDialog } from "@/components/tesoreria/DistintaRibaDialog";

function disegna() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><DistintaRibaDialog companyId="c1" movimentoId="m1" onClose={() => undefined} /></QueryClientProvider>);
}

describe("DistintaRibaDialog: il PDF della banca è il primo passo", () => {
  afterEach(() => { cleanup(); proposta = PROPOSTA; vi.restoreAllMocks(); });

  it("chiusa la distinta, l'elenco «Distinte e addebiti» si rilegge", async () => {
    conDocumenti = false;
    proposta = { ...PROPOSTA, residuo: 18350, importo_banca: 18350 };
    const rilette = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    disegna();
    fireEvent.click(await screen.findByText(/^Chiudi (la distinta|\d+ rate)/));
    await waitFor(() => expect(rilette).toHaveBeenCalledWith({ queryKey: ["distinte-registro", "c1"] }));
  });

  it("disfatto l'abbinamento, l'elenco si rilegge", async () => {
    conDocumenti = false;
    proposta = { ...PROPOSTA, riconciliato: true, residuo: 0 };
    const rilette = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    disegna();
    fireEvent.click(await screen.findByText("Disfà l'abbinamento"));
    fireEvent.click(screen.getByText("Sì, disfà"));
    await waitFor(() => expect(rilette).toHaveBeenCalledWith({ queryKey: ["distinte-registro", "c1"] }));
  });

  it("senza documenti: prima il caricamento del PDF, poi «scegli a mano»; un solo comando di chiusura e niente tabella vuota", async () => {
    conDocumenti = false;
    disegna();
    expect(await screen.findByText("Carica il PDF della banca")).toBeTruthy();
    expect(await screen.findByText(/Oppure scegli a mano le rate/)).toBeTruthy();
    expect(screen.getAllByText(/^Chiudi (la distinta|\d+ rate)/)).toHaveLength(1);
    expect(screen.queryByText("Nostro")).toBeNull();
    expect(screen.queryByText(/Niente da confrontare/)).toBeNull();
    // non è abbinato: non c'è niente da disfare
    expect(screen.queryByText("Disfà l'abbinamento")).toBeNull();
    // le rate senza fattura si chiamano come nel confronto
    expect(screen.getAllByText(/Senza fattura/).length).toBe(2);
  });

  it("con un documento: l'addebito è una riga sola, non due serie di numeri che si contraddicono", async () => {
    conDocumenti = true;
    disegna();
    expect(await screen.findByText("contabile.pdf")).toBeTruthy();
    expect(screen.getAllByText("La banca ha addebitato")).toHaveLength(1);
    expect(screen.queryByText(/Rate scelte/)).toBeNull();
    expect(screen.queryByText(/Oppure scegli a mano/)).toBeNull();
    expect(screen.getByText(/Resta 1 differenza da decidere/)).toBeTruthy();
    // cosa manca, detto in chiaro e con gli importi
    expect(screen.getByText(/Nel documento senza una nostra rata: 1 per 500,00/)).toBeTruthy();
    expect(screen.getByText(/Nostre rate non nel documento: 1 per 70,00/)).toBeTruthy();
    expect(screen.getByText("Nel documento, ma non tra le nostre rate")).toBeTruthy();
  });
});
