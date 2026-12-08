import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { useRegiaOperativa } from "@/hooks/useRegiaOperativa";
import CompanyDashboard from "@/pages/azienda/CompanyDashboard";

const mocks = vi.hoisted(() => ({
  regia: vi.fn(),
  prontezza: vi.fn(),
  permissions: {
    isAdmin: false,
    canEditOrders: true,
    solaLettura: false,
    canViewCruscotto: true,
    canEditPreventivi: true,
    canEditCustomers: true,
    canViewOrders: true,
    isLoading: false,
  },
  mutate: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    effectiveCompany: { id: "company", name: "Impresa di prova" },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => mocks.permissions,
}));
vi.mock("@/hooks/useSubscriptionLimits", () => ({
  useSubscriptionLimits: () => ({
    isLoading: false,
    currentPlan: {},
    isModuleEnabled: () => true,
  }),
}));
vi.mock("@/hooks/useProntezzaOperativa", () => ({
  useProntezzaOperativa: (args: unknown) => { mocks.prontezza(args); return ({ byOrder: {}, orderIdsConfermati: [] as unknown[], ordiniConfermati: {}, isPending: false, error: null as Error | null, refetch: vi.fn() }); },
}));
vi.mock("@/hooks/useRegiaOperativa", () => ({
  GIORNI_AGENDA: 14,
  useRegiaOperativa: mocks.regia,
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/components/dashboard/DashboardSelectorBar", () => ({
  DashboardSelectorBar: () => <button>Seleziona dashboard</button>,
}));
vi.mock("@/components/onboarding/OnboardingChecklist", () => ({
  OnboardingChecklist: (): null => null,
}));
vi.mock("@/hooks/useAzioniRegia", () => ({
  useAzioniRegia: () => ({
    spostaArrivo: { isPending: false, mutate: mocks.mutate },
    spostaFineLavori: { isPending: false, mutate: mocks.mutate },
    segnaFinita: { isPending: false, mutate: mocks.mutate },
  }),
}));

function dati(): ReturnType<typeof useRegiaOperativa> {
  return {
    isLoading: false,
    error: null,
    fonti: Object.fromEntries(["agenda", "ticket", "merce", "commesse", "approvazioni", "documenti", "dettagli"].map(name => [name, { status: "ready", updatedAt: new Date("2026-10-26T10:00:00").getTime() }])) as ReturnType<typeof useRegiaOperativa>["fonti"],
    fontiAgenda: { lavoro: { status: "ready", updatedAt: null }, merce: { status: "ready", updatedAt: null }, appuntamento: { status: "ready", updatedAt: null } },
    aggiornaFonte: vi.fn(),
    documentiDaConfermare: 0,
    agenda: [
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `lavoro-${i}`,
        tipo: "lavoro" as const,
        giorno: "2026-10-26",
        cosa: "Inizio lavori",
        riferimento: `LAVORO-${i}`,
        cliente: `Cliente ${i}`,
        orderId: `order-${i}`,
      })),
      {
        id: "app",
        tipo: "appuntamento" as const,
        giorno: "2026-10-27",
        cosa: "Appuntamento",
        riferimento: "Incontro tecnico",
        cliente: "Cliente appuntamento",
        orderId: null,
      },
      {
        id: "merce",
        tipo: "merce" as const,
        giorno: "2026-10-28",
        cosa: "Consegna",
        riferimento: "Materiali del bagno",
        cliente: null,
        orderId: null,
      },
    ],
    numeri: { lavori: 9, merce: 1, appuntamenti: 1, ticket: 0 },
    daApprovare: 0,
    cantieriInRitardo: 1,
    merceInRitardo: { totale: 0, voci: [] },
    daSeguire: [
      {
        id: "order-0",
        codice: "LAVORO-0",
        cliente: "Cliente 0",
        fase: "Lavori",
        ritardo: 2,
        prossima: null,
        scadenza: "2026-10-24",
      },
    ],
    faseFinale: { id: "finale", nome: "Conclusa" },
  };
}

function apri() {
  render(
    <MemoryRouter>
      <CompanyDashboard />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.setSystemTime(new Date("2026-10-26T10:00:00"));
  mocks.permissions.solaLettura = false;
  mocks.permissions.isAdmin = false;
  mocks.permissions.isLoading = false;
  mocks.regia.mockReturnValue(dati());
});

