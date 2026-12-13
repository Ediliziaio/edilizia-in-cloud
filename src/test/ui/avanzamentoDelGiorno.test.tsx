/**
 * La griglia «Avanzamento del giorno» dentro un documento del giorno (29/11/2026).
 *
 * Quello che il titolare non vedeva, con tre schermate alla mano: le quantità. La griglia diceva
 * «A contratto / Fatto a oggi / Oggi / Diventa» e, su una commessa con tredici fasi e nessuna
 * sottofase, non diceva niente del tutto. Qui si controlla che adesso dica le stesse cose della
 * bozza del verbale SAL — quantità a oggi, percentuale, residuo, contrattuale, eseguito — e che una
 * fase senza lavorazioni si possa misurare da sé.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AvanzamentoDelGiorno } from "@/components/orders/AvanzamentoDelGiorno";
import type { LavorazioneDelGiorno } from "@/lib/rendiconti/avanzamentoDelGiorno";

const m = vi.hoisted(() => ({
  lavorazioni: [] as unknown[],
  importi: new Map<string, number>(),
  salvate: [] as unknown[],
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/rendiconti/avanzamentoDelGiorno", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rendiconti/avanzamentoDelGiorno")>()),
  leggiLavorazioniDelGiorno: () => Promise.resolve(m.lavorazioni),
  leggiImportiLavorazioni: () => Promise.resolve(m.importi),
  salvaAvanzamentoDelGiorno: (p: { righe: unknown[] }) => {
    m.salvate.push(...p.righe);
    return Promise.resolve({ scritti: p.righe.length, togliti: 0, fermi: 0, aperte: 0, motivi: [], spostate_dall_apertura: [] });
  },
}));

const sottofase = (p: Partial<LavorazioneDelGiorno> = {}): LavorazioneDelGiorno => ({
  fase_id: "f07", fase: "07 - Pavimenti e rivestimenti", sottofase_id: "s2", lavorazione: "Posa pavimento gres 60x60",
  livello: "sottofase", modo: "quantita", unita: "m²", quantita_contratto: 40, quantita_fatta: 0, percentuale: 0,
  a_movimenti: false, quantita_del_giorno: null, percentuale_del_giorno: null, voce_computo_id: "v2",
  voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null, ...p,
});
const fase = (p: Partial<LavorazioneDelGiorno> = {}): LavorazioneDelGiorno => ({
  fase_id: "f03", fase: "03 - Opere murarie interne", sottofase_id: null, lavorazione: "03 - Opere murarie interne",
  livello: "fase", modo: "percentuale", unita: null, quantita_contratto: null, quantita_fatta: null, percentuale: 85,
  a_movimenti: true, quantita_del_giorno: null, percentuale_del_giorno: null, voce_computo_id: null,
  voci_disponibili: 0, altrove_quantita: null, altrove_percentuale: null, altrove_da: null, ...p,
});

const disegna = (righe: LavorazioneDelGiorno[], importi = new Map<string, number>(), origine: "rendiconto" | "rapportino" = "rendiconto") => {
  m.lavorazioni = righe;
  m.importi = importi;
  m.salvate = [];
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AvanzamentoDelGiorno orderId="o1" documentoId="g1" data="2026-11-29" origine={origine} puoModificare />
    </QueryClientProvider>,
  );
};

afterEach(cleanup);

describe("le quantità si vedono", () => {
  it("mostra le colonne della bozza SAL: quantità a oggi, percentuale, residuo, contrattuale, eseguito", async () => {
    disegna([sottofase()], new Map([["sottofase:s2", 2480]]));
    await screen.findByText("Posa pavimento gres 60x60");
    for (const colonna of ["Oggi", "Quantità a oggi", "% a oggi", "Residuo", "Contrattuale €", "Eseguito €"]) {
      expect(screen.getByRole("columnheader", { name: colonna })).toBeInTheDocument();
    }
  });

  // I soldi stanno dove si parla col committente. Sul rapportino di cantiere il lavoro si misura in quantità:
  // Contrattuale ed Eseguito lì non compaiono, e la fase a sinistra conta le lavorazioni invece degli euro.
  it("sul rapportino di cantiere le colonne degli importi non ci sono", async () => {
    disegna([sottofase()], new Map([["sottofase:s2", 2480]]), "rapportino");
    await screen.findByText("Posa pavimento gres 60x60");
    for (const colonna of ["Oggi", "Quantità a oggi", "% a oggi", "Residuo"]) {
      expect(screen.getByRole("columnheader", { name: colonna })).toBeInTheDocument();
    }
    for (const soldi of ["Contrattuale €", "Eseguito €"]) {
      expect(screen.queryByRole("columnheader", { name: soldi })).toBeNull();
    }
    expect(screen.queryByText("2.480,00 €")).toBeNull();
  });

  it("dice su quanto si sta lavorando accanto al campo: «su 40 m²»", async () => {
    disegna([sottofase()]);
    expect(await screen.findByText("su 40 m²")).toBeInTheDocument();
  });

  it("dichiarando 12 m² dei 40, la riga racconta 12 fatti, 30% e 28 di residuo", async () => {
    disegna([sottofase()], new Map([["sottofase:s2", 2480]]));
    const campo = await screen.findByLabelText("Quantità fatta oggi di Posa pavimento gres 60x60");
    fireEvent.change(campo, { target: { value: "12" } });
    const riga = campo.closest("tr") as HTMLElement;
    await waitFor(() => expect(within(riga).getByText("30%")).toBeInTheDocument());
    const celle = [...riga.querySelectorAll("td")].map((c) => c.textContent ?? "");
    expect(celle[2]).toContain("12");   // quantità a oggi
    expect(celle[4]).toContain("28");   // residuo
    expect(celle.at(-1)).toContain("744"); // eseguito: il 30% di 2.480 €
  });

  it("manda al database la quantità del giorno, non la percentuale", async () => {
    disegna([sottofase()]);
    fireEvent.change(await screen.findByLabelText("Quantità fatta oggi di Posa pavimento gres 60x60"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(m.salvate).toEqual([{ sottofase_id: "s2", quantita: 12 }]));
  });
});

describe("una fase senza lavorazioni", () => {
  it("si vede, e si misura da sé a percentuale", async () => {
    disegna([fase()]);
    // Il nome compare due volte: nell'elenco delle fasi a sinistra e nella riga da misurare.
    expect(await screen.findByText("Senza lavorazioni: si misura a percentuale")).toBeInTheDocument();
    expect(screen.getAllByText("03 - Opere murarie interne").length).toBeGreaterThan(1);
    expect(screen.getByLabelText("Percentuale raggiunta oggi di 03 - Opere murarie interne")).toBeInTheDocument();
  });

  it("parte come riga di fase", async () => {
    disegna([fase()]);
    fireEvent.change(await screen.findByLabelText("Percentuale raggiunta oggi di 03 - Opere murarie interne"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(m.salvate).toEqual([{ fase_id: "f03", percentuale: 90 }]));
  });

  it("se nel computo ci sono delle voci, dice che la strada migliore è dividerla", async () => {
    disegna([fase({ voci_disponibili: 5 })]);
    expect(await screen.findByText(/5 voci nel computo/)).toBeInTheDocument();
  });
});

describe("senza il permesso sugli importi", () => {
  it("le colonne dei soldi dicono «—», e la griglia funziona comunque", async () => {
    disegna([sottofase()]);
    const campo = await screen.findByLabelText("Quantità fatta oggi di Posa pavimento gres 60x60");
    const celle = [...(campo.closest("tr") as HTMLElement).querySelectorAll("td")].map((c) => c.textContent ?? "");
    expect(celle.at(-1)).toBe("—");
    expect(celle.at(-2)).toBe("—");
  });
});

describe("quando non c'è niente da misurare", () => {
  it("non dice «non ha lavorazioni», dice dove si aggiungono", async () => {
    disegna([]);
    expect(await screen.findByText(/non ha ancora fasi/)).toBeInTheDocument();
  });
});

describe("non contare due volte lo stesso lavoro", () => {
  it("dice che il rapportino di oggi ha già dichiarato quei metri, e che il numero si somma", async () => {
    disegna([sottofase({ altrove_quantita: 12, altrove_da: "rapportino" })]);
    expect(await screen.findByText(/il rapportino ha già dichiarato 12 m²/)).toBeInTheDocument();
  });
  it("sta zitta quando nessun altro documento ha dichiarato niente", async () => {
    disegna([sottofase()]);
    await screen.findByText("Posa pavimento gres 60x60");
    expect(screen.queryByText(/ha già dichiarato/)).not.toBeInTheDocument();
  });
});

it.each([false,true])("rilegge prima del salvataggio e richiede conferma per una seconda squadra (%s)", async conferma => {
  const domanda = vi.spyOn(window, "confirm").mockReturnValue(conferma);
  try {
    disegna([sottofase()]);
    fireEvent.change(await screen.findByLabelText("Quantità fatta oggi di Posa pavimento gres 60x60"), {target:{value:"12"}});
    m.lavorazioni = [sottofase({altrove_da:"rapportino",altrove_quantita:12,quantita_fatta:12})];
    fireEvent.click(screen.getByRole("button",{name:"Salva 1 lavorazione"}));
    await waitFor(() => expect(domanda).toHaveBeenCalledWith(expect.stringContaining("12 m²")));
    expect(m.salvate).toEqual(conferma ? [{sottofase_id:"s2",quantita:12}] : []);
  } finally { domanda.mockRestore(); }
});
