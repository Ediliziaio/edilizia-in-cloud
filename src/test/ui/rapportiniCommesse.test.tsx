import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RapportinoCompleto } from "@/hooks/useRapportiniMese";
import { arretrato } from "@/test/fixtures/arretrati";
import type { GiornaleRiga } from "@/lib/orders/documentiCantiere";

const stato = vi.hoisted(() => ({
  ruolo: undefined as string | undefined,
  canViewCosts: true,
  negaPersonale: false,
  canViewGiornale: false,
  featureEnabled: true,
  scopri: false,
  giornali: [] as unknown[],
  erroreGiornali: false,
  chiamateGiornali: [] as unknown[][],
  refetchGiornali: vi.fn(),
  isMobile: false,
  isLoading: false,
  isError: false,
  righe: [] as unknown[],
  chiamate: [] as unknown[][],
  refetch: vi.fn(),
  pdf: vi.fn(),
  toastErrore: vi.fn(),
  esporta: vi.fn(),
  voci: [] as unknown[] | undefined,
  erroreArretrati: false,
  conteggi: [] as unknown[],
  uno: null as unknown,
  chiamateArretrati: [] as unknown[][],
  approva: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, role: stato.ruolo, user: { id: "ufficio" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ actionPolicy: stato.negaPersonale ? {version:1,actions:{"can_view_costs.3":{decision:"deny",scope:"company"}}} : undefined, canViewCosts: stato.canViewCosts, canEditOrders: !!stato.ruolo, canViewGiornaleLavori: stato.canViewGiornale }) }));
vi.mock("@/hooks/useFeatureAccess", () => ({ useFeatureAccess: () => ({ isEnabled: stato.featureEnabled, isPreview: false }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isScopriPlan: stato.scopri }) }));
vi.mock("@/hooks/useGiornaliPeriodo", () => ({ useGiornaliPeriodo: (...args: unknown[]) => {
  stato.chiamateGiornali.push(args);
  return { data: stato.giornali, isLoading: false, isError: stato.erroreGiornali, isFetching: false, refetch: stato.refetchGiornali };
} }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.isMobile }));
vi.mock("@/lib/campo/workDay", async (orig) => ({ ...(await orig<object>()), campoWorkDay: (d?: Date) => (d ? d.toISOString().slice(0, 10) : "2026-09-30") }));
vi.mock("@/hooks/useRapportiniMese", () => ({
  useRapportiniMese: (...args: unknown[]) => {
    stato.chiamate.push(args);
    // Un errore alla prima lettura non ha dati: con dati già letti la vista resta su quelli (18/12/2026).
    return { data: stato.isError ? undefined : stato.righe, isLoading: stato.isLoading, isError: stato.isError, isFetching: false, refetch: stato.refetch };
  },
  useRapportino: (_c: unknown, id: string | null) => ({ data: id ? stato.uno && { ...(stato.uno as object), id } : undefined, isLoading: false, isError: false, refetch: vi.fn() }),
  useNomiFasiCommessa: () => ({ data: new Map() }),
  useNomiVociCommessa: () => ({ data: new Map() }),
  usePrevistoMateriali: () => ({ data: new Map() }),
}));
vi.mock("@/lib/campo/rapportinoPdf", () => ({ openRapportinoPdf: stato.pdf }));
vi.mock("@/lib/csvExport", () => ({ exportToCSV: stato.esporta }));
vi.mock("sonner", () => ({ toast: { error: stato.toastErrore, info: vi.fn() } }));
vi.mock("@/components/orders/LaborApprovalDialog", () => ({ LaborApprovalDialog: (p: { reportId: string; onReject?: () => void }) => <div role="dialog">Controllo di {p.reportId}<button onClick={p.onReject}>Rifiuta</button></div> }));
vi.mock("@/components/campo/RapportinoBlocchi", () => ({ RapportinoBlocchi: () => <div>Blocchi del rapportino</div> }));
vi.mock("@/pages/azienda/GiornaleLavori", () => ({ GiornaleLavoriContenuto: () => <div>Il giornale dei lavori</div> }));

vi.mock("@/hooks/useCentroArretrati", async (orig) => ({ ...(await orig<object>()), useConteggiControllo: () => ({ data: stato.conteggi }),
  useCentroArretrati: (...a: unknown[]) => { stato.chiamateArretrati.push(a); return { togli: vi.fn(), voci: stato.voci, oggi: "2026-09-30", isError: stato.erroreArretrati, isLoading: false, refetch: vi.fn() }; } }));
vi.mock("@/lib/campo/approvaMolti", async (orig) => ({ ...(await orig<object>()), approvaRapportini: stato.approva }));

import RapportiniCommesse from "@/pages/azienda/RapportiniCommesse";

const Indirizzo = () => {
  const l = useLocation();
  return <output data-testid="indirizzo">{l.search}</output>;
};
const apri = (search = "?tab=rapportini&rap_vista=giorni", mensile = true) => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[`/azienda/ordini${search}${mensile && !search.includes("rap_periodo=") ? "&rap_periodo=mese" : ""}`]}><RapportiniCommesse /><Indirizzo /></MemoryRouter>
  </QueryClientProvider>,
);
const indirizzo = () => screen.getByTestId("indirizzo").textContent ?? "";

