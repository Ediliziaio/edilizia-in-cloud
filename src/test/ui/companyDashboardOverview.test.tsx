/**
 * Operativo (/azienda da computer). Rifatta il 23/12/2026 sullo stesso scheletro delle altre
 * dashboard: titolo, schede e aggiornamento li dà la cornice (`corniceCruscotti.test`), qui
 * restano quattro riquadri. Le regole sui dati sono quelle di prima: un dato non letto o non
 * accessibile non è mai uno zero, la sola lettura non scrive, la prontezza vale solo se confermata.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { useRegiaOperativa } from "@/hooks/useRegiaOperativa";
import CompanyDashboard from "@/pages/azienda/CompanyDashboard";

type Regia = ReturnType<typeof useRegiaOperativa>;
const mocks = vi.hoisted(() => ({
  regia: vi.fn(),
  prontezza: vi.fn(),
  esitoProntezza: {} as Record<string, unknown>,
  permissions: {
    isAdmin: false, canEditOrders: true, solaLettura: false, canViewCruscotto: true, canEditPreventivi: true,
    canEditCustomers: true, canViewOrders: true, isLoading: false,
  },
  mutate: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company", name: "Impresa di prova" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => mocks.permissions }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ isLoading: false, currentPlan: {}, isModuleEnabled: () => true }) }));
vi.mock("@/hooks/useBlocchiSalvati", async () => {
  const { blocchiStandard } = await import("@/lib/cruscotto/blocchi");
  const sempre = blocchiStandard("operativo");
  return { useBlocchiSalvati: () => sempre };
});
vi.mock("@/hooks/useProntezzaOperativa", () => ({
  useProntezzaOperativa: (args: unknown) => {
    mocks.prontezza(args);
    return { byOrder: {}, orderIdsConfermati: [] as string[], ordiniConfermati: {}, isPending: false, error: null as Error | null, refetch: vi.fn(), ...mocks.esitoProntezza };
  },
}));
vi.mock("@/hooks/useRegiaOperativa", () => ({ GIORNI_AGENDA: 14, useRegiaOperativa: mocks.regia }));
vi.mock("@/components/onboarding/OnboardingChecklist", () => ({ OnboardingChecklist: (): null => null }));
vi.mock("@/hooks/useAzioniRegia", () => ({
  useAzioniRegia: () => ({
    spostaArrivo: { isPending: false, mutate: mocks.mutate },
    spostaFineLavori: { isPending: false, mutate: mocks.mutate },
    segnaFinita: { isPending: false, mutate: mocks.mutate },
  }),
}));

const pronta = { status: "ready" as const, updatedAt: new Date("2026-10-26T10:00:00").getTime() };
const errore = { status: "error" as const, updatedAt: null as number | null };
const negata = { status: "denied" as const, updatedAt: null as number | null };
const inCorso = { status: "loading" as const, updatedAt: null as number | null };
const FONTI = ["agenda", "ticket", "merce", "commesse", "approvazioni", "documenti", "dettagli"];

function dati(altro: Partial<Regia> = {}): Regia {
  return {
    isLoading: false,
    error: null,
    fonti: Object.fromEntries(FONTI.map((nome) => [nome, pronta])) as Regia["fonti"],
    fontiAgenda: { lavoro: pronta, merce: pronta, appuntamento: pronta },
    aggiornaFonte: vi.fn(),
    documentiDaConfermare: 0,
    agenda: [
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `lavoro-${i}`, tipo: "lavoro" as const, giorno: "2026-10-26", cosa: "Inizio lavori",
        riferimento: `LAVORO-${i}`, cliente: `Cliente ${i}`, orderId: `order-${i}`,
      })),
      { id: "app", tipo: "appuntamento" as const, giorno: "2026-10-27", cosa: "Appuntamento", riferimento: "Incontro tecnico", cliente: "Cliente appuntamento", orderId: null },
      { id: "merce", tipo: "merce" as const, giorno: "2026-10-28", cosa: "Arrivo da Colorificio", fornitore: "Colorificio", riferimento: "Materiali del bagno", cliente: null, orderId: null },
    ],
    numeri: { lavori: 9, merce: 1, appuntamenti: 1, ticket: 0 },
    daApprovare: 0,
    cantieriInRitardo: 1,
    merceInRitardo: { totale: 0, voci: [] },
    daSeguire: [
      { id: "order-0", codice: "LAVORO-0", cliente: "Cliente 0", fase: "Lavori", ritardo: 2, prossima: null, scadenza: "2026-10-24" },
      { id: "order-1", codice: "LAVORO-1", cliente: "Cliente 1", fase: null, ritardo: null, prossima: "2026-10-27", scadenza: null },
    ],
    faseFinale: { id: "finale", nome: "Conclusa" },
    ...altro,
  };
}
const consegnaInRitardo = { totale: 1, voci: [{ id: "oda", oda_number: "ODA1", expected_delivery_date: "2026-10-25", suppliers: { name: "Fornitore sintetico" } }] };

const apri = (altro?: Partial<Regia>) => {
  if (altro) mocks.regia.mockReturnValue(dati(altro));
  render(<MemoryRouter><CompanyDashboard /></MemoryRouter>);
};
const riquadro = (nome: string) => screen.getByRole("region", { name: new RegExp(`^${nome}`) });
const numero = (nome: string) => within(riquadro("In sintesi")).getByText(nome).closest<HTMLElement>(".riquadro-numero")!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.setSystemTime(new Date("2026-10-26T10:00:00"));
  mocks.esitoProntezza = {};
  Object.assign(mocks.permissions, { solaLettura: false, isAdmin: false, isLoading: false });
  mocks.regia.mockReturnValue(dati());
});

describe("Operativo: quattro riquadri, senza una testata sua", () => {
  it("i numeri, le cose da fare, il programma e le commesse; il titolo resta alla cornice", () => {
    apri();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    for (const nome of ["In sintesi", "Da fare adesso", "Il programma", "Commesse da seguire"]) expect(riquadro(nome)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Calendario" })).toHaveAttribute("href", "/azienda/calendario");
    expect(riquadro("Da fare adesso").compareDocumentPosition(riquadro("Il programma")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("ogni numero dice a quando si riferisce", () => {
    apri();
    expect(numero("Lavori in programma")).toHaveTextContent(/9.*prossimi 7 giorni/);
    expect(numero("Consegne in arrivo")).toHaveTextContent(/1.*prossimi 7 giorni/);
    expect(numero("Appuntamenti")).toHaveTextContent(/1.*prossimi 7 giorni/);
    expect(numero("Cantieri in ritardo")).toHaveTextContent(/1.*oltre la fine lavori/);
  });
});

describe("Operativo: il programma", () => {
  it("mostra i primi eventi, gli altri a richiesta", () => {
    apri();
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti (11)" }));
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(9);
    expect(within(riquadro("Il programma")).getByText(/Incontro tecnico/)).toBeInTheDocument();
  });

  it("filtra per tipo su tutta l'agenda, e il limite riparte", () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti (11)" }));
    fireEvent.click(screen.getByRole("button", { name: "Cantieri" }));
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Appuntamenti" }));
    expect(screen.getByRole("button", { name: "Appuntamenti" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Incontro tecnico/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Inizio lavori/ })).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("scegliendo un giorno mostra solo quello, e un secondo clic torna alla settimana", () => {
    apri();
    const domani = screen.getByRole("button", { name: /27 ottobre: 1 impegno$/ });
    fireEvent.click(domani);
    expect(domani).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Incontro tecnico/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Inizio lavori/ })).not.toBeInTheDocument();
    fireEvent.click(domani);
    expect(screen.getAllByRole("link", { name: /Inizio lavori/ })).toHaveLength(6);
  });

  it("un cantiere aperto conta anche nei giorni dopo, con la sua fine", () => {
    apri({ agenda: [{ id: "lavoro-x", tipo: "lavoro", giorno: "2026-10-26", fino: "2026-10-28", iniziato: true, cosa: "Lavori in corso", riferimento: "TETTO", cliente: "Rossi", orderId: "x" }] });
    for (const g of [26, 27, 28]) expect(screen.getByRole("button", { name: new RegExp(`${g} ottobre: 1 impegno$`) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /29 ottobre: libero$/ })).toBeInTheDocument();
    expect(within(riquadro("Il programma")).getByRole("link", { name: /TETTO/ })).toHaveTextContent(/fino al 28 ott/);
  });

  it("la settimana dopo si apre dalla freccia", () => {
    apri({ agenda: [{ id: "app", tipo: "appuntamento", giorno: "2026-11-03", cosa: "Appuntamento", riferimento: "Collaudo caldaia", cliente: null, orderId: null }] });
    expect(screen.getByText("Niente in programma in questi giorni.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Settimana dopo" }));
    expect(screen.getByText(/Collaudo caldaia/)).toBeInTheDocument();
  });
});

describe("Operativo: le cose da fare", () => {
  it("conta i documenti letti dalle email che aspettano una conferma, anche al singolare", () => {
    apri({ documentiDaConfermare: 3 });
    const riga = screen.getByRole("link", { name: /3 documenti dalle email da confermare/ });
    expect(riga).toHaveAttribute("href", "/azienda/email/documenti");
    expect(riga).toHaveTextContent("Fatture e bolle lette dagli allegati");
    cleanup();
    apri({ documentiDaConfermare: 1 });
    expect(screen.getByRole("link", { name: /^1 documento dalle email da confermare/ })).toBeInTheDocument();
    cleanup();
    apri({ documentiDaConfermare: 0 });
    expect(screen.queryByText(/dalle email da confermare/)).not.toBeInTheDocument();
  });

  it("gli ordini in ritardo hanno la loro riga, con la data da spostare per chi può", () => {
    apri({ merceInRitardo: consegnaInRitardo });
    const area = within(riquadro("Da fare adesso"));
    expect(area.getByRole("link", { name: /Fornitore sintetico/ })).toHaveAttribute("href", "/azienda/ordini-acquisto/oda");
    expect(area.getByRole("button", { name: "Sposta l'arrivo" })).toBeEnabled();
  });

  it("dice che è tutto a posto solo quando ha letto tutto", () => {
    const niente = { agenda: [] as Regia["agenda"], daSeguire: [] as Regia["daSeguire"], cantieriInRitardo: 0, numeri: { lavori: 0, merce: 0, appuntamenti: 0, ticket: 0 } };
    apri(niente);
    expect(screen.getByText("Niente da sistemare adesso.")).toBeInTheDocument();
    cleanup();
    apri({ ...niente, fonti: { ...dati().fonti, merce: errore } });
    expect(screen.queryByText("Niente da sistemare adesso.")).not.toBeInTheDocument();
    cleanup();
    apri({ ...niente, fonti: { ...dati().fonti, merce: negata } });
    expect(screen.queryByText("Niente da sistemare adesso.")).not.toBeInTheDocument();
    expect(screen.getByText("Niente da sistemare adesso nelle aree che puoi vedere.")).toBeInTheDocument();
  });
});

describe("Operativo: un dato che manca non è uno zero", () => {
  it("se le letture falliscono lo dice in cima, e «Riprova» rilegge proprio quelle", () => {
    const regia = dati({
      fonti: Object.fromEntries(FONTI.map((nome) => [nome, errore])) as Regia["fonti"],
      fontiAgenda: { lavoro: errore, merce: errore, appuntamento: errore },
      numeri: { lavori: null, merce: null, appuntamenti: null, ticket: null }, cantieriInRitardo: null,
    });
    mocks.regia.mockReturnValue(regia);
    apri();
    const avviso = screen.getByRole("alert");
    expect(avviso).toHaveTextContent(/Non riesco a leggere/);
    expect(within(riquadro("In sintesi")).getAllByText("—")).toHaveLength(4);
    expect(screen.queryByText(/Niente in programma/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Niente da sistemare/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /LAVORO-0/ })).not.toBeInTheDocument();
    fireEvent.click(within(avviso).getByRole("button", { name: "Riprova" }));
    for (const nome of ["agenda", "merce", "commesse", "approvazioni", "documenti", "ticket"]) expect(regia.aggiornaFonte).toHaveBeenCalledWith(nome);
  });

  it("quello che il profilo non può vedere non c'è, invece di stare lì vuoto", () => {
    apri({ fonti: { ...dati().fonti, merce: negata, agenda: { status: "partial", updatedAt: Date.now() } }, fontiAgenda: { lavoro: pronta, merce: negata, appuntamento: pronta }, numeri: { lavori: 9, merce: null, appuntamenti: 1, ticket: 0 } });
    expect(screen.queryByRole("button", { name: "Consegne" })).not.toBeInTheDocument();
    expect(within(riquadro("In sintesi")).queryByText("Consegne in arrivo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutti (10)" }));
    expect(screen.queryByText(/Materiali del bagno/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ogni riquadro aspetta i suoi dati, senza fermare gli altri", () => {
    apri({ fonti: { ...dati().fonti, agenda: inCorso }, fontiAgenda: { lavoro: inCorso, merce: inCorso, appuntamento: inCorso }, agenda: [], isLoading: true });
    expect(screen.getByRole("link", { name: /1 cantiere oltre la fine lavori/ })).toBeInTheDocument();
    expect(within(riquadro("Il programma")).getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText(/Niente in programma/)).not.toBeInTheDocument();
  });

  it("non dichiara assenti le commesse quando la lettura è soltanto parziale", () => {
    apri({ daSeguire: [], fonti: { ...dati().fonti, commesse: { status: "partial", updatedAt: Date.now() }, dettagli: errore } });
    const area = within(riquadro("Commesse da seguire"));
    expect(area.queryByText("Nessuna commessa aperta con lavori in programma.")).not.toBeInTheDocument();
    expect(area.getByText(/Non riesco a leggere/)).toBeInTheDocument();
  });
});

describe("Operativo: chi può scrivere", () => {
  const nessunaScrittura = () => {
    for (const nome of ["Sposta la fine lavori", "Segna finita", "Sposta l'arrivo"]) expect(screen.queryByRole("button", { name: nome })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Nuova commessa" })).not.toBeInTheDocument();
    expect(mocks.mutate).not.toHaveBeenCalled();
  };

  it("chi può modificare le commesse sposta la data, le chiude e ne crea", () => {
    apri();
    const area = within(riquadro("Commesse da seguire"));
    expect(area.getByRole("button", { name: "Sposta la fine lavori" })).toBeEnabled();
    expect(area.getByRole("button", { name: "Segna finita" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "Nuova commessa" })).toHaveAttribute("href", "/azienda/ordini/nuovo");
  });

  it("la sola lettura prevale, anche per un amministratore, e i collegamenti restano", () => {
    Object.assign(mocks.permissions, { isAdmin: true, solaLettura: true });
    apri({ merceInRitardo: consegnaInRitardo });
    nessunaScrittura();
    expect(within(riquadro("Commesse da seguire")).getByRole("link", { name: /LAVORO-0/ })).toHaveAttribute("href", "/azienda/ordini/order-0");
    expect(screen.getByRole("button", { name: "Cantieri" })).toBeEnabled();
  });

  it("aspetta i permessi prima di proporre una scrittura", () => {
    mocks.permissions.isLoading = true;
    apri({ merceInRitardo: consegnaInRitardo });
    nessunaScrittura();
  });
});

describe("Operativo: la prontezza dei cantieri", () => {
  const prontezza = (stato: string) => ({
    companyId: "company", orderId: "order-0", giorno: "2026-10-26", stato, completa: false, evaluatedAt: "2026-10-26T09:59:00Z", motivi: [] as unknown[], fonti: {},
  });

  it("compare solo quando il controllo di adesso conferma la commessa e ha qualcosa da dire", () => {
    apri();
    expect(screen.queryByRole("columnheader", { name: "Pronto oggi" })).not.toBeInTheDocument();
    cleanup();
    mocks.esitoProntezza = { byOrder: { "order-0": prontezza("bloccato") }, orderIdsConfermati: ["order-0"] };
    apri();
    expect(screen.getByRole("columnheader", { name: "Pronto oggi" })).toBeInTheDocument();
    expect(within(riquadro("Commesse da seguire")).getByRole("button", { name: /Bloccato/ })).toBeInTheDocument();
    cleanup();
    mocks.esitoProntezza = { byOrder: { "order-0": prontezza("bloccato") }, orderIdsConfermati: [] };
    apri();
    expect(screen.queryByText("Bloccato")).not.toBeInTheDocument();
  });

  it("se il controllo non riesce lo dice, e nessun cantiere risulta pronto", () => {
    mocks.esitoProntezza = { error: new Error("offline"), byOrder: { "order-0": prontezza("pronto") }, orderIdsConfermati: ["order-0"] };
    apri();
    expect(within(riquadro("Commesse da seguire")).getByText(/Non riesco a controllare se i cantieri sono pronti/)).toBeInTheDocument();
    expect(screen.queryByText("Pronto")).not.toBeInTheDocument();
  });

  it("vale per la giornata di Roma anche con il computer in un altro fuso", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T23:30:00Z"));
    try {
      apri();
      expect(mocks.prontezza).toHaveBeenLastCalledWith(expect.objectContaining({ giorno: "2026-12-04" }));
    } finally { vi.useRealTimers(); }
  });
});
