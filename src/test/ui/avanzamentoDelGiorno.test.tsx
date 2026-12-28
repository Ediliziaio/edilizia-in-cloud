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
import { toast } from "sonner";
import { AvanzamentoDelGiorno } from "@/components/orders/AvanzamentoDelGiorno";
import { quantitaContateConApprovazione, type LavorazioneDelGiorno } from "@/lib/rendiconti/avanzamentoDelGiorno";
import { NUMERI_BATTUTI, battiTasti, riscrivi } from "../helpers/battiTasti";

const m = vi.hoisted(() => ({
  lavorazioni: [] as unknown[],
  importi: new Map<string, number>(),
  salvate: [] as unknown[],
  /** Quello che il database risponde da dopo il salvataggio in poi. */
  dopoIlSalvataggio: null as unknown[] | null,
  /** Le lavorazioni che il database non scrive, col perché. */
  fermate: [] as Array<{ sottofase: string; motivo: string }>,
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/rendiconti/avanzamentoDelGiorno", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rendiconti/avanzamentoDelGiorno")>()),
  leggiLavorazioniDelGiorno: () => Promise.resolve(m.lavorazioni),
  leggiImportiLavorazioni: () => Promise.resolve(m.importi),
  salvaAvanzamentoDelGiorno: (p: { righe: unknown[] }) => {
    m.salvate.push(...p.righe);
    if (m.dopoIlSalvataggio) m.lavorazioni = m.dopoIlSalvataggio;
    return Promise.resolve({ scritti: p.righe.length - m.fermate.length, togliti: 0, fermi: m.fermate.length, aperte: 0, motivi: m.fermate, spostate_dall_apertura: [] });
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
  m.dopoIlSalvataggio = null;
  m.fermate = [];
  vi.mocked(toast.error).mockClear();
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
    expect(await screen.findByText("Senza lavorazioni: si misura a percentuale")).toBeInTheDocument();
    expect(screen.getByText("03 - Opere murarie interne")).toBeInTheDocument();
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

/**
 * Il campo teneva nello stato il NUMERO e lo riscriveva a ogni tasto: la virgola appena battuta
 * spariva, «12,5» diventava 125 e «0,05» diventava 5 (22/12/2026). Sono quantità che finiscono
 * nell'avanzamento delle fasi e da lì nel SAL del cliente.
 */
describe("battendo un tasto alla volta", () => {
  const QUANTITA = "Quantità fatta oggi di Posa pavimento gres 60x60";
  const PERCENTUALE = "Percentuale raggiunta oggi di 03 - Opere murarie interne";

  it.each(NUMERI_BATTUTI)("la quantità «%s» resta scritta così, e si salva %s", async (scritto, letto) => {
    disegna([sottofase({ quantita_contratto: 2000 })]);
    const campo = await screen.findByLabelText(QUANTITA);
    battiTasti(campo, scritto);
    expect(campo).toHaveValue(scritto);
    expect(campo).not.toHaveAttribute("aria-invalid");
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(m.salvate).toEqual([{ sottofase_id: "s2", quantita: letto }]));
  });

  it.each(NUMERI_BATTUTI)("la percentuale «%s» resta scritta così, e si salva %s", async (scritto, letto) => {
    disegna([fase({ percentuale: 0 })]);
    const campo = await screen.findByLabelText(PERCENTUALE);
    battiTasti(campo, scritto);
    expect(campo).toHaveValue(scritto);
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(m.salvate).toEqual([{ fase_id: "f03", percentuale: letto }]));
  });

  it("incollato, «1.020» è milleventi e non 1,02", async () => {
    disegna([sottofase({ quantita_contratto: 2000 })]);
    const campo = await screen.findByLabelText(QUANTITA);
    fireEvent.change(campo, { target: { value: "1.020" } });
    expect(campo).toHaveValue("1.020");
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(m.salvate).toEqual([{ sottofase_id: "s2", quantita: 1020 }]));
  });

  it("le altre colonne contano il numero scritto, non quello senza virgola", async () => {
    disegna([sottofase()], new Map([["sottofase:s2", 2480]]));
    const campo = await screen.findByLabelText(QUANTITA);
    battiTasti(campo, "12,5");
    const celle = [...(campo.closest("tr") as HTMLElement).querySelectorAll("td")].map((c) => c.textContent ?? "");
    expect(celle[2]).toContain("12,5");       // quantità a oggi, su 40
    expect(celle[4]).toContain("27,5");       // residuo
    expect(celle.at(-1)).toContain("775,00"); // eseguito: 12,5 su 40 di 2.480 €
  });

  it("un campo svuotato vuol dire nessuna quantità", async () => {
    disegna([sottofase({ quantita_del_giorno: 12.5, quantita_fatta: 12.5 })]);
    const campo = await screen.findByLabelText(QUANTITA);
    expect(campo).toHaveValue("12,5");
    fireEvent.change(campo, { target: { value: "" } });
    expect(campo).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(m.salvate).toEqual([{ sottofase_id: "s2", quantita: 0 }]));
  });

  it("dopo il salvataggio e la rilettura il campo segue il valore del database", async () => {
    disegna([sottofase({ quantita_contratto: 2000 })]);
    const campo = await screen.findByLabelText(QUANTITA);
    battiTasti(campo, "1.020,50");
    m.dopoIlSalvataggio = [sottofase({ quantita_contratto: 2000, quantita_del_giorno: 1020.5, quantita_fatta: 1020.5 })];
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 lavorazione" }));
    await waitFor(() => expect(campo).toHaveValue("1020,5"));
    expect(screen.getByRole("button", { name: "Salva l'avanzamento" })).toBeDisabled();
  });
});