const riga = (r: Partial<RapportinoCompleto> & { id: string }): RapportinoCompleto => ({
  order_id: "o1", data_lavoro: "2026-09-02", stato: "approvato", order: { client_name: "Rossi", order_code: "ORD-1" },
  presenze: [{ employee_id: "a", nome: "Anna Blu", ore: 8 }], descrizione_lavori: "Posa guaina", costo_manodopera: 240, ...r,
});

beforeEach(() => {
  // Dal 01/12/2026 questa scheda ricorda i filtri per la scheda del browser: senza
  // ripulire, il «rap_periodo=tutti» di una prova si rimetterebbe nella prova dopo, che
  // invece entra dall'indirizzo nudo.
  sessionStorage.clear();
  localStorage.clear();
  stato.voci = [];
  stato.erroreArretrati = false;
  stato.conteggi = [];
  stato.uno = null;
  stato.chiamateArretrati = [];
  stato.ruolo = undefined;
  stato.canViewCosts = true;
  stato.negaPersonale = false;
  stato.canViewGiornale = false;
  stato.featureEnabled = true;
  stato.scopri = false;
  stato.giornali = [];
  stato.erroreGiornali = false;
  stato.chiamateGiornali = [];
  stato.refetchGiornali.mockReset();
  stato.isMobile = false;
  stato.isLoading = false;
  stato.isError = false;
  stato.chiamate = [];
  stato.pdf.mockReset().mockResolvedValue(undefined);
  stato.toastErrore.mockReset();
  stato.esporta.mockReset();
  stato.righe = [
    riga({ id: "r1" }),
    riga({ id: "r2", order_id: "o2", order: { client_name: "Verdi" }, stato: "inviato", data_lavoro: "2026-09-03", descrizione_lavori: "Getto soletta", presenze: [{ employee_id: "b", nome: "Bruno Neri", ore: 6 }], costo_manodopera: null }),
    riga({ id: "r3", order_id: "o2", order: { client_name: "Verdi" }, stato: "rifiutato", data_lavoro: "2026-09-03", descrizione_lavori: "Doppione", motivo_rifiuto: "Ore sbagliate", costo_manodopera: null }),
  ];
});
afterEach(cleanup);

