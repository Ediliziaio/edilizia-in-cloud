import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * L'avviso delle fatture «pagate» senza pagamento registrato (27/11/2026).
 *
 * 30/11/2026: con cinquecento righe l'elenco a fisarmonica non bastava. Un pulsante apre
 * una finestra grande con tutte le fatture, già spuntate, la ricerca e un solo comando che
 * dice quante ne riapre e per quanto. Le righe senza rata (fattura segnata pagata da sola,
 * migrazione 20290717100000) viaggiano come `p_costi`.
 */

const stato = vi.hoisted(() => ({ righe: [] as unknown[], candidati: [] as unknown[], dettagli: [] as unknown[], persa: false, rpc: vi.fn() }));
vi.mock("@/components/fatturazione/SceltaPagamentoRicevuta", () => ({
  SceltaPagamentoRicevuta: (): null => null,
  pagamentoCompleto: (metodo: string): { metodo: string; contoBanca: string | null; contoLiquidita: string | null } => ({ metodo, contoBanca: null, contoLiquidita: null }),
  useContoEffettivo: () => ({ valore: "", conto: undefined as string | undefined, disponibili: 0, pronto: true }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (n: string, a: unknown) => {
      stato.rpc(n, a);
      if (n === "registra_pagamenti_segnati" && stato.persa) throw new Error("offline");
      const data = n === "registra_pagamenti_segnati"
        ? (a as { p_documenti: { id: string }[] }).p_documenti.map(({ id }) => ({ id, ok: true }))
        : n === "riapri_pagamenti_segnati" ? 1
        : n === "pagamenti_segnati_movimenti_candidati" ? stato.candidati
        : n === "pagamenti_segnati_dettagli" ? stato.dettagli
        : n === "riconcilia_movimento_su_documenti" ? {} : stato.righe;
      return { data, error: null as unknown };
    },
  },
}));
import { PagamentiSegnatiDaSistemare } from "@/components/fatturazione/PagamentiSegnatiDaSistemare";

const riga = (id: string, numero: string, fornitore: string, residuo: number, rata_numero = 1) => ({
  costo_id: `c-${id}`, fattura_id: `f-${id}`, numero_fattura: numero, fornitore,
  scadenza: "2026-10-31", importo: residuo, residuo, rata_id: `r-${id}`, rata_numero, costo_pagato: false,
});
/** Fattura segnata pagata senza niente dietro: nessuna rata, si riapre per costo. */
const senzaRata = (id: string, numero: string, fornitore: string, residuo: number) => ({
  ...riga(id, numero, fornitore, residuo),
  rata_id: null as string | null, rata_numero: null as number | null,
});

const mostra = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><PagamentiSegnatiDaSistemare companyId="az" /></MemoryRouter>
    </QueryClientProvider>,
  );

const apri = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Mostra l'elenco/ }));
  return screen.findByRole("dialog");
};
const chiamateRiapri = () => stato.rpc.mock.calls.filter(([n]) => n === "riapri_pagamenti_segnati").map(([, a]) => a);

const chiamate = (nome: string) => stato.rpc.mock.calls.filter(([n]) => n === nome).map(([, a]) => a);
const elencoPiatto = (d: HTMLElement) => fireEvent.click(within(d).getByRole("button", { name: /Vista: per fornitore/ }));

beforeEach(() => {
  localStorage.clear();
  stato.candidati = [];
  stato.dettagli = [];
  stato.persa = false;
  stato.rpc.mockClear();
  stato.righe = [riga("1", "FT-1", "FORNITORE A", 1263.42), riga("2", "FT-2", "FORNITORE B", 3500, 2)];
});
afterEach(cleanup);