describe("panoramica operativa azienda", () => {
  it("offre una sola intestazione e mantiene gli ingressi alle aree operative", () => {
    apri();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Calendario" })).toHaveAttribute(
      "href",
      "/azienda/calendario",
    );
    expect(screen.getByRole("button", { name: "Crea" })).toBeEnabled();
    expect(
      screen.getByRole("region", { name: "Commesse da seguire" }),
    ).toBeInTheDocument();
  });

  it("filtra l'intera agenda, trovando anche eventi oltre le prime quattro righe", () => {
    apri();
    expect(screen.queryByText(/Incontro tecnico/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Appuntamenti" }));
    expect(
      screen.getByRole("button", { name: "Appuntamenti" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Incontro tecnico/)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Inizio lavori/ }),
    ).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("espande la lista e ripristina il limite quando cambia il filtro", () => {
    apri();
    expect(screen.getByText("4 di 9 eventi")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(4);
    fireEvent.click(
      screen.getByRole("button", { name: "Mostra altri eventi" }),
    );
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(
      9,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cantieri" }));
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(4);
  });

  it("conserva la sola lettura sulle azioni dirette delle commesse", () => {
    mocks.permissions.solaLettura = true;
    apri();
    expect(
      screen.queryByRole("button", { name: "Sposta la fine lavori" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Segna finita" }),
    ).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole("region", { name: "Commesse da seguire" }),
      ).getByRole("link", { name: /LAVORO-0/ }),
    ).toHaveAttribute("href", "/azienda/ordini/order-0");
  });

  it("tra le cose da sbloccare conta i documenti letti dalle email che aspettano una conferma", () => {
    mocks.regia.mockReturnValue({ ...dati(), documentiDaConfermare: 3 });
    apri();
    const link = screen.getByRole("link", { name: /3 documenti dalle email da confermare/ });
    expect(link).toHaveAttribute("href", "/azienda/email/documenti");
    expect(link).toHaveTextContent("Fatture e bolle lette dagli allegati");
  });

  it("un documento solo si dice al singolare, e a zero l'area non c'è", () => {
    mocks.regia.mockReturnValue({ ...dati(), documentiDaConfermare: 1 });
    apri();
    expect(screen.getByRole("link", { name: /^1 documento dalle email da confermare/ })).toBeInTheDocument();
    cleanup();
    mocks.regia.mockReturnValue({ ...dati(), documentiDaConfermare: 0 });
    apri();
    expect(screen.queryByText(/dalle email da confermare/)).not.toBeInTheDocument();
  });

  it("distingue un errore di caricamento dall'assenza di eventi", () => {
    mocks.regia.mockReturnValue({
      ...dati(),
      error: new Error("offline"),
      fonti: { ...dati().fonti, agenda: { status: "error", updatedAt: null } },
      agenda: [],
    });
    apri();
    expect(screen.getByText("Non riesco a caricare una parte della regia. Riprova con il tasto aggiorna.")).toHaveAttribute("role", "alert");
    expect(
      screen.getByRole("button", { name: "Aggiorna" }),
    ).toBeInTheDocument();
  });
});

it("la sola lettura prevale anche per un amministratore nella regia operativa", () => {
  mocks.permissions.isAdmin = true;
  mocks.permissions.solaLettura = true;
  apri();
  expect(screen.queryByRole("button", { name: "Sposta la fine lavori" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Segna finita" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cantieri" })).toBeEnabled();
});


describe("regia leggibile e fonti verificabili", () => {
  it("riduce i comandi di creazione a un solo menu, mantenendo la destinazione canonica", async () => {
    apri();
    const crea = screen.getByRole("button", { name: "Crea" });
    expect(screen.queryByRole("menuitem", { name: "Nuovo preventivo" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    fireEvent.keyDown(crea, { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Nuovo preventivo" })).toHaveAttribute("href", "/azienda/marketing/preventivi/nuovo");
  });

  it("mette le priorità prima del programma e non carica il grafico finché non viene aperto", () => {
    apri();
    const priorities = screen.getByRole("region", { name: "Da fare adesso" });
    const agenda = screen.getByRole("region", { name: "Agenda operativa" });
    expect(priorities.compareDocumentPosition(agenda) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Carico dei prossimi 7 giorni" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("img", { name: /carico/i })).not.toBeInTheDocument();
  });

  it("filtra oggi e domani sulla stessa agenda completa senza richiamare azioni", () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Domani" }));
    expect(screen.getByText(/Incontro tecnico/)).toBeInTheDocument();
    expect(screen.queryByText(/LAVORO-1/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Domani" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Oggi" }));
    expect(screen.queryByText(/Incontro tecnico/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(4);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("su fonti fallite nasconde contatori e righe vecchie senza presentare un falso vuoto", () => {
    const data = dati();
    mocks.regia.mockReturnValue({ ...data, fonti: Object.fromEntries(Object.keys(data.fonti).map(name => [name, { status: "error", updatedAt: null as number | null }])), fontiAgenda: { lavoro: { status: "error", updatedAt: null }, merce: { status: "error", updatedAt: null }, appuntamento: { status: "error", updatedAt: null } } });
    apri();
    expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a caricare");
    expect(screen.queryByText("Niente in programma")).not.toBeInTheDocument();
    expect(screen.queryByText("Niente di fermo.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /LAVORO-0/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Carico dei prossimi 7 giorni" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Riepilogo operativo" })).getAllByText("—")).toHaveLength(4);
    const agenda = screen.getByRole("region", { name: "Agenda operativa" });
    fireEvent.click(within(agenda).getByRole("button", { name: "Riprova" }));
    expect(data.aggiornaFonte).toHaveBeenCalledWith("agenda");
  });

  it("non espone eventi di una categoria negata quando il resto dell'agenda è disponibile", () => {
    const data = dati();
    mocks.regia.mockReturnValue({ ...data, fonti: { ...data.fonti, agenda: { status: "partial", updatedAt: Date.now() } }, fontiAgenda: { ...data.fontiAgenda, merce: { status: "denied", updatedAt: null } } });
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Consegne" }));
    expect(screen.queryByText(/Materiali del bagno/)).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Agenda operativa" })).getByText("Informazioni non accessibili con questo profilo")).toBeInTheDocument();
    expect(screen.queryByText("Nessun evento di questo tipo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Carico dei prossimi 7 giorni" })).not.toBeInTheDocument();
  });

  it("carica ogni sezione indipendentemente e non blocca le priorità già verificate", () => {
    const data = dati();
    mocks.regia.mockReturnValue({ ...data, fonti: { ...data.fonti, agenda: { status: "loading", updatedAt: null } }, fontiAgenda: { lavoro: { status: "loading", updatedAt: null }, merce: { status: "loading", updatedAt: null }, appuntamento: { status: "loading", updatedAt: null } }, isLoading: true });
    apri();
    expect(screen.getByRole("link", { name: /1 cantiere oltre la fine lavori/ })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Agenda operativa" })).getByRole("status")).toHaveTextContent("Verifica dei dati");
  });

  it("rende esplicita la differenza tra zero misurato e informazione non accessibile", () => {
    const data = dati();
    mocks.regia.mockReturnValue({ ...data, agenda: [], daSeguire: [], cantieriInRitardo: 0, numeri: { lavori: 0, merce: 0, appuntamenti: 0, ticket: 0 } });
    apri();
    expect(screen.getByText("Niente in programma")).toBeInTheDocument();
    expect(screen.getByText("Nessuna attenzione segnalata nelle fonti consultate")).toBeInTheDocument();
    expect(screen.getByText("Verifica i singoli cantieri prima di avviare i lavori.")).toBeInTheDocument();
    cleanup();
    mocks.regia.mockReturnValue({ ...data, agenda: [], daSeguire: [], cantieriInRitardo: 0, fonti: { ...data.fonti, merce: { status: "denied", updatedAt: null } } });
    apri();
    expect(screen.queryByText("Nessuna attenzione segnalata nelle fonti consultate")).not.toBeInTheDocument();
    expect(screen.getByText("Panoramica da completare")).toBeInTheDocument();
  });

  it("toglie anche il menu Crea e le scritture ODA in sola lettura", () => {
    mocks.permissions.solaLettura = true;
    const data = dati();
    mocks.regia.mockReturnValue({ ...data, merceInRitardo: { totale: 1, voci: [{ id: "oda", oda_number: "ODA1", expected_delivery_date: "2026-10-25", suppliers: { name: "Fornitore sintetico" } }] } });
    apri();
    expect(screen.queryByRole("button", { name: "Crea" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sposta l’arrivo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sposta l'arrivo" })).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
});


it("attende i permessi correnti prima di proporre una scrittura", () => {
  mocks.permissions.isLoading = true;
  apri();
  expect(screen.queryByRole("button", { name: "Crea" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Sposta la fine lavori" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Segna finita" })).not.toBeInTheDocument();
});


it("non dichiara assenti le commesse quando la lettura è soltanto parziale", () => {
  const data = dati();
  mocks.regia.mockReturnValue({ ...data, daSeguire: [], fonti: { ...data.fonti, commesse: { status: "partial", updatedAt: Date.now() }, dettagli: { status: "error", updatedAt: null } } });
  apri();
  const area = screen.getByRole("region", { name: "Commesse da seguire" });
  expect(within(area).queryByText("Nessuna commessa aperta con lavori in programma.")).not.toBeInTheDocument();
  expect(within(area).getByText("Nessuna commessa nelle informazioni verificate")).toBeInTheDocument();
  expect(within(area).getByText("Vista parziale: alcune informazioni non sono disponibili")).toBeInTheDocument();
});


it("non riutilizza le etichette della regia se la verifica corrente delle commesse non le conferma", () => {
  apri();
  const panel = screen.getByRole("region", { name: "Prontezza operativa" });
  expect(within(panel).queryByText("LAVORO-0")).not.toBeInTheDocument();
  expect(within(panel).getByRole("alert")).toHaveTextContent("Nessun cantiere viene considerato pronto");
});


it("valuta la prontezza sulla giornata di Roma anche con browser UTC", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-03T23:30:00Z"));
  try {
    apri();
    expect(mocks.prontezza).toHaveBeenLastCalledWith(expect.objectContaining({ giorno: "2026-12-04" }));
  } finally { vi.useRealTimers(); }
});