describe("Commesse → Rapportini", () => {
  it("misura il grafico solo aprendo le statistiche e lo ridimensiona senza avvisi", () => {
    const avviso = vi.spyOn(console, "warn");
    const osservatori: { aggiorna: ResizeObserverCallback; observer: ResizeObserver }[] = [];
    vi.stubGlobal("ResizeObserver", class {
      constructor(aggiorna: ResizeObserverCallback) {
        osservatori.push({ aggiorna, observer: this as unknown as ResizeObserver });
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    try {
      const { container } = apri();
      const statistiche = screen.getByRole("button", { name: "Statistiche del mese" });
      expect(statistiche).toHaveTextContent("Statistiche");
      expect(container.querySelector(".recharts-responsive-container")).toBeNull();
      fireEvent.click(statistiche);
      expect(statistiche).toHaveAttribute("aria-expanded", "true");
      const grafico = container.querySelector(".recharts-responsive-container");
      expect(grafico).not.toBeNull();
      const dimensiona = (width: number) => act(() => {
        for (const { aggiorna, observer } of osservatori) {
          aggiorna([{ target: grafico, contentRect: { width, height: 144 } } as ResizeObserverEntry], observer);
        }
      });
      dimensiona(600);
      expect(container.querySelector("svg.recharts-surface")).toHaveAttribute("width", "600");
      dimensiona(280);
      expect(container.querySelector("svg.recharts-surface")).toHaveAttribute("width", "280");
      fireEvent.click(statistiche);
      expect(container.querySelector(".recharts-responsive-container")).toBeNull();
      expect(avviso.mock.calls.filter(([messaggio]) => String(messaggio).includes("of chart should be greater than 0"))).toEqual([]);
    } finally {
      avviso.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("apre il mese corrente con i numeri del mese, senza contare i rifiutati", () => {
    apri();
    expect(stato.chiamate[0]).toEqual(["c1", "2026-09", true]);
    expect(screen.getByText("Settembre 2026")).toBeInTheDocument();
    const numero = (nome: string) => { const voce = (within(screen.getByRole("region", { name: "Riepilogo rapportini" })).queryByText(nome, { selector: "span" }) ?? screen.getByText(nome, { selector: "span" })); return voce.closest<HTMLElement>(".dato") ?? voce.parentElement!; };
    expect(numero("Rapportini")).toHaveTextContent("2");
    expect(within(numero("Ore lavorate")).getByText("14 h")).toBeInTheDocument();
    expect(within(numero("Cantieri")).getByText("2")).toBeInTheDocument();
    expect(within(numero("Giorni lavorati")).getByText("22 feriali")).toBeInTheDocument();
    expect(within(numero("Manodopera")).getByText(/240/)).toBeInTheDocument();
  });

  it("senza il permesso sui costi non chiede né mostra il costo", () => {
    stato.canViewCosts = false;
    apri("?tab=rapportini&rap_vista=cantieri");
    expect(stato.chiamate[0]).toEqual(["c1", "2026-09", false]);
    expect(screen.queryByText("Manodopera")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Costo" })).not.toBeInTheDocument();
  });

  it("divide giorno per giorno, dal più recente, e il rifiutato si vede", () => {
    apri();
    const titoli = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titoli).toEqual(["Giovedì 3 settembre", "Mercoledì 2 settembre"]);
    expect(screen.getByText("Doppione")).toBeInTheDocument();
    expect(screen.getByText("Rifiutato")).toBeInTheDocument();
  });

  it("per giorno, da schermo largo, è una tabella: una colonna per dato e una riga per rapportino", () => {
    apri();
    const tabella = screen.getByRole("table");
    expect(within(tabella).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Cantiere", "Commessa", "Lavori eseguiti", "Persone", "Ore", "Foto", "Stato", "PDF"]);
    const riga = within(tabella).getByText("Posa guaina").closest("tr")!;
    expect(within(riga).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Rossi", "ORD-1", "Posa guaina", "Anna Blu", "8 h", "—", "Approvato", ""]);
    fireEvent.click(within(riga).getByRole("button", { name: "Rossi" }));
    expect(indirizzo()).toContain("rap_id=r1");
  });

  it("per giorno, sul telefono, resta l'elenco a righe", () => {
    stato.isMobile = true;
    apri();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("Posa guaina")).toBeInTheDocument();
  });

  it("cambia mese, e il giorno scelto non resta appeso", () => {
    apri("?tab=rapportini&rap_mese=2026-08&rap_giorno=2026-08-05");
    fireEvent.click(screen.getByRole("button", { name: "Mese precedente" }));
    expect(indirizzo()).toContain("rap_mese=2026-07");
    expect(indirizzo()).not.toContain("rap_giorno");
    expect(indirizzo()).toContain("tab=rapportini");
  });

  it("un mese futuro o scritto male torna al mese corrente, e non si va oltre", () => {
    apri("?tab=rapportini&rap_mese=2030-01");
    expect(stato.chiamate[0][1]).toBe("2026-09");
    expect(screen.getByRole("button", { name: "Mese successivo" })).toBeDisabled();
  });

  it("per cantiere: un clic porta ai rapportini di quel cantiere", () => {
    apri("?tab=rapportini&rap_vista=cantieri");
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: /Rossi/ }));
    expect(indirizzo()).toContain("rap_cantiere=o1");
    expect(indirizzo()).not.toContain("rap_vista");
    expect(screen.getByText("Posa guaina")).toBeInTheDocument();
    expect(screen.queryByText("Getto soletta")).not.toBeInTheDocument();
  });

  it("per persona: ore e giorni di ognuno", () => {
    apri("?tab=rapportini&rap_vista=persone");
    expect(screen.getByRole("button", { name: "Anna Blu" }).closest("tr")).toHaveTextContent("8 h");
    expect(screen.getByRole("button", { name: "Bruno Neri" }).closest("tr")).toHaveTextContent("6 h");
  });

  it("la mappa dice in che cantiere si è lavorato e quando; la cella apre quel giorno", () => {
    apri("?tab=rapportini&rap_vista=mappa");
    const cella = screen.getByRole("button", { name: /Verdi, Giovedì 3 settembre: 6 h/ });
    fireEvent.click(cella);
    expect(indirizzo()).toContain("rap_cantiere=o2");
    expect(indirizzo()).toContain("rap_giorno=2026-09-03");
    expect(screen.getByText("Getto soletta")).toBeInTheDocument();
  });

  it("sul telefono niente mappa: un link salvato ricade sull’elenco", () => {
    stato.isMobile = true;
    apri("?tab=rapportini&rap_vista=mappa");
    expect(screen.queryByRole("tab", { name: "Mappa del mese" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Elenco" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("Ore per giorno", { selector: "h2" })).not.toBeInTheDocument();
  });

  it("«Da approvare» filtra quelli da approvare, e si toglie", () => {
    apri();
    fireEvent.click(within(screen.getByRole("region", { name: "Riepilogo rapportini" })).getByRole("button", { name: /^Da approvare / }));
    expect(indirizzo()).toContain("rap_stato=inviato");
    expect(screen.getByText("Getto soletta")).toBeInTheDocument();
    expect(screen.queryByText("Posa guaina")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Togli i filtri" }));
    expect(indirizzo()).not.toContain("rap_stato");
  });

  it("senza il permesso di approvare il popup mostra il lavoro e porta alla commessa", () => {
    apri();
    fireEvent.click(screen.getByText("Getto soletta"));
    const scheda = screen.getByRole("dialog");
    expect(within(scheda).getByText("Bruno Neri")).toBeInTheDocument();
    expect(within(scheda).getByText("Blocchi del rapportino")).toBeInTheDocument();
    expect(within(scheda).getByRole("link", { name: /Apri la commessa/ }))
      .toHaveAttribute("href", "/azienda/ordini/o2?tab=cantiere&vista_cantiere=diario");
  });

  it("chi approva apre un popup solo, con il controllo e il rifiuto", () => {
    stato.ruolo = "company_admin";
    apri();
    fireEvent.click(screen.getByText("Getto soletta"));
    expect(screen.getByRole("dialog")).toHaveTextContent("Controllo di");
    expect(screen.queryByRole("link", { name: /Apri la commessa/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rifiuta" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Rifiuta rapportino");
    stato.ruolo = undefined;
  });

  it("il rifiutato mostra il motivo; un rapportino già approvato non invita ad approvare", () => {
    apri("?tab=rapportini&rap_id=r3");
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent("Ore sbagliate");
    cleanup();
    apri("?tab=rapportini&rap_id=r1");
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: /Apri la commessa/ })).toBeInTheDocument();
  });

  it("il PDF si scarica dalla riga, senza aprire il dettaglio", async () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Scarica il PDF: Rossi, Mercoledì 2 settembre" }));
    await waitFor(() => expect(stato.pdf).toHaveBeenCalled());
    expect(stato.pdf.mock.calls[0][0]).toMatchObject({ id: "r1" });
    expect(stato.pdf.mock.calls[0][1]).toBe("o1");
    expect(indirizzo()).not.toContain("rap_id");
  });

  it("se il PDF non si genera lo dice", async () => {
    stato.pdf.mockRejectedValue(new Error("PDF non generato"));
    apri("?tab=rapportini");
    fireEvent.click(screen.getAllByRole("button", { name: /Scarica il PDF: Verdi/ })[0]);
    await waitFor(() => expect(stato.toastErrore).toHaveBeenCalledWith("PDF non generato"));
  });

  // I due pulsanti PDF in fila mandavano a capo la testata: l'elenco partiva 42px più in basso delle altre schede (24/12/2026).
  it("il PDF di più rapportini sta nel menu «⋯», non in fila nella testata", async () => {
    apri("?tab=rapportini");
    expect(screen.queryByRole("button", { name: /Rapportini · PDF/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni" }), { key: "Enter", code: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Rapportini · PDF \(\d+\)$/ }));
    expect(await screen.findByRole("dialog", { name: "Rapportini · PDF" })).toBeInTheDocument();
  });

  it.each([false,true])("CSV senza costo con diniego personale %s", async (negaPersonale) => {
    stato.canViewCosts = negaPersonale;
    stato.negaPersonale = negaPersonale;
    apri("?tab=rapportini&rap_cantiere=o1");
    // L'esportazione sta nel menu «⋯» della testata comune (25/11/2026).
    const menu = screen.getByRole("button", { name: "Altre azioni" });
    fireEvent.keyDown(menu, { key: "Enter", code: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "CSV (Excel)" }));
    const [righe, colonne, nome] = stato.esporta.mock.calls[0];
    expect(righe).toHaveLength(1);
    expect(righe[0]).not.toHaveProperty("costo");
    expect(colonne.map((c: { key: string }) => c.key)).not.toContain("costo");
    expect(nome).toBe("rapportini-2026-09.csv");
  });

  it("mese vuoto: lo dice e propone il mese prima", () => {
    stato.righe = [];
    apri();
    expect(screen.getByText("Nessun rapportino a settembre 2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vai ad agosto 2026" }));
    expect(indirizzo()).toContain("rap_mese=2026-08");
  });

  it("errore di lettura: niente numeri finti, e si può riprovare", () => {
    stato.isError = true;
    stato.righe = [];
    apri();
    expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a leggere tutti i documenti");
    expect(screen.queryByText("Ore lavorate")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(stato.refetch).toHaveBeenCalled();
  });
});


describe("Navigazione e filtri dei rapportini", () => {
  it("rimuove un singolo filtro mantenendo gli altri", () => {
    apri("?tab=rapportini&rap_cantiere=o2&rap_stato=inviato");
    fireEvent.click(screen.getByRole("button", { name: "Togli filtro: Da approvare" }));
    expect(indirizzo()).toContain("rap_cantiere=o2");
    expect(indirizzo()).not.toContain("rap_stato");
    expect(screen.getByText("Doppione")).toBeInTheDocument();
  });

  it("sfoglia soltanto i rapportini dell'elenco filtrato", () => {
    apri("?tab=rapportini&rap_cantiere=o2&rap_id=r2");
    expect(screen.getByRole("button", { name: "Precedente" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Successivo" }));
    expect(indirizzo()).toContain("rap_id=r3");
    expect(screen.getByText("Ore sbagliate")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Successivo" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Precedente" }));
    expect(indirizzo()).toContain("rap_id=r2");
  });
});


describe("Rapportini: elenco compatto e periodi", () => {
  it("cambiare raggruppamento non cambia il periodo scelto", () => {
    apri("?tab=rapportini&rap_periodo=tutti", false);
    fireEvent.click(screen.getByRole("tab", { name: "Per giorno" }));
    expect(stato.chiamate.at(-1)?.[1]).toEqual({});
    expect(screen.queryByRole("button", { name: "Mese precedente" })).not.toBeInTheDocument();
  });
  it("Questo mese rimane sul mese anche partendo da un vecchio collegamento", () => {
    apri("?tab=rapportini&rap_mese=2026-08", false);
    fireEvent.click(screen.getByRole("button", { name: "Questo mese" }));
    expect(stato.chiamate.at(-1)?.[1]).toBe("2026-09");
    expect(indirizzo()).toContain("rap_periodo=mese");
  });
  it("apre tutti i rapportini in tabella, una riga per documento e stato nella seconda colonna", () => {
    apri("?tab=rapportini&rap_periodo=tutti", false);
    expect(stato.chiamate[0]).toEqual(["c1", {}, true]);
    expect(screen.getByRole("tab", { name: "Elenco" })).toHaveAttribute("aria-selected", "true");
    const tabella = screen.getByRole("table", { name: "Elenco rapportini" });
    expect(within(tabella).getAllByRole("row")).toHaveLength(4);
    expect(within(tabella).getAllByRole("columnheader")[1]).toHaveTextContent("Stato");
    expect(within(tabella).getByText("Posa guaina")).toHaveAttribute("title", "Posa guaina");
    expect(screen.queryByRole("button", { name: "Mese precedente" })).not.toBeInTheDocument();
  });
  it("un intervallo personalizzato incompleto non legge tutta la storia per errore", () => {
    apri("?tab=rapportini&rap_periodo=personalizzato&rap_da=2026-09-03&rap_a=2026-09-01", false);
    expect(stato.chiamate[0][1]).toBeNull();
    expect(screen.getByText(/data finale deve essere/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
  it("legge un intervallo che attraversa due mesi", () => {
    apri("?tab=rapportini&rap_periodo=personalizzato&rap_da=2026-08-20&rap_a=2026-09-30", false);
    expect(stato.chiamate[0][1]).toEqual({ da: "2026-08-20", a: "2026-09-30" });
  });
  it("l’elenco mantiene il dettaglio apribile e l’esportazione su tutti i periodi", () => {
    apri("?tab=rapportini", false);
    fireEvent.click(within(screen.getByText("Getto soletta").closest("tr")!).getByRole("button", { name: /Apri rapportino:/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

/* Dal 30/11/2026 il giornale dei lavori ha la sua pillola: qui dentro non entra più, e la
   tendina «Tipo documento» non serve. Una pagina del giornale in questo elenco vorrebbe dire
   che il filtro è tornato. */
describe("l'elenco è dei soli rapportini", () => {
  beforeEach(() => {
    stato.canViewGiornale = true;
    stato.giornali = [
      { id: "g1", order_id: "o1", data_lavori: "2026-09-02", stato: "bozza", lavorazioni_eseguite: "Diario posa guaina", personale_presente: 3, order: { client_name: "Rossi", order_code: "ORD-1" }, giornale_foto: [{ id: "foto1" }] },
    ] satisfies GiornaleRiga[];
  });

  it("non legge i giornali e non li mette in tabella, nemmeno con il permesso", () => {
    apri("?tab=rapportini&rap_periodo=tutti", false);
    expect(stato.chiamateGiornali).toHaveLength(0);
    expect(screen.queryByText("Diario posa guaina")).not.toBeInTheDocument();
    expect(screen.getByRole("table").querySelectorAll("tbody tr")).toHaveLength(3);
  });

  it("niente tendina «Tipo documento», e un vecchio indirizzo con rap_tipo non cambia nulla", () => {
    apri("?tab=rapportini&rap_tipo=giornale&rap_periodo=tutti", false);
    expect(screen.queryByRole("combobox", { name: "Tipo documento" })).not.toBeInTheDocument();
    expect(screen.getByRole("table").querySelectorAll("tbody tr")).toHaveLength(3);
    expect(screen.getByText("Ore lavorate")).toBeInTheDocument();
  });
});

it("all’ingresso legge il mese corrente invece di caricare tutto lo storico", () => {
  apri("?tab=rapportini", false);
  expect(stato.chiamate[0]).toEqual(["c1", "2026-09", true]);
  expect(screen.getByRole("button", {name:"Mese precedente"})).toBeInTheDocument();
});

/* Dal 30/11/2026 il giornale non è più una pagina a sé nel menu: è la terza pillola di questa
   scheda. Chi non lo può vedere non deve nemmeno vedere la pillola. */
describe("la pillola del giornale", () => {
  it("c'è per chi ha il permesso, e la scelta resta nell'indirizzo", async () => {
    stato.canViewGiornale = true;
    apri();
    const pillola = screen.getByRole("button", { name: "Giornale" });
    fireEvent.click(pillola);
    await waitFor(() => expect(indirizzo()).toContain("rap_sezione=giornale"));
  });

  it("non c'è per chi non può vedere il giornale", () => {
    stato.canViewGiornale = false;
    apri();
    expect(screen.queryByRole("button", { name: "Giornale" })).not.toBeInTheDocument();
  });

  it("non c'è nel piano Scopri, anche col permesso", () => {
    stato.canViewGiornale = true;
    stato.scopri = true;
    apri();
    expect(screen.queryByRole("button", { name: "Giornale" })).not.toBeInTheDocument();
  });
});


it("cerca una frase in note e materiali, mantiene il rapporto e non confonde sintassi errata con ricerca valida", () => {
  stato.righe = [riga({ id: "ricerca", note: "Sigillatura del giunto elastico", materiali_usati: [{nome: "Collante impermeabile"}] }), riga({id:"altra",descrizione_lavori:"Getto di calcestruzzo"})];
  apri("?tab=rapportini&rap_vista=elenco&rap_q=%22giunto%20elastico%22");
  expect(screen.getByText("Posa guaina")).toBeInTheDocument();
  expect(screen.queryByText("Getto di calcestruzzo")).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", {name:"Cerca nei rapportini"}), {target:{value:'impermeabile'}});
  expect(screen.getByText("Posa guaina")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", {name:"Cerca nei rapportini"}), {target:{value:'stato:approvato'}});
  expect(screen.getByText("Per date, stato e importi usa i filtri dell’elenco.")).toBeInTheDocument();
  expect(screen.queryByText("Posa guaina")).not.toBeInTheDocument();
});

describe("Coerenza fra stato, arretrato e giorno",()=>{
  it("uscendo da Da approvare non resta un arretrato implicito",()=>{
    apri("?tab=rapportini&rap_cantiere=o2&rap_stato=inviato&rap_arretrato=1");
    fireEvent.click(screen.getByRole("button",{name:"Togli filtro: Da approvare"}));
    expect(indirizzo()).not.toContain("rap_arretrato");
    expect(indirizzo()).toContain("rap_cantiere=o2");
    expect(screen.getByText("Doppione")).toBeInTheDocument();
  });
  it("il riepilogo del giorno non propone l'arretrato di un'altra giornata",()=>{
    apri("?tab=rapportini&rap_giorno=2026-09-02");
    const area=screen.getByRole("region",{name:"Riepilogo rapportini"});
    expect(within(area).queryByRole("button",{name:/Fermi da oltre/})).not.toBeInTheDocument();
  });
});

it("mostra 7,25 ore anche nella tabella e nel totale della pagina", () => {
  stato.righe = [riga({ id: "quarti", presenze: [{ employee_id: "a", nome: "Anna", ore: 7.25 }] })];
  apri("?tab=rapportini&rap_periodo=tutti", false);
  expect(screen.getByRole("table", { name: "Elenco rapportini" })).toHaveTextContent("7,25 h");
  expect(screen.getByRole("region", { name: "Riepilogo rapportini" })).toHaveTextContent("7,25 h");
});

describe("Controllo del periodo (28/12/2026)", () => {
  const riepilogo = () => within(screen.getByRole("region", { name: "Riepilogo rapportini" }));
  const menu = (nome: string) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "Enter", code: "Enter" });
    return screen.getAllByRole("option").map((o) => o.textContent);
  };

  it("«Da controllare» lascia nelle tendine chi ha ancora qualcosa in attesa, col numero", () => {
    apri("?tab=rapportini");
    expect(menu("Cantiere")).toEqual(["Cantieri", "Rossi · ORD-1", "Verdi"]);
    cleanup();
    apri("?tab=rapportini");
    fireEvent.click(screen.getByRole("button", { name: "Da controllare (1)" }));
    expect(indirizzo()).toContain("rap_stato=inviato");
    expect(screen.queryByText("Posa guaina")).not.toBeInTheDocument();
    expect(menu("Cantiere")).toEqual(["Cantieri", "Verdi (1)"]);
  });

  it("l'avanzamento conta sempre anche gli approvati, e lascia fuori i rifiutati", () => {
    apri("?tab=rapportini&rap_stato=inviato");
    expect(riepilogo().getByRole("progressbar", { name: "1 di 2 approvati" })).toHaveAttribute("aria-valuenow", "50");
    expect(riepilogo().getByText("Cantieri completati: 1 di 2")).toBeInTheDocument();
  });

  it("senza niente da controllare non c'è un 100% finto", () => {
    stato.righe = [riga({ id: "r3", stato: "rifiutato" })];
    apri("?tab=rapportini");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("finito un cantiere propone il prossimo", () => {
    apri("?tab=rapportini&rap_stato=inviato&rap_cantiere=o1");
    expect(screen.getByText("Cantiere completato. Approvati: 1 di 1.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Passa a Verdi (1)" }));
    expect(indirizzo()).toContain("rap_cantiere=o2");
    expect(screen.getByText("Getto soletta")).toBeInTheDocument();
  });

  it("filtra per committente, e un cantiere di un altro committente non resta appeso", () => {
    apri("?tab=rapportini&rap_cantiere=o1");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Committente" }), { key: "Enter", code: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Verdi" }));
    expect(indirizzo()).toContain("rap_committente=nome%3AVerdi");
    expect(indirizzo()).not.toContain("rap_cantiere");
    expect(screen.queryByText("Posa guaina")).not.toBeInTheDocument();
  });

  it("«Da ricontrollare» è una parte di «Da controllare», e «Controllati» non la conta", () => {
    stato.righe = [riga({ id: "r1", descrizione_lavori: "Cambiato dopo", da_ricontrollare: { da: "Mara Lodi", il: "2026-09-04T08:00:00Z" } }), riga({ id: "r2", stato: "inviato", descrizione_lavori: "Mai visto" }), riga({ id: "r4", descrizione_lavori: "A posto" })];
    apri("?tab=rapportini");
    for (const nome of ["Tutti (3)", "Da controllare (2)", "Da ricontrollare (1)", "Controllati (1)"]) expect(screen.getByRole("button", { name: nome })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Da ricontrollare (1)" }));
    expect(indirizzo()).toContain("rap_stato=ricontrollo");
    expect(screen.getByText("Cambiato dopo")).toBeInTheDocument();
    expect(screen.queryByText("Mai visto")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Controllati (1)" }));
    expect(screen.getByText("A posto")).toBeInTheDocument();
    expect(screen.queryByText("Cambiato dopo")).not.toBeInTheDocument();
  });

  it("l'avanzamento mostra solo gli approvati, e di nuovo tutti", () => {
    apri("?tab=rapportini");
    const barra = () => riepilogo().getByRole("button", { name: /1 di 2 approvati/ });
    fireEvent.click(barra());
    expect(indirizzo()).toContain("rap_stato=approvato");
    fireEvent.click(barra());
    expect(indirizzo()).not.toContain("rap_stato");
  });

  it("approvato e poi corretto da un altro torna da guardare, ma resta approvato", () => {
    stato.ruolo = "company_admin";
    stato.righe = [riga({ id: "r1", approvato_at: "2026-09-03T08:00:00Z", approvatore: "Ugo Neri", da_ricontrollare: { da: "Mara Lodi", il: "2026-09-04T08:00:00Z" } })];
    apri("?tab=rapportini&rap_stato=inviato");
    expect(within(screen.getByRole("table")).getByText("Da ricontrollare")).toBeInTheDocument();
    expect(riepilogo().getByRole("progressbar", { name: "0 di 1 approvati" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Seleziona il rapportino/ }), "in blocco non si ricontrolla").not.toBeInTheDocument();
    cleanup();
    apri("?tab=rapportini&rap_id=r1");
    expect(screen.getByText(/Approvato da Ugo Neri/)).toBeInTheDocument();
    expect(screen.getByText(/Corretto da Mara Lodi dopo l'approvazione/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ricontrollato" })).toBeInTheDocument();
  });

  describe("più rapportini insieme", () => {
    beforeEach(() => {
      stato.ruolo = "company_admin";
      stato.righe = Array.from({ length: 60 }, (_, i) => riga({ id: `m${i}`, order_id: i % 2 ? "o1" : "o2", stato: "inviato", user_id: "operaio" }));
      stato.approva.mockReset().mockImplementation(async (_c: unknown, [r]: { id: string }[]) => [r.id === "m1" ? { id: "m1", esito: "saltato", motivo: "Rete assente" } : { id: r.id, esito: "approvato" }]);
    });

    it("la casella in testa sceglie solo la pagina; tutti i filtrati con un clic in più", () => {
      apri("?tab=rapportini");
      fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona i rapportini da approvare di questa pagina" }));
      expect(screen.getByRole("button", { name: "Approva 50 rapportini" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Scegli tutti (60)" }));
      expect(screen.getByRole("button", { name: "Approva 60 rapportini" })).toBeInTheDocument();
    });

    it("prima chiede col numero, poi approva solo gli scelti e dice chi è rimasto e perché", async () => {
      apri("?tab=rapportini");
      const caselle = screen.getAllByRole("checkbox", { name: /Seleziona il rapportino/ });
      fireEvent.click(caselle[0]); fireEvent.click(caselle[1]);
      fireEvent.click(screen.getByRole("button", { name: "Approva 2 rapportini" }));
      expect(screen.getByText("Rapportini da approvare: 2 · Cantieri: 2")).toBeInTheDocument();
      expect(stato.approva).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Sì, approva" }));
      expect(await screen.findByText("1 approvati")).toBeInTheDocument();
      expect(stato.approva).toHaveBeenCalledTimes(2);
      expect(within(screen.getByRole("list", { name: "Rapportini lasciati in attesa" })).getByText("Rete assente")).toBeInTheDocument();
    });
  });
});

describe("Arretrati di tutti i mesi (29/12/2026)", () => {
  const OGGI = "2026-09-30";
  const tre = () => [
    arretrato("v1", { data: "2025-12-20", orderId: "o2", cantiere: "Como", committente: { chiave: "k2", nome: "Beta" } }, OGGI),
    arretrato("v2", { data: "2026-06-10", inseritoIl: "2026-08-15T10:00:00Z" }, OGGI),
    arretrato("v3", { data: "2026-08-20", motivo: "ricontrollo", correttoDa: "Mara Lodi" }, OGGI),
  ];
  const tabella = () => within(screen.getByRole("table", { name: "Arretrati" }));
  const righe = () => tabella().getAllByRole("row").slice(1);
  beforeEach(() => { stato.ruolo = "company_admin"; stato.voci = tre(); });

  it("l'avviso c'è anche guardando il mese in corso; un clic apre tutti gli anni, e spegnendo si torna al periodo di prima", () => {
    apri("?tab=rapportini&rap_mese=2026-08&rap_cantiere=o1");
    const avviso = within(screen.getByRole("region", { name: "Arretrati" }));
    expect(avviso.getByText("Hai 3 arretrati dei mesi precedenti.")).toBeInTheDocument();
    expect(avviso.getByText(/Mesi: 3 · Cantieri: 2 · Committenti: 2 · Il più vecchio: 284 giorni/)).toBeInTheDocument();
    expect(avviso.getByText("Priorità molto alta")).toBeInTheDocument();
    const prima = indirizzo();
    fireEvent.click(avviso.getByRole("button", { name: "Visualizza arretrati" }));
    expect(righe()).toHaveLength(3);
    expect(righe()[0]).toHaveTextContent("20/12/2025");
    expect(screen.getByText(/il periodo scelto prima non conta qui/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Arretrati 3" }));
    expect(indirizzo()).toBe(prima);
  });

  it("l'avviso ridotto resta ridotto finché non arriva un arretrato nuovo, e a zero sparisce", () => {
    apri("?tab=rapportini");
    fireEvent.click(screen.getByRole("button", { name: "Riduci l'avviso" }));
    expect(screen.queryByRole("button", { name: "Visualizza arretrati" })).not.toBeInTheDocument();
    cleanup(); apri("?tab=rapportini");
    expect(screen.queryByRole("button", { name: "Visualizza arretrati" })).not.toBeInTheDocument();
    cleanup(); stato.voci = [...tre(), arretrato("v4", { data: "2026-07-01", inseritoIl: "2026-09-29T10:00:00Z" }, OGGI)]; apri("?tab=rapportini");
    expect(screen.getByRole("button", { name: "Visualizza arretrati" })).toBeInTheDocument();
    cleanup(); stato.voci = []; apri("?tab=rapportini");
    expect(screen.queryByRole("region", { name: "Arretrati" })).not.toBeInTheDocument();
  });

  it("gli indicatori filtrano, i ritardi si leggono, «Azzera filtri» rimette tutto", () => {
    apri("?tab=rapportini&rap_ambito=arretrati");
    expect(tabella().getByText("Inserito in ritardo · 66 giorni")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Oltre 30 giorni 3" }));
    expect(indirizzo()).toContain("arr_eta=oltre-30");
    fireEvent.click(screen.getByRole("button", { name: "Più dettagli" }));
    fireEvent.click(screen.getByRole("button", { name: /Inseriti in ritardo/ }));
    expect(righe()).toHaveLength(1);
    expect(screen.getByText(/1 arretrati su 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(righe()).toHaveLength(3);
  });

  it("per committente: i gruppi si aprono, e chi non ha più niente non c'è", () => {
    apri("?tab=rapportini&rap_ambito=arretrati&arr_gruppo=committente");
    expect(screen.queryByRole("table", { name: "Arretrati" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Beta 1/ }));
    expect(righe()).toHaveLength(1);
    cleanup(); stato.voci = tre().slice(1); apri("?tab=rapportini&rap_ambito=arretrati&arr_gruppo=committente");
    expect(screen.queryByRole("button", { name: /^Beta/ })).not.toBeInTheDocument();
  });

  it("in blocco si scelgono solo i mai controllati, e solo quelli che si vedono coi filtri", () => {
    apri("?tab=rapportini&rap_ambito=arretrati");
    fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona quelli mostrati" }));
    expect(screen.getByRole("button", { name: "Approva 2 rapportini" })).toBeInTheDocument();
  });

  it("il giro guidato parte dal più vecchio, salta senza segnare niente e torna all'elenco", () => {
    stato.uno = riga({ id: "x", stato: "inviato", user_id: "operaio" });
    apri("?tab=rapportini");
    fireEvent.click(screen.getByRole("button", { name: "Inizia controllo" }));
    expect(screen.getByText("Controllo di v1")).toBeInTheDocument();
    cleanup();
    apri("?tab=rapportini&rap_ambito=arretrati");
    fireEvent.click(screen.getByRole("button", { name: "Controlla: Monza, 10/06/2026" }));
    expect(indirizzo()).toContain("rap_id=v2");
    expect(screen.getByText("Controllo di v2")).toBeInTheDocument();
  });

  it("chi non può approvare vede e filtra, ma non ha caselle né giro", () => {
    stato.ruolo = undefined;
    apri("?tab=rapportini");
    expect(screen.queryByRole("button", { name: "Inizia controllo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Visualizza arretrati" }));
    expect(screen.queryByRole("button", { name: "Inizia controllo arretrati" })).not.toBeInTheDocument();
    expect(tabella().queryAllByRole("checkbox", { name: /^Seleziona:/ })).toHaveLength(0);
    expect(tabella().getAllByRole("button", { name: /^Controlla:/ })[0]).toHaveTextContent("Apri");
  });

  it("nessun arretrato e lettura fallita sono due cose diverse", () => {
    stato.voci = []; apri("?tab=rapportini&rap_ambito=arretrati");
    expect(screen.getByText("Nessun arretrato: i mesi precedenti sono tutti controllati.")).toBeInTheDocument();
    cleanup(); stato.voci = undefined; stato.erroreArretrati = true; apri("?tab=rapportini&rap_ambito=arretrati");
    expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a leggere gli arretrati.");
  });

  it("riepilogo mensile: il mese vuoto non è completato, un mese con residui apre i suoi arretrati", () => {
    stato.conteggi = [
      { chiave: "2026-08", totali: 262, controllati: 261, da_controllare: 1, da_ricontrollare: 1, riaperto: true },
      { chiave: "2026-07", totali: 10, controllati: 10, da_controllare: 0, da_ricontrollare: 0, riaperto: false },
    ];
    apri("?tab=rapportini");
    fireEvent.click(screen.getByRole("button", { name: "Riepilogo mensile" }));
    const mesi = within(screen.getByRole("table", { name: "Riepilogo mensile" }));
    const rigaDi = (mese: string) => mesi.getByText(mese).closest("tr")!;
    expect(rigaDi("Agosto 2026")).toHaveTextContent("99,6%");
    expect(rigaDi("Agosto 2026")).toHaveTextContent("Da rivedere di nuovo");
    expect(within(rigaDi("Luglio 2026")).getByLabelText("Completato")).toBeInTheDocument();
    expect(rigaDi("Giugno 2026")).toHaveTextContent("Nessun documento");
    fireEvent.click(mesi.getByRole("button", { name: "Agosto 2026" }));
    expect(indirizzo()).toContain("rap_ambito=arretrati");
    expect(indirizzo()).toContain("arr_periodo=m%3A2026-08");
    expect(righe()).toHaveLength(1);
  });
});

it("il pannello risorse filtra le persone, azzera la ricerca al cambio categoria e si richiude", async () => {
  apri();
  const titolo = screen.getByText("Persone, ditte, mezzi e quantità");
  const pannello = within(titolo.closest("details")!);
  fireEvent.click(titolo);
  const cerca = await pannello.findByRole("searchbox", { name: "Cerca risorsa" });
  expect(pannello.getByText("Anna Blu")).toBeVisible();
  fireEvent.change(cerca, { target: { value: "bruno" } });
  expect(pannello.queryByText("Anna Blu")).toBeNull();
  expect(pannello.getByText("Bruno Neri")).toBeVisible();
  fireEvent.click(pannello.getByRole("button", { name: "Ditte" }));
  expect(cerca).toHaveValue("");
  expect(pannello.getByRole("button", { name: "Ditte" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(titolo);
  await waitFor(() => expect(pannello.queryByRole("searchbox", { hidden: true })).toBeNull());
});