describe("pagamenti segnati da sistemare: la finestra con tutte le fatture (30/11/2026)", () => {
  it("l'avviso dice quante sono e quanto fanno, e apre l'elenco con un pulsante solo", async () => {
    mostra();
    expect(await screen.findByText(/2 fatture risultano pagate/)).toBeInTheDocument();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    expect(within(dialogo).getByRole("link", { name: "FT-1" }))
      .toHaveAttribute("href", "/azienda/documenti/fatture-ricevute?fattura=f-1");
    expect(within(dialogo).getByText("FORNITORE B")).toBeInTheDocument();
    expect(within(dialogo).getByText(/Rata 2/)).toBeInTheDocument();
    expect(within(dialogo).getAllByText(/31 ott 2026/)).toHaveLength(2);
    expect(within(dialogo).getByText(/1\.263,42/)).toBeInTheDocument();
  });

  it("non parte con niente spuntato: il comando Riapri è spento finché non si sceglie", async () => {
    mostra();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    expect(within(dialogo).getByText(/0 scelte su 2/)).toBeInTheDocument();
    expect(within(dialogo).getByRole("button", { name: /Riapri 0 fatture/ })).toBeDisabled();
  });

  it("«Seleziona tutte le mostrate» e poi Riapri: il comando dice quante e per quanto", async () => {
    mostra();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Seleziona tutte le 2 mostrate/ }));
    const comando = within(dialogo).getByRole("button", { name: /Riapri 2 fatture/ });
    expect(comando).toBeEnabled();
    expect(comando).toHaveTextContent(/4\.763,42/);
    fireEvent.click(comando);
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0]).toEqual({ p_company: "az", p_costi: null, p_rate: ["r-1", "r-2"] });
  });

  it("spuntando una riga riapre solo quella", async () => {
    mostra();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    fireEvent.click(within(dialogo).getByRole("checkbox", { name: "Seleziona FT-2" }));
    fireEvent.click(within(dialogo).getByRole("button", { name: /Riapri una fattura/ }));
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0]).toEqual({ p_company: "az", p_costi: null, p_rate: ["r-2"] });
  });

  it("riapre soltanto la rata scelta anche con un’altra rata fuori pagina", async () => {
    stato.righe = [
      riga("1", "FT-1", "A", 1200),
      ...Array.from({ length: 99 }, (_, i) => riga("x" + i, "ALT-" + i, "B", 200)),
      { ...riga("1", "FT-1", "A", 50, 2), rata_id: "seconda" },
    ];
    mostra();
    const d = await apri();
    elencoPiatto(d);
    const box = within(d).getAllByRole("checkbox", { name: "Seleziona FT-1" });
    expect(box).toHaveLength(1);
    fireEvent.click(box[0]);
    fireEvent.click(within(d).getByRole("button", { name: /Riapri una fattura/ }));
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0].p_rate).toHaveLength(1);
  });

  it("se la riapertura coinvolge il costo intero richiede tutte le rate", async () => {
    stato.righe = [
      { ...riga("1", "FT-1", "A", 60), costo_pagato: true },
      { ...riga("1", "FT-1", "A", 40, 2), rata_id: "seconda", costo_pagato: true },
    ];
    mostra();
    const d = await apri();
    elencoPiatto(d);
    fireEvent.click(within(d).getAllByRole("checkbox", { name: "Seleziona FT-1" })[0]);
    expect(within(d).getByRole("button", { name: /Riapri una fattura/ })).toBeDisabled();
    fireEvent.click(within(d).getByRole("button", { name: /Aggiungi le altre rate/ }));
    expect(within(d).getByRole("button", { name: /Riapri una fattura/ })).toBeEnabled();
  });

  it("le altre rate si aggiungono soltanto dopo consenso esplicito", async () => {
    stato.righe = [
      riga("1", "FT-1", "FORNITORE A", 60),
      { ...riga("1", "FT-1", "FORNITORE A", 40, 2), rata_id: "r-1b", importo: 40, residuo: 40 },
      riga("2", "FT-2", "FORNITORE B", 50),
    ];
    mostra();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    fireEvent.click(within(dialogo).getAllByRole("checkbox", { name: "Seleziona FT-1" })[0]);
    expect(within(dialogo).getByRole("button", { name: /Riapri una fattura/ })).toHaveTextContent(/60,00/);
    fireEvent.click(within(dialogo).getByRole("button", { name: /Aggiungi le altre rate/ }));
    const comando = within(dialogo).getByRole("button", { name: /Riapri una fattura/ });
    expect(comando).toHaveTextContent(/100,00/);
    fireEvent.click(comando);
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0]).toEqual({ p_company: "az", p_costi: null, p_rate: ["r-1", "r-1b"] });
  });

  it("le fatture senza rata viaggiano come costi", async () => {
    stato.righe = [senzaRata("3", "FT-3", "FORNITORE C", 536.5)];
    mostra();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Seleziona tutte le 1 mostrate/ }));
    fireEvent.click(within(dialogo).getByRole("button", { name: /Riapri una fattura/ }));
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0]).toEqual({ p_company: "az", p_costi: ["c-3"] });
  });

  it("con la ricerca accesa riapre solo quello che si vede", async () => {
    mostra();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Seleziona tutte le 2 mostrate/ }));
    fireEvent.change(within(dialogo).getByRole("textbox", { name: /Cerca fornitore o numero/ }), { target: { value: "fornitore b" } });
    expect(within(dialogo).getByText(/1 scelte sono nascoste|1 scelte su 1/)).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Riapri una fattura/ }));
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0]).toEqual({ p_company: "az", p_costi: null, p_rate: ["r-2"] });
  });

  it("raggruppa per fornitore: il gruppo si apre e la spunta di gruppo sceglie le sue righe", async () => {
    stato.righe = [riga("1", "FT-1", "ALFA", 100), riga("2", "FT-2", "ALFA", 50, 2), riga("3", "FT-3", "BETA", 70)];
    mostra();
    const dialogo = await apri();
    expect(within(dialogo).queryByRole("link", { name: "FT-1" })).toBeNull();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Apri tutti/ }));
    expect(within(dialogo).getByRole("link", { name: "FT-1" })).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("checkbox", { name: "Seleziona tutte le fatture di ALFA" }));
    expect(within(dialogo).getByRole("button", { name: /Riapri 2 fatture/ })).toHaveTextContent(/150,00/);
  });

  it("con un movimento unico in banca: filtro, badge e «Abbina alla banca» senza riaprire", async () => {
    stato.candidati = [{
      fattura_id: "f-1", movimento_id: "m-1", data: "2026-11-02", importo: 1263.42, controparte: "FORNITORE A",
      descrizione: "BONIFICO", conto_id: "conto", n_movimenti: 1, n_fatture: 1,
    }];
    mostra();
    expect(await screen.findByText(/Per 1 la banca ha già un movimento/)).toBeInTheDocument();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Con movimento in banca \(1\)/ }));
    elencoPiatto(dialogo);
    expect(within(dialogo).getByText(/Banca: 2 nov 2026/)).toBeInTheDocument();
    expect(within(dialogo).queryByRole("link", { name: "FT-2" })).toBeNull();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Seleziona tutte le 1 mostrate/ }));
    fireEvent.click(within(dialogo).getByRole("button", { name: /Abbina alla banca \(1\)/ }));
    await waitFor(() => expect(chiamate("riconcilia_movimento_su_documenti")).toHaveLength(1));
    expect(chiamate("riconcilia_movimento_su_documenti")[0]).toEqual({
      p_transazione: "m-1",
      p_righe: [{ tipo: "prova_ricevuta", id: "f-1", importo: 1263.42 }],
      p_nota: "Abbinato dall'elenco dei pagamenti da sistemare",
    });
    expect(chiamateRiapri()).toHaveLength(0);
  });

  it("con più movimenti si sceglie quale abbinare da una finestra", async () => {
    const m = (id: string, nome: boolean) => ({
      fattura_id: "f-1", movimento_id: id, data: "2026-11-02", importo: 1263.42, controparte: nome ? "FORNITORE A SPA" : "ALTRO",
      descrizione: null as string | null, conto_id: "conto", n_movimenti: 2, n_fatture: 1, nome_combacia: false,
    });
    stato.candidati = [m("m-1", false), m("m-2", true)];
    mostra();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    fireEvent.click(await within(dialogo).findByRole("button", { name: /2 movimenti possibili/ }));
    const scelta = await screen.findByRole("heading", { name: /Scegli il movimento della banca/ });
    expect(scelta).toBeInTheDocument();
    const bottoni = screen.getAllByRole("button", { name: "Abbina" });
    fireEvent.click(bottoni[1]);
    await waitFor(() => expect(chiamate("riconcilia_movimento_su_documenti")).toHaveLength(1));
    expect((chiamate("riconcilia_movimento_su_documenti")[0] as { p_transazione: string }).p_transazione).toBe("m-2");
  });

  it("dal banner un clic apre l'elenco già filtrato e spuntato sulle abbinabili", async () => {
    stato.candidati = [{
      fattura_id: "f-1", movimento_id: "m-1", data: "2026-11-02", importo: 1263.42, controparte: "FORNITORE A",
      descrizione: null, conto_id: "conto", n_movimenti: 1, n_fatture: 1,
    }];
    mostra();
    fireEvent.click(await screen.findByRole("button", { name: /Abbina 1 alla banca/ }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText(/1 scelte su 1/)).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Abbina alla banca \(1\)/ }));
    await waitFor(() => expect(chiamate("riconcilia_movimento_su_documenti")).toHaveLength(1));
    expect(chiamateRiapri()).toHaveLength(0);
  });

  it("una risposta persa interrompe il lotto senza riaprire o ritentare alla cieca", async () => {
    stato.persa = true;
    mostra();
    const d = await apri();
    fireEvent.click(within(d).getByRole("button", { name: /Seleziona tutte le 2 mostrate/ }));
    fireEvent.click(within(d).getByRole("button", { name: /Segna pagate…/ }));
    const button = screen.getAllByRole("button", { name: "Segna pagate" }).at(-1)!;
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByText("2 pagamenti da verificare")).toBeInTheDocument();
    expect(chiamate("registra_pagamenti_segnati")).toHaveLength(1);
    expect(chiamateRiapri()).toEqual([]);
  });

  it("«Segna pagate…» registra ogni fattura con la data già dichiarata in un solo lotto", async () => {
    stato.dettagli = [{ fattura_id: "f-1", pagata_il: "2026-02-20", metodo: "riba" }, { fattura_id: "f-2", pagata_il: null, metodo: "riba" }];
    mostra();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Seleziona tutte le 2 mostrate/ }));
    fireEvent.click(within(dialogo).getByRole("button", { name: /Segna pagate…/ }));
    const form = await screen.findByRole("heading", { name: /Segna pagate con il conto giusto/ });
    expect(form).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /già scritta sulla fattura/ })).toBeChecked();
    fireEvent.click(screen.getAllByRole("button", { name: "Segna pagate" }).at(-1)!);
    await waitFor(() => expect(chiamate("registra_pagamenti_segnati")).toHaveLength(1));
    expect(chiamateRiapri()).toEqual([]);
    expect(chiamate("registra_pagamenti_segnati")[0]).toMatchObject({
      p_company: "az", p_metodo: "riba", p_conto_banca: null, p_conto_liquidita: null,
      p_documenti: expect.arrayContaining([
        expect.objectContaining({ id: "f-1", giorno: "2026-02-20", righe: [expect.objectContaining({ rata: "r-1" })] }),
        expect.objectContaining({ id: "f-2", giorno: "2026-10-31", righe: [expect.objectContaining({ rata: "r-2" })] }),
      ]),
    });
  });

  it("ricorda la vista scelta: alla riapertura l'elenco è ancora piatto", async () => {
    mostra();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    fireEvent.keyDown(dialogo, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Mostra l'elenco/ }));
    const di_nuovo = await screen.findByRole("dialog");
    expect(within(di_nuovo).getByRole("button", { name: /Vista: elenco/ })).toBeInTheDocument();
  });

  it("Maiusc+clic spunta tutte le righe fra due caselle", async () => {
    mostra();
    const dialogo = await apri();
    elencoPiatto(dialogo);
    const caselle = within(dialogo).getAllByRole("checkbox").filter((c) => /^Seleziona (?!tutte)/u.test(c.getAttribute("aria-label") ?? ""));
    expect(caselle.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(caselle[0]);
    fireEvent.click(caselle[caselle.length - 1], { shiftKey: true });
    await waitFor(() => expect(within(dialogo).getByText(new RegExp(`${caselle.length} scelte su`))).toBeInTheDocument());
  });

  it("i suggerimenti abbinano e riaprono le RiBa senza movimento, dopo conferma", async () => {
    stato.candidati = [{
      fattura_id: "f-1", movimento_id: "m-1", data: "2026-11-02", importo: 1263.42, controparte: "X",
      descrizione: null, conto_id: "conto", n_movimenti: 1, n_fatture: 1,
    }];
    stato.dettagli = [{ fattura_id: "f-2", pagata_il: null, metodo: "riba" }];
    mostra();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Applica i suggerimenti \(2\)/ }));
    const conferma = await screen.findByRole("alertdialog");
    fireEvent.click(within(conferma).getByRole("button", { name: "Applica" }));
    await waitFor(() => expect(chiamate("riconcilia_movimento_su_documenti")).toHaveLength(1));
    await waitFor(() => expect(chiamateRiapri()).toHaveLength(1));
    expect(chiamateRiapri()[0]).toMatchObject({ p_rate: ["r-2"] });
  });

  it("«Nessuna» toglie la scelta e il comando si spegne", async () => {
    mostra();
    const dialogo = await apri();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Seleziona tutte le 2 mostrate/ }));
    expect(within(dialogo).getByRole("button", { name: /Riapri 2 fatture/ })).toBeEnabled();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Nessuna" }));
    expect(within(dialogo).getByRole("button", { name: /Riapri 0 fatture/ })).toBeDisabled();
  });

  it("il titolo conta le fatture, non le rate", async () => {
    stato.righe = [
      riga("1", "FT-1", "FORNITORE A", 100),
      { ...riga("1", "FT-1", "FORNITORE A", 100, 2), rata_id: "r-1b" },
    ];
    mostra();
    expect(await screen.findByText(/Una fattura risulta pagata/)).toBeInTheDocument();
  });

  it("niente da sistemare: non mostra niente", async () => {
    stato.righe = [];
    const { container } = mostra();
    await waitFor(() => expect(stato.rpc).toHaveBeenCalledWith("pagamenti_segnati_da_sistemare", { p_company: "az" }));
    expect(container).toBeEmptyDOMElement();
  });
});
