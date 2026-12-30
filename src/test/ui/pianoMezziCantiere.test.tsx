import type { PianoMezzo } from "@/lib/mezzi/pianoCantiere";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/hooks/useMezziPianoEconomia", () => ({
  usePersonePianoMezzi: () => ({
    data: [
      { id: "capo", nome: "Capo DEMO", in_cantiere: true, capocantiere: true },
    ],
    isLoading: false,
    isError: false,
  }),
  useMezziPianoEconomia: () => ({
    fonti: {
      data: { fonti: [] as never[], legami: [] as never[] },
      isLoading: false,
      isError: false,
    },
    collega: { isPending: false },
  }),
}));
vi.mock("@/components/orders/SupplierSelect", () => ({
  SupplierSelect: () : null => null,
}));
vi.mock("@/components/mezzi/ViaggioSelect", () => ({
  ViaggioSelect: ({
    label,
    value,
    onValueChange,
    options,
    disabled,
  }: {
    label: string;
    value: string;
    onValueChange: (v: string) => void;
    options: { value: string; label: string }[];
    disabled?: boolean;
  }) => (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
      disabled={disabled}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
const state = vi.hoisted(() => ({
  costi: true,
  unita: "pz",
  edit: true,
  priceError: false,
  rows: [] as unknown[],
  presenti: [] as unknown[],
  montati: [] as unknown[],
  mutate: vi.fn().mockResolvedValue(undefined),
  assegna: vi.fn().mockResolvedValue(undefined),
  chiudi: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    canViewMezzi: true,
    canEditMezzi: state.edit,
    canViewCosts: state.costi,
    solaLettura: false,
    isAdmin: false,
  }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => "company",
}));
vi.mock("@/hooks/useMezzi", () => ({
  useMezzi: () => ({
    data: [
      {
        id: "betoniera",
        nome: "Betoniera propria",
        tipo: "attrezzatura",
        possesso: "proprieta",
        stato: "in_servizio",
        gestione: state.unita === "mq" ? "quantita" : "singola",
        quantita_totale: 100,
        unita_misura: state.unita,
      },
    ],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useMezziDellaCommessa: () => ({ data: state.presenti, isLoading: false, isError: false, refetch: vi.fn() }),
  useMontaggiDellaCommessa: () => ({ data: state.montati, isLoading: false, isError: false, refetch: vi.fn() }),
  useAssegnaMezzoACommessa: () => ({ mutateAsync: state.assegna, isPending: false }),
  useMontaQuantita: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRientroQuantita: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("react-router-dom", () => ({
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => <a href={to} className={className}>{children}</a>,
}));
vi.mock("@/hooks/usePianoMezziCantiere", () => ({
  usePianoMezziCantiere: () => ({
    utentePiano: "test",
    piani: {
      data: state.rows,
      isError: false,
      isLoading: false,
      refetch: vi.fn(),
    },
    prezzi: {
      data: {},
      isError: state.priceError,
      isFetching: false,
      refetch: vi.fn(),
    },
    salva: { mutateAsync: state.mutate, isPending: false },
    chiudiRientro: { mutateAsync: state.chiudi, isPending: false },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[2] === "quantita" ? { giorno: "2026-11-04", quantita: 75 } : queryKey[2] === "conflitti" ? { totale: 2, cantieri: ["C-7 · Villa Rossi"] } : queryKey[0] === "mezzi-piani-fasi"
        ? [
            {
              id: "fase-a",
              name: "Getti",
              start_date: "2026-11-02",
              end_date: "2026-11-06",
            },
          ]
        : { work_start_date: "2026-11-01", work_end_date: "2026-12-31" },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/components/mezzi/MezziCommessaCard", () => ({
  MezziCommessaCard: () : null => null,
}));
vi.mock("@/components/mezzi/MezzoFormDialog", () => ({
  MezzoFormDialog: () : null => null,
}));
import { MezziFaseCantiere, PianoMezziCantiere } from "@/components/mezzi/PianoMezziCantiere";
afterEach(() => { cleanup(); vi.useRealTimers(); });
beforeEach(() => {
  state.montati = [];
  state.unita = "pz";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-02T12:00:00+01:00"));
  state.costi = true;
  state.edit = true;
  state.priceError = false;
  state.rows = [];
  state.presenti = [];
  state.mutate.mockClear();
  state.assegna.mockClear();
  state.chiudi.mockClear();
});
describe("UX pianificazione mezzi", () => {
  it("segnala prenotazioni esterne solo con mezzo e periodo validi e nomina i cantieri leggibili", () => {
    render(<PianoMezziCantiere orderId="o" faseId="fase-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi mezzo" }));
    expect(screen.queryByText(/previsto in altri cantieri/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Mezzo o attrezzatura"), { target: { value: "betoniera" } });
    expect(screen.getByText(/previsto in altri cantieri/).textContent).toContain("(2)");
    expect(screen.getByText("C-7 · Villa Rossi")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-11-07" } });
    expect(screen.queryByText(/previsto in altri cantieri/)).toBeNull();
  });

  it("dalla fase precompila le date e consente di ripristinarle", () => {
    render(<PianoMezziCantiere orderId="o" faseId="fase-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi mezzo" }));
    expect(
      (screen.getByLabelText("Dove serve") as HTMLSelectElement).value,
    ).toBe("fasi");
    expect(
      (screen.getByRole("checkbox", { name: "Getti" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect((screen.getByLabelText("Dal") as HTMLInputElement).value).toBe("2026-11-02");
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-11-07" } });
    expect(screen.getByText(/La fine precede/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Usa le date delle fasi selezionate",
      }),
    );
    expect((screen.getByLabelText("Dal") as HTMLInputElement).value).toBe(
      "2026-11-02",
    );
    expect(
      (screen.getByLabelText("Al (compreso)") as HTMLInputElement).value,
    ).toBe("2026-11-06");
  });
  it("senza permesso costi salva il piano senza cancellare o inviare importi", async () => {
    state.costi = false;
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi mezzo" }));
    fireEvent.change(screen.getByLabelText("Mezzo o attrezzatura"), {
      target: { value: "betoniera" },
    });
    expect(screen.queryByLabelText("Importo €")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Usa il capocantiere" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Aggiungi" }),
    );
    await waitFor(() => expect(state.mutate).toHaveBeenCalledTimes(1));
    expect(state.mutate.mock.calls[0][0]).not.toHaveProperty("costo");
    expect(state.mutate.mock.calls[0][0].responsabile_hr_id).toBe("capo");
    expect(state.mutate.mock.calls[0][0].fase_ids).toEqual([]);
  });
  it("un errore sui costi non permette di sovrascriverli con valori vuoti", () => {
    state.priceError = true;
    state.rows = [
      {
        id: "p",
        mezzo_id: "betoniera",
        fase_ids: [],
        dal: "2030-01-01",
        al: "2030-01-31",
        quantita: 1,
        annullato: false,
      },
    ];
    render(<PianoMezziCantiere orderId="o" />);
    expect(
      (
        screen.getByRole("button", {
          name: "Betoniera propria",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByText(/Tutto il cantiere/));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("lettura sola: dettaglio consultabile senza comandi di modifica", () => {
    state.edit = false;
    state.rows = [
      {
        id: "p",
        mezzo_id: "betoniera",
        fase_ids: [],
        dal: "2030-01-01",
        al: "2030-01-31",
        quantita: 1,
        annullato: false,
      },
    ];
    render(<PianoMezziCantiere orderId="o" />);
    expect(
      screen.queryByRole("button", { name: "Aggiungi mezzo" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Betoniera propria" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Salva" }),
    ).toBeNull();
  });
  it("un elenco solo: prenotato, sul cantiere, e arrivo e rientro a un clic", async () => {
    state.rows = [
      { id: "p", mezzo_id: "betoniera", fase_ids: [], dal: "2020-01-01", al: null, quantita: 1, annullato: false },
    ];
    render(<PianoMezziCantiere orderId="o" />);
    expect(screen.getByText("Arrivo in ritardo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "È arrivato" }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith(expect.objectContaining({ id: "p", mezzo_id: "betoniera", arrivato_oggi: true })));
    state.mutate.mockClear();
    cleanup();
    state.presenti = [{ mezzo_id: "betoniera", adesso: true, periodi: [{ dal: "2020-01-02", al: null }] }];
    render(<PianoMezziCantiere orderId="o" />);
    expect(screen.getByText("Dal 02/01/2020")).toBeTruthy();
    expect(screen.getAllByRole("listitem").filter((li) => li.textContent?.includes("Betoniera propria"))).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "È rientrato" }));
    await waitFor(() => expect(state.chiudi).toHaveBeenCalledWith(expect.objectContaining({ pianoId: "p" })));
    expect(state.assegna).not.toHaveBeenCalledWith({ mezzoId: "betoniera", orderId: null });
    expect(state.mutate).not.toHaveBeenCalled();
  });
  it("avvisa se i metri quadri già prenotati superano la dotazione insieme alla nuova richiesta", () => {
    state.unita = "mq";
    render(<PianoMezziCantiere orderId="o" faseId="fase-a" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi mezzo" }));
    fireEvent.change(screen.getByLabelText("Mezzo o attrezzatura"), { target: { value: "betoniera" } });
    const quantita = screen.getByLabelText("Quantità (m²)");
    fireEvent.change(quantita, { target: { value: "40" } });
    expect(screen.getByText(/mancano 15 m²/)).toBeVisible();
    fireEvent.change(quantita, { target: { value: "25" } });
    expect(screen.queryByText(/mancano 15 m²/)).toBeNull();
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it("imposta una settimana di noleggio contando il giorno di consegna", () => {
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi noleggio" }));
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-12-29" } });
    fireEvent.click(screen.getByRole("button",{name:"7 giorni"}));
    expect(screen.getByLabelText("Al (compreso)")).toHaveValue("2027-01-04");
  });
  it("converte in forfait solo su richiesta e conserva il periodo di disponibilità", () => {
    render(<PianoMezziCantiere orderId="o" lavorativo={g=>!["2026-11-07","2026-11-08"].includes(g)} />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi noleggio" }));
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-11-06" } });
    fireEvent.change(screen.getByLabelText("Al (compreso)"), { target: { value: "2026-11-09" } });
    fireEvent.change(screen.getByLabelText("Tariffa"), { target: { value: "giorno" } });
    fireEvent.change(screen.getByLabelText("Importo €"), { target: { value: "50" } });
    expect(screen.getByText(/Totale previsto.*200,00/)).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:/Usa totale fisso/}));
    expect(screen.getByText(/Totale previsto.*100,00/)).toBeVisible();
    expect(screen.getByLabelText("Al (compreso)")).toHaveValue("2026-11-09");
  });

  it("il costo giornaliero parte dalla data effettiva di arrivo", () => {
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi noleggio" }));
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-11-04" } });
    fireEvent.change(screen.getByLabelText("Al (compreso)"), { target: { value: "2026-11-05" } });
    fireEvent.change(screen.getByLabelText("Tariffa"), { target: { value: "giorno" } });
    fireEvent.change(screen.getByLabelText("Importo €"), { target: { value: "30" } });
    expect(screen.getByText(/Totale previsto.*60,00/)).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: /arrivato oggi/ }));
    expect(screen.getByText(/Totale previsto.*120,00/)).toBeVisible();
  });

  it("registra un noleggio a metri quadri senza computo e senza un prezzo confermato", async () => {
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi noleggio" }));
    fireEvent.change(screen.getByLabelText("Nome del mezzo o dell’attrezzatura"), { target: { value: "Ponteggio a telai" } });
    fireEvent.change(screen.getByLabelText("Unità di noleggio"), { target: { value: "mq" } });
    fireEvent.change(screen.getByLabelText("Quantità (m²)"), { target: { value: "300" } });
    fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-11-20" } });
    fireEvent.change(screen.getByLabelText("Nome del noleggiatore"), { target: { value: "Noli Demo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva noleggio" }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith(expect.objectContaining({
      nuovo_noleggio: { nome: "Ponteggio a telai", tipo: "attrezzatura", unita: "mq" },
      quantita: 300, dal: "2026-11-20", fornitore_noleggio: "Noli Demo", costo: null,
    })));
  });
  it("esclude i rientri dal contatore della fase anche se la fine prevista è futura", () => {
    const piano = { id: "p", mezzo_id: "betoniera", fase_ids: ["fase-a"], dal: "2026-10-25", al: "2026-11-08", annullato: false };
    state.rows = [piano, { ...piano, id: "r", rientrato_il: "2026-11-01" }, { ...piano, id: "x", annullato: true }];
    render(<MezziFaseCantiere orderId="o" faseId="fase-a" />);
    expect(screen.getByRole("button", { name: "Mezzi e attrezzature · 1" })).toBeVisible();
  });

  it("separa la fase dai mezzi comuni ed esclude le altre fasi", () => {
    state.rows = ["fase-a","fase-b",""].map((id,i)=>({
      id:"p"+i, mezzo_id:"betoniera",fase_ids:id?[id]:[],dal:"2026-11-01",al: null as null,quantita:1,annullato:false,
    }));
    render(<PianoMezziCantiere orderId="o" faseId="fase-a" />);
    expect(screen.getByRole("button",{name:"Tutti i mezzi 2"})).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"Assegnati alla fase 1"}));
    expect(screen.queryByText("Tutto il cantiere")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Comuni al cantiere 1"}));
    expect(screen.getByText("Tutto il cantiere")).toBeVisible();
  });
  it("non attribuisce alla fase una presenza compatibile con più prenotazioni della commessa", () => {
    state.rows = ["fase-a", "fase-b"].map<Partial<PianoMezzo>>(id => ({
      id, fase_ids: [id], mezzo_id: "betoniera", dal: "2026-11-01", al: null, quantita: 1, annullato: false,
    }));
    state.presenti = [{ mezzo_id: "betoniera", adesso: true, periodi: [{ dal: "2026-11-02", al: null }] }];
    render(<PianoMezziCantiere orderId="o" faseId="fase-a" />);
    expect(screen.queryByRole("button", { name: "È rientrato" })).toBeNull();
    expect(screen.queryByRole("button", { name: "È arrivato" })).toBeNull();
    expect(screen.getByText(/Presenza da verificare/)).toBeVisible();
  });

  it("conserva i decimali del montaggio e accetta punto o virgola senza moltiplicare il rientro", async () => {
    state.unita = "mq";
    state.montati = [{ id: "all", mezzo_id: "betoniera", adesso: true, dal: "2026-11-01", quantita: 12.5 }];
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Registra rientro" }));
    const input = screen.getByLabelText(/^Quantità che rientra/);
    const conferma = screen.getByRole("button", { name: "Conferma rientro" });
    expect(conferma).toBeEnabled();
    for (const value of ["", "0", "-1", "12,51", "1.000", "1a2", "1,2.3"]) {
      fireEvent.change(input, { target: { value } });
      expect(conferma).toBeDisabled();
    }
    for (const value of ["1,25", "1.25"]) {
      fireEvent.change(input, { target: { value } });
      expect(screen.getByText(/Restano in cantiere 11,25/)).toBeVisible();
    }
    fireEvent.click(conferma);
    await waitFor(() => expect(state.chiudi).toHaveBeenCalledWith(expect.objectContaining({ quantita: 1.25, quantitaPresente: 12.5 })));
  });

  it("blocca il rientro se la quantità cambia mentre la finestra è aperta", () => {
    const presenza = { id: "all", mezzo_id: "betoniera", adesso: true, dal: "2026-11-01", quantita: 20 };
    state.montati = [presenza];
    const vista = render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Registra rientro" }));
    fireEvent.change(screen.getByLabelText(/^Quantità che rientra/), { target: { value: "1.5" } });
    const conferma = screen.getByRole("button", { name: "Conferma rientro" });
    expect(conferma).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Quantità che rientra/), { target: { value: "5" } });
    expect(conferma).toBeEnabled();
    state.montati = [{ ...presenza, quantita: 12 }];
    vista.rerender(<PianoMezziCantiere orderId="o" />);
    expect(conferma).toBeDisabled();
    expect(screen.getByText(/Presenza aggiornata/)).toBeVisible();
    expect(state.chiudi).not.toHaveBeenCalled();
  });

  it("mantiene sul cantiere il noleggio scaduto e invia solo la quantità rientrata", async () => {
    state.rows = [{ id: "p", mezzo_id: "betoniera", fase_ids: [], dal: "2020-01-01", al: "2020-01-02", quantita: 100, annullato: false }];
    state.montati = [{ id: "all", piano_id: "p", mezzo_id: "betoniera", adesso: true, dal: "2020-01-02", quantita: 100 }];
    render(<PianoMezziCantiere orderId="o" />);
    expect(screen.getByText("Rientro in ritardo")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Registra rientro" }));
    fireEvent.change(screen.getByLabelText(/^Quantità che rientra/), { target: { value: "35" } });
    expect(screen.getByText(/Restano in cantiere 65/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Conferma rientro" }));
    await waitFor(() => expect(state.chiudi).toHaveBeenCalledWith({ pianoId: "p", allocazioneId: "all", quantita: 35, quantitaPresente: 100 }));
  });
  it("filtra i rientri in ritardo e trova una prenotazione dal nome del fornitore", () => {
    state.rows = [
      { id: "p", mezzo_id: "betoniera", fase_ids: [], dal: "2020-01-01", al: "2020-01-03", quantita: 100, annullato: false },
      { id: "p2", mezzo_id: "betoniera", fase_ids: [], dal: "2026-11-08", al: null, quantita: 1, annullato: false, fornitore_noleggio: "Noli Rossi" },
    ];
    state.montati = [{ id: "all", piano_id: "p", mezzo_id: "betoniera", adesso: true, dal: "2020-01-02", quantita: 100 }];
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Rientri in ritardo 1" }));
    expect(screen.getByText("Rientro in ritardo")).toBeVisible();
    expect(screen.queryByText("Noli Rossi")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tutti 2" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Cerca mezzi e attrezzature" }), { target: { value: "rossi" } });
    expect(screen.getByText("Noli Rossi")).toBeVisible();
    expect(screen.queryByText("Rientro in ritardo")).toBeNull();
  });
  it("le fasi spostate si segnalano e si allineano con un clic", async () => {
    state.rows = [
      { id: "p", mezzo_id: "betoniera", fase_ids: ["fase-a"], dal: "2026-11-01", al: "2026-11-03", quantita: 1, annullato: false },
    ];
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Allinea alle fasi" }));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith(expect.objectContaining({ dal: "2026-11-02", al: "2026-11-06" })));
  });
  it("un mezzo nuovo per una fase prende le date della fase", () => {
    render(<PianoMezziCantiere orderId="o" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi mezzo" }));
    fireEvent.change(screen.getByLabelText("Dove serve"), { target: { value: "fasi" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Getti" }));
    expect((screen.getByLabelText("Dal") as HTMLInputElement).value).toBe("2026-11-02");
    expect((screen.getByLabelText("Al (compreso)") as HTMLInputElement).value).toBe("2026-11-06");
  });
});
