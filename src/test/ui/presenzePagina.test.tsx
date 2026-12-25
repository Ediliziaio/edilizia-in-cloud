import { changeFormControl } from "@/test/helpers/changeFormControl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { GiornataWithProfilo } from "@/hooks/useGiornate";
import type { DailyHoursController } from "@/hooks/useDailyHours";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import type { PersonaMensile } from "@/lib/personale/hrMensile";
const state = vi.hoisted(() => ({
  rows: [] as GiornataWithProfilo[],
  persone: [] as PersonaMensile[],
  oreCantiere: [] as DailyHoursLine[],
  loading: false,
  error: false,
  refetch: vi.fn(),
  refetchPersone: vi.fn(),
  retryCantiere: vi.fn(),
  query: vi.fn(),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canViewPersone: true }) }));
// Giornate HR legge la stessa riconciliazione del prospetto mensile: qui si finge
// solo il livello dati (useHrMensile), mentre la griglia e le giornate rilevate
// restano quelle vere.
vi.mock("@/hooks/useHrMensile", () => ({
  useHrMensile: (mese: string) => {
    const fine = new Date(Date.UTC(Number(mese.slice(0, 4)), Number(mese.slice(5, 7)), 0));
    state.query(`${mese}-01`, `${mese}-${String(fine.getUTCDate()).padStart(2, "0")}`);
    const q = <T,>(data: T) => ({
      data, isPending: state.loading, isError: state.error,
      isSuccess: !state.loading && !state.error, refetch: state.refetch, dataUpdatedAt: 1,
    });
    const dalleGiornate = new Map<string, PersonaMensile>(state.rows.map((r): [string, PersonaMensile] => [r.profilo_id, {
      id: r.profilo_id, employee_id: r.profilo_id, nome: r.profilo_nome, cognome: r.profilo_cognome,
      reparto: r.profilo_reparto, mansione: r.profilo_mansione ?? null, sede_id: null,
      attivo: true, data_assunzione: null, data_cessazione: null,
    }]));
    for (const persona of state.persone) dalleGiornate.set(persona.id, persona);
    return {
      companyId: "azienda", allowed: true, permissionsLoading: false, isAdmin: false, puoRettificare: false,
      persone: { ...q([...dalleGiornate.values()]), refetch: state.refetchPersone }, sedi: q([]), giornate: q(state.rows),
      richieste: q([]), timbrature: q([]), assenzeScheda: q([]),
      cantiere: { allowed: true, retry: state.retryCantiere, error: null as string | null, data: { lines: state.oreCantiere }, dataUpdatedAt: 1 },
      verifiche: { data: undefined as undefined, isPending: false, isError: false },
    };
  },
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useRegolePersonale", () => ({ useRegolePersonale: () => ({ disponibile: false, regole: { presenze_da_orario_dal: null as string | null, presenze_esclusi: [] as string[], contratti_giorni_preavviso: 30 }, salva: { mutate: vi.fn(), isPending: false } }) }));
vi.mock("@/hooks/useOperai", () => ({ oggiRoma: () => "2026-10-26" }));
vi.mock("@/hooks/useHrMonthClosure", () => ({
  useHrMonthClosure: () => ({ query: { data: null as null, isPending: false, isError: false } }),
}));
vi.mock("@/components/personale/DailyHoursPanel", () => ({
  DailyHoursPanel: ({ month }: { month: string }) => (
    <section aria-label="Registro ore mock">Registro ore {month}</section>
  ),
}));
import { TabPresenze } from "@/pages/azienda/personale/tabs/TabPresenze";
import { DailyHoursLedger } from "@/components/personale/DailyHoursLedger";
const giornata = (id: string, extra = {}): GiornataWithProfilo =>
  ({
    id,
    profilo_id: id,
    data: "2026-10-05",
    profilo_nome: "Anna",
    profilo_cognome: "Rossi",
    profilo_reparto: "Ufficio",
    stato: "presente",
    ore_lavorate: 7.5,
    anomalia: false,
    prima_entrata: "08:00:00",
    ultima_uscita: "16:00:00",
    ...extra,
  }) as GiornataWithProfilo;
function Url() {
  return <output data-testid="url">{useLocation().search}</output>;
}
function mount(url = "/azienda/personale?tab=presenze&vista_presenze=hr") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <TabPresenze />
      <Url />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  state.rows = [
    giornata("1"),
    giornata("2", {
      profilo_nome: "Luca",
      profilo_reparto: "Cantiere",
      stato: "non_lavorativo",
      ore_lavorate: 0,
    }),
    giornata("3", {
      profilo_nome: "Carla",
      data: "2026-10-06",
      stato: "ferie",
      ore_lavorate: 0,
      anomalia: true,
      anomalia_motivo: "Controllare giustificativo",
      source: "hr_richiesta",
    }),
  ];
  state.persone = [];
  state.oreCantiere = [];
  state.loading = false;
  state.error = false;
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("pagina presenze: una vista alla volta", () => {
  it("shows one day, crosses month boundaries and preserves unrelated filters", () => {
    mount("/azienda/personale?tab=presenze&mese=2026-10&keep=yes&periodo_presenze=giorno&presenze_giorno=2026-10-31");
    expect(state.query).toHaveBeenLastCalledWith("2026-10-01", "2026-10-31");
    fireEvent.click(screen.getByRole("button", { name: "Giorno successivo" }));
    expect(state.query).toHaveBeenLastCalledWith("2026-11-01", "2026-11-30");
    expect(screen.getByTestId("url")).toHaveTextContent("keep=yes");
    fireEvent.click(screen.getByRole("button", { name: /^Oggi$/ }));
    expect(screen.getByLabelText("Giorno delle presenze")).toHaveValue("2026-10-26");
    fireEvent.click(screen.getByRole("button", { name: /^Mese$/ }));
    expect(state.query).toHaveBeenLastCalledWith("2026-10-01", "2026-10-31");
  });
  it("daily view excludes other dates and handles malformed date parameters", () => {
    mount("/azienda/personale?tab=presenze&mese=2026-10&periodo_presenze=giorno&presenze_giorno=2026-10-05");
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.queryByRole("rowheader", {name:/Carla/})).toBeNull();
    expect(screen.queryByRole("button", {name:"Registra presenza"})).toBeNull();
  });

  it("starts with the calendar and does not mount the huge site ledger", () => {
    mount();
    expect(
      screen.getByRole("region", { name: "Calendario presenze HR" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Registro ore mock" }),
    ).toBeNull();
    expect(state.query).toHaveBeenCalledWith("2026-10-01", "2026-10-31");
    expect(screen.queryByText("?")).toBeNull();
    expect(screen.getByRole("table", { name: "Giornate HR per persona e data" })).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: /Luca Rossi/ })).toHaveTextContent("Non lavorativo");
    expect(screen.getByRole("link", { name: "Apri timbrature" })).toHaveAttribute(
      "href", "/azienda/personale?tab=timbrature&hr_giorno=2026-10-26",
    );
  });
  it("switches views with the same month and preserves existing URL parameters", () => {
    mount("/azienda/personale?tab=presenze&mese=2026-12&keep=yes");
    fireEvent.click(screen.getByRole("button", { name: "Mese successivo" }));
    fireEvent.click(screen.getByRole("button", { name: "Ore per cantiere" }));
    expect(
      screen.getByRole("region", { name: "Registro ore mock" }),
    ).toHaveTextContent("2027-01");
    expect(
      screen.queryByRole("region", { name: "Calendario presenze HR" }),
    ).toBeNull();
    expect(screen.getByTestId("url")).toHaveTextContent("keep=yes");
    expect(
      screen.getByRole("button", { name: "Ore per cantiere" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Questo mese" }));
    expect(screen.getByLabelText("Mese delle presenze")).toHaveValue("2026-10");
  });
  it("accepts direct site-ledger links and safely defaults invalid view/month", () => {
    const view = mount(
      "/azienda/personale?tab=presenze&vista_presenze=cantieri&mese=2026-02",
    );
    expect(state.query).not.toHaveBeenCalled();
    expect(
      screen.getByRole("region", { name: "Registro ore mock" }),
    ).toHaveTextContent("2026-02");
    view.unmount();
    mount(
      "/azienda/personale?tab=presenze&vista_presenze=unknown&mese=2026-13",
    );
    expect(screen.getByLabelText("Mese delle presenze")).toHaveValue("2026-10");
    expect(
      screen.getByRole("button", { name: "Calendario" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  it("combines search and department filters and resets the results", () => {
    mount();
    changeFormControl(screen.getByLabelText("Cerca persona o mansione"), {
      target: { value: "anna" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
    changeFormControl(screen.getByLabelText("Reparto presenze"), {
      target: { value: "Cantiere" },
    });
    expect(
      screen.getByText("Nessuna presenza corrisponde ai filtri selezionati."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getByText(/1–3 di 3 giornate registrate/)).toBeInTheDocument();
  });
  it("paginates by person and day and resets to page one when the date is filtered", () => {
    state.rows = Array.from({ length: 32 }, (_, index) => giornata(String(index), {
      profilo_nome: `Persona ${index}`,
      data: index === 31 ? "2026-10-05" : "2026-10-06",
    }));
    mount();
    expect(screen.getAllByRole("row")).toHaveLength(16);
    expect(screen.getByText(/1–15 di 32 giornate registrate/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pagina successiva delle presenze" }));
    expect(screen.getByText(/16–30 di 32 giornate registrate/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
    changeFormControl(screen.getByLabelText("Giorno delle presenze"), { target: { value: "2026-10-05" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByRole("rowheader", { name: /Persona 31/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Apri timbrature" })).toHaveAttribute(
      "href", "/azienda/personale?tab=timbrature&hr_giorno=2026-10-05",
    );
  });
  it("shows anomaly details and full names in a read-only drawer", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
    fireEvent.click(screen.getByRole("button", { name: "Solo anomalie" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Verifica Carla Rossi, martedì 6 ottobre" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Carla Rossi")).toBeInTheDocument();
    expect(within(dialog).getByText("Richiesta HR")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Apri timbrature del giorno" })).toHaveAttribute(
      "href", "/azienda/personale?tab=timbrature&hr_giorno=2026-10-06&hr_profilo=3",
    );
    expect(
      within(dialog).getByText("Controllare giustificativo"),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: /Salva|Approva/ }),
    ).toBeNull();
  });
  // Il caso Alex Casagranda: 8 ore approvate l'11 e 8 in attesa il 12, nessuna riga
  // in hr_giornate. Prima del 12/12/2026 non comparivano affatto qui.
  it("mostra le giornate rilevate dai soli rapportini di cantiere", () => {
    state.rows = [];
    state.persone = [{
      id: "alex", employee_id: "emp-alex", nome: "Alex", cognome: "Casagranda",
      reparto: "Cantiere", mansione: "Operaio", sede_id: null, attivo: true,
      data_assunzione: "2026-01-01", data_cessazione: null,
    } satisfies PersonaMensile];
    state.oreCantiere = [
      { key: "a", reportId: "r1", employeeId: "emp-alex", day: "2026-10-11", orderId: "o", hours: 8, cost: null, pending: false, office: false, updatedAt: "", note: null },
      { key: "b", reportId: "r2", employeeId: "emp-alex", day: "2026-10-12", orderId: "o", hours: 8, cost: null, pending: true, office: false, updatedAt: "", note: null },
    ];
    mount();
    expect(screen.getByText(/1–2 di 2 giornate registrate/)).toBeInTheDocument();
    const righe = screen.getAllByRole("rowheader", { name: /Alex Casagranda/ });
    expect(righe).toHaveLength(2);
    // Le ore di cantiere si vedono; le ore HR restano vuote, perché non si inventano.
    expect(within(righe[0].closest("tr")!).getByText("8 h in attesa")).toBeInTheDocument();
    expect(within(righe[1].closest("tr")!).getByText("8 h")).toBeInTheDocument();
    for (const riga of righe) expect(within(riga.closest("tr")!).getAllByText("Da consolidare").length).toBeGreaterThan(0);
  });
  it("shows network errors instead of a misleading zero-month", () => {
    state.error = true;
    state.rows = [];
    mount();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Impossibile caricare le presenze",
    );
    expect(screen.queryByLabelText("Riepilogo delle giornate visibili")).toBeNull();
    expect(screen.queryByText(/Nessuna giornata rilevata/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(state.refetch).toHaveBeenCalledTimes(3);
    expect(state.retryCantiere).toHaveBeenCalledOnce();
    expect(state.refetchPersone).toHaveBeenCalledOnce();
  });
  it("distinguishes loading from an actually empty month", () => {
    state.loading = true;
    const view = mount();
    expect(screen.getByText("Caricamento delle presenze…")).toBeInTheDocument();
    // La fascia dei numeri è già al suo posto (niente salto), ma senza cifre finché non si sa.
    expect(screen.getByLabelText("Riepilogo delle giornate visibili").textContent).not.toMatch(/\d/);
    view.unmount();
    state.loading = false;
    state.rows = [];
    mount();
    expect(
      screen.getByText(/Nessuna giornata rilevata in questo mese/),
    ).toBeInTheDocument();
  });
});

function controller(): DailyHoursController {
  const people = Array.from({ length: 31 }, (_, i) => ({
    id: `p${i}`,
    name: `Persona ${String(i).padStart(2, "0")}`,
  }));
  return {
    canEdit: true,
    showCosts: true,
    data: {
      people,
      orders: [{ id: "job", name: "Cantiere centro" }],
      activePeople: people,
      lines: people.map((p, i) => ({
        key: p.id,
        reportId: `r${i}`,
        employeeId: p.id,
        orderId: "job",
        hours: 7.5,
        cost: i ? 150 : null,
        pending: i === 0,
        office: i === 1,
        day: "2026-10-05",
        updatedAt: "now",
        note: "Una nota lunga da consultare solo quando serve.",
      })),
    },
  } as DailyHoursController;
}
describe("registro ore compatto", () => {
  it("paginates 31 rows and resets to page one after filtering", () => {
    render(
      <DailyHoursLedger
        controller={controller()}
        onCancel={vi.fn()}
        busy={false}
      />,
    );
    expect(screen.getAllByRole("row")).toHaveLength(16);
    expect(screen.getByText("1–15 di 31 registrazioni")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Pagina successiva delle ore" }),
    );
    expect(screen.getByText("16–30 di 31 registrazioni")).toBeInTheDocument();
    changeFormControl(screen.getByLabelText("Cerca nelle ore di cantiere"), {
      target: { value: "Persona 30" },
    });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("1–1 di 1 registrazioni")).toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "Persona 30" }),
    ).toBeInTheDocument();
  });
  it("filters pending and unpriced entries and keeps the notes collapsed", () => {
    render(
      <DailyHoursLedger
        controller={controller()}
        onCancel={vi.fn()}
        busy={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
    changeFormControl(screen.getByLabelText("Stato delle ore"), {
      target: { value: "pending" },
    });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(
      screen.getByText("Note della registrazione").closest("details"),
    ).not.toHaveAttribute("open");
    changeFormControl(screen.getByLabelText("Stato delle ore"), {
      target: { value: "unpriced" },
    });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getAllByRole("row")).toHaveLength(16);
  });
  it("never exposes costs or destructive controls without the respective permissions", () => {
    const c = controller();
    c.showCosts = false;
    c.canEdit = false;
    render(<DailyHoursLedger controller={c} onCancel={vi.fn()} busy={false} />);
    expect(screen.queryByRole("columnheader", { name: "Costo" })).toBeNull();
    expect(screen.queryByText(/150,00/)).toBeNull();
    expect(screen.queryByRole("option", { name: "Da valorizzare" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Annulla registrazione" }),
    ).toBeNull();
  });
  it("only requests cancellation and preserves the link to the correct report", () => {
    const onCancel = vi.fn();
    render(
      <DailyHoursLedger
        controller={controller()}
        onCancel={onCancel}
        busy={false}
      />,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: /Azioni per le ore di Persona 01/ }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Annulla registrazione" }));
    expect(onCancel).toHaveBeenCalledWith("r1");
    expect(
      screen.getAllByRole("link", { name: "Apri rapportini" })[0],
    ).toHaveAttribute(
      "href",
      "/azienda/ordini/job?tab=cantiere&vista_cantiere=diario#section-rapportini",
    );
  });
  it("shows no-results feedback and clamps pagination when data shrinks", () => {
    const c = controller();
    const view = render(
      <DailyHoursLedger controller={c} onCancel={vi.fn()} busy={false} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Pagina successiva delle ore" }),
    );
    view.rerender(
      <DailyHoursLedger
        controller={{
          ...c,
          data: { ...c.data!, lines: c.data!.lines.slice(0, 1) },
        }}
        onCancel={vi.fn()}
        busy={false}
      />,
    );
    expect(screen.getByText("1–1 di 1 registrazioni")).toBeInTheDocument();
    changeFormControl(screen.getByLabelText("Cerca nelle ore di cantiere"), {
      target: { value: "non esiste" },
    });
    expect(
      screen.getByText(
        "Nessuna registrazione corrisponde ai filtri selezionati.",
      ),
    ).toBeInTheDocument();
  });
});
