// @vitest-environment jsdom
/**
 * Dal movimento alla distinta (12/12/2026).
 *
 * Il banco di lavoro delle Ri.Ba. c'era, ma ci si arrivava solo dalla
 * panoramica: chi apriva l'addebito da «Movimenti e riconciliazione» non lo
 * trovava. Qui si tiene fermo l'ingresso — e il fatto che sugli altri
 * movimenti non compaia niente.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rata = (id: string, imp: number): Record<string, unknown> => ({
  via: "pagamento", stato: "da_pagare", motivo: null, importo: imp, rata_id: id, scadenza: "2026-10-31",
  fornitore: "Fornitore", numero_rata: 1, numero_fattura: null, importo_proposto: imp, fattura_ricevuta_id: null,
});

let proposta: Record<string, unknown> | null = null;
const chiamate: string[] = [];

vi.mock("@/integrations/supabase/client", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chain = (): any => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b: any = { select: () => b, eq: () => b, is: () => b, in: () => b, order: () => b, limit: () => b,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      then: (res: any) => res({ data: [], error: null }) };
    return b;
  };
  return { supabase: { from: vi.fn(() => chain()), functions: { invoke: vi.fn() },
    rpc: vi.fn(async (nome: string) => {
      chiamate.push(nome);
      if (nome === "distinta_proposta") return { data: proposta, error: null };
      return { data: null, error: null };
    }) } };
});

import { DistintaDalMovimento } from "@/components/tesoreria/DistintaDalMovimento";

function disegna(uscita: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <DistintaDalMovimento companyId="c1" movimentoId="m1" uscita={uscita} />
    </QueryClientProvider>,
  );
}

describe("La distinta si apre dal movimento", () => {
  beforeEach(() => { chiamate.length = 0; });
  afterEach(cleanup);

  it("addebito Ri.Ba. da abbinare: dice quante rate e quanto manca, e apre il banco di lavoro", async () => {
    proposta = {
      data: "2026-11-03", strumento: "riba", residuo: 18230, riconciliato: false,
      importo_banca: 18230, altri_addebiti_quel_giorno: 0,
      rate: [rata("a", 7300), rata("b", 10000)],
    };
    disegna(true);
    expect(await screen.findByText(/Distinta Ri\.Ba\. del/)).toBeTruthy();
    expect(screen.getByText("2 rate per 17.300,00 €")).toBeTruthy();
    // 18.230 chiesti dalla banca, 17.300 nelle nostre rate: la differenza si vede subito
    expect(screen.getByText("mancano 930,00 €")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apri la distinta" })).toBeTruthy();
  });

  it("addebito già abbinato: si legge, non si rifà", async () => {
    proposta = {
      data: "2026-11-03", strumento: "riba", residuo: 0, riconciliato: true,
      importo_banca: 18230, altri_addebiti_quel_giorno: 0, rate: [rata("a", 18230)],
    };
    disegna(true);
    expect(await screen.findByRole("button", { name: "Vedi la distinta" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Apri la distinta" })).toBeNull();
  });

  it("un'uscita qualunque non è una distinta: nessun riquadro", async () => {
    proposta = { data: "2026-11-03", strumento: null, residuo: 500, riconciliato: false,
      importo_banca: 500, altri_addebiti_quel_giorno: 0, rate: [] };
    disegna(true);
    await Promise.resolve();
    expect(screen.queryByText(/distinta/i)).toBeNull();
  });

  it("su un incasso al database non si chiede niente", async () => {
    proposta = null;
    disegna(false);
    await Promise.resolve();
    expect(chiamate).toHaveLength(0);
  });
});

it("confronta le rate con il residuo anziché con il totale originale", async () => {
  proposta = {
    data:"2026-11-03",strumento:"riba",residuo:3000,riconciliato:false,
    importo_banca:9000,altri_addebiti_quel_giorno:0,rate:[rata("a",3200),rata("b",400)],
  };
  disegna(true);
  expect(await screen.findByText("Le rate superano il residuo di 600,00 €")).toBeTruthy();
});