const POSA = "Quantità fatta oggi di Posa pavimento gres 60x60";
const MASSETTO = "Quantità fatta oggi di Massetto";
const due = (oggi: number | null = null) => [sottofase(), sottofase({ sottofase_id: "s3", lavorazione: "Massetto",
  voce_computo_id: "v3", quantita_del_giorno: oggi, quantita_fatta: oggi })];

it("la lavorazione che il database non ha scritto tiene quello che si è battuto, le altre lo seguono", async () => {
  disegna(due());
  battiTasti(await screen.findByLabelText(POSA), "12,50");
  battiTasti(screen.getByLabelText(MASSETTO), "7,0");
  m.fermate = [{ sottofase: "s2", motivo: "Supera il contratto" }];
  m.dopoIlSalvataggio = due(7);
  fireEvent.click(screen.getByRole("button", { name: "Salva 2 lavorazioni" }));
  await waitFor(() => expect(screen.getByLabelText(MASSETTO)).toHaveValue("7"));
  expect(screen.getByLabelText(POSA)).toHaveValue("12,50");
  expect(screen.getByRole("button", { name: "Salva 1 lavorazione" })).toBeEnabled();
});

describe("un testo che non si legge", () => {
  it.each(["12a", "1,2,3", "-5"])("«%s» resta nel campo, dice perché, e non si salva niente", async (scritto) => {
    disegna(due());
    const campo = await screen.findByLabelText(POSA);
    battiTasti(campo, scritto);
    battiTasti(screen.getByLabelText(MASSETTO), "7");
    expect(campo).toHaveValue(scritto);
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAccessibleDescription("Numero non valido");
    expect(within(campo.closest("td") as HTMLElement).getByText("Numero non valido")).toBeVisible();
    expect(screen.getByLabelText(MASSETTO)).not.toHaveAttribute("aria-invalid");

    // C'è anche una quantità buona, ma il salvataggio si ferma tutto: mezzo salvataggio non si vede.
    fireEvent.click(screen.getByRole("button", { name: /^Salva/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Posa pavimento gres 60x60 · Numero non valido"));
    expect(m.salvate).toEqual([]);

    // Corretto, si salva insieme all'altra.
    riscrivi(campo, "12,5");
    expect(campo).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText("Numero non valido")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salva 2 lavorazioni" }));
    await waitFor(() => expect(m.salvate).toEqual([{ sottofase_id: "s2", quantita: 12.5 }, { sottofase_id: "s3", quantita: 7 }]));
  });

  it("ferma il salvataggio anche quando la ricerca nasconde il campo, e tornando si ritrova", async () => {
    disegna(due());
    battiTasti(await screen.findByLabelText(POSA), "12a");
    fireEvent.change(screen.getByLabelText("Cerca una lavorazione"), { target: { value: "Massetto" } });
    expect(screen.queryByLabelText(POSA)).toBeNull();
    battiTasti(screen.getByLabelText(MASSETTO), "7");
    fireEvent.click(screen.getByRole("button", { name: /^Salva/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Posa pavimento gres 60x60 · Numero non valido"));
    expect(m.salvate).toEqual([]);
    fireEvent.change(screen.getByLabelText("Cerca una lavorazione"), { target: { value: "" } });
    expect(screen.getByLabelText(POSA)).toHaveValue("12a");
  });

  it("vale anche per la percentuale di una fase", async () => {
    disegna([fase()]);
    const campo = await screen.findByLabelText("Percentuale raggiunta oggi di 03 - Opere murarie interne");
    battiTasti(campo, "9o");
    expect(campo).toHaveValue("9o");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByRole("button", { name: /^Salva/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("03 - Opere murarie interne · Numero non valido"));
    expect(m.salvate).toEqual([]);
  });
});

describe("Quantità già contate approvando il rapportino", () => {
  const rapportino = { stato: "approvato", fasi_lavorate: [{ phase_id: "f07", sottofasi_avanzate: [{ id: "s2", quantita: 12 }] }] };

  it("si vedono in «Oggi» e non si possono riscrivere: si conterebbero due volte", async () => {
    m.lavorazioni = [sottofase({ quantita_fatta: 12, percentuale: 30 }), sottofase({ sottofase_id: "s3", lavorazione: "Battiscopa" })];
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AvanzamentoDelGiorno orderId="o1" documentoId="r1" data="2026-12-24" origine="rapportino" puoModificare
        giaContate={quantitaContateConApprovazione(rapportino)} />
    </QueryClientProvider>);
    expect(await screen.findByText("Già contate con l'approvazione")).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantità fatta oggi di Posa pavimento gres 60x60")).toBeNull();
    expect(screen.getByLabelText("Quantità fatta oggi di Battiscopa")).toBeEnabled();
  });

  it("non conta un rapportino da approvare né la conferma del cliente", () => {
    expect(quantitaContateConApprovazione(rapportino).get("s2")).toBe(12);
    expect(quantitaContateConApprovazione({ ...rapportino, stato: "inviato" }).size).toBe(0);
    expect(quantitaContateConApprovazione({ ...rapportino, lavoro_completato: true }).size).toBe(0);
    expect(quantitaContateConApprovazione({ ...rapportino, firma_cliente_url: "firma.png" }).size).toBe(0);
  });
});

// 28/12/2026: con più di 40 lavorazioni e almeno una in corso la griglia parte da «In corso», e quel filtro
// chiamava una funzione dichiarata più sotto: il rendiconto si chiudeva con «Qualcosa è andato storto».
describe("una commessa con tante lavorazioni", () => {
  const tante = () => Array.from({ length: 62 }, (_, i) => sottofase({
    sottofase_id: `s${i}`, lavorazione: `Voce ${i}`, ...(i === 0 ? { quantita_fatta: 10, percentuale: 25 } : {}),
  }));

  it("si apre su quelle in corso", async () => {
    disegna(tante());
    expect(await screen.findByText("Voce 0")).toBeInTheDocument();
    expect(screen.queryByText("Voce 1")).toBeNull();
  });

  it("passa da «Tutte» a «Compilate» senza fermarsi", async () => {
    disegna(tante());
    await screen.findByText("Voce 0");
    fireEvent.click(screen.getByRole("button", { name: /^Tutte/ }));
    expect(await screen.findByText("Voce 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Compilate/ }));
    await waitFor(() => expect(screen.queryByText("Voce 1")).toBeNull());
  });
});
