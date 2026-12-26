import { changeFormControl, formOptions } from "@/test/helpers/changeFormControl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { HrProfilo, HrSede } from "@/types/hr";
import { buildOrgTree } from "@/lib/personale/organizzazione";
const state = vi.hoisted(() => ({
  profiles: [] as HrProfilo[],
  gone: [] as HrProfilo[],
  many: vi.fn(),
  sites: [] as HrSede[],
  profileError: false,
  siteError: false,
  peopleError: false,
  loading: false,
  readOnly: false,
  save: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  sync: vi.fn(),
  retry: vi.fn(),
  import: vi.fn(),
  assign: vi.fn(),
  editContext: vi.fn(),
  deniedSiteActions: [] as string[],
  company: "demo",
}));
vi.mock("@/lib/authorization/api", () => ({ fetchHrSiteEditContext: state.editContext }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => state.company,
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    canViewPersone: true,
    canEditPersone: !state.readOnly,
    solaLettura: state.readOnly,
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useAggiornaSchede", () => ({ useAggiornaSchede: () => ({ mutateAsync: state.many, isPending: false }) }));
vi.mock("@/hooks/useOrganigramma", () => ({
  useOrganigramma: () => ({
    data: {
      profili: state.profiles,
      tree: buildOrgTree(state.profiles),
      reparti: ["Ufficio", "Tecnico"],
    },
    isLoading: state.loading,
    isError: state.profileError,
    refetch: state.retry,
  }),
  useAllHrProfili: () => ({ data: [...state.profiles, ...state.gone] }),
  useSyncFromEmployees: () => ({ mutate: state.sync }),
}));
vi.mock("@/hooks/useHrSedi", () => ({
  useHrSiteAuthorization: () => ({
    scoped: state.deniedSiteActions.length > 0,
    view: !state.deniedSiteActions.includes("view"),
    people: true,
    ...Object.fromEntries(
      ["create", "edit", "gps", "assign", "import", "delete"].map((key) => [
        key,
        !state.readOnly && !state.deniedSiteActions.includes(key),
      ]),
    ),
  }),
  useAssignHrSitePeople: () => ({ mutate: state.assign, isPending: false }),
  useHrSedi: () => ({
    data: state.sites,
    isLoading: state.loading,
    isError: state.siteError,
    refetch: state.retry,
  }),
  useHrSedePeople: () => ({
    data: state.profiles,
    isLoading: state.loading,
    isError: state.peopleError,
    isSuccess: !state.loading && !state.peopleError,
    refetch: state.retry,
  }),
  useCreateHrSede: () => ({ mutate: state.create }),
  useUpdateHrSede: () => ({ mutate: state.save }),
  useDeleteHrSede: () => ({ mutate: state.remove }),
  useImportaSediAziendali: () => ({ mutate: state.import }),
}));
vi.mock("@/hooks/useHrSiteReferences", () => ({
  useHrSiteReferences: () => ({ data: state.sites, isSuccess: !state.loading && !state.siteError, isLoading: state.loading, isError: state.siteError, refetch: state.retry }),
}));
vi.mock("@/components/hr/HrProfiloSheet", () => ({
  HrProfiloSheet: ({
    open,
    profilo,
    apriSuResponsabile,
  }: {
    open: boolean;
    profilo: HrProfilo | null;
    apriSuResponsabile?: boolean;
  }) =>
    open ? (
      <div role="dialog" aria-label="Profilo HR mock" data-responsabile={String(!!apriSuResponsabile)}>
        {profilo?.nome || "Nuovo profilo aperto"}
      </div>
    ) : null,
}));
vi.mock("@/components/hr/HrSedeMap", () => ({
  default: () => <div data-testid="external-map">Mappa esterna</div>,
}));
import { TabOrganigramma } from "@/pages/azienda/personale/tabs/TabOrganigramma";
import { TabSedi } from "@/pages/azienda/personale/tabs/TabSedi";
const profile = (id: string, extra = {}): HrProfilo =>
  ({
    id,
    nome: id,
    cognome: "Rossi",
    responsabile_id: null,
    reparto: "Ufficio",
    sede_id: "s1",
    attivo: true,
    ...extra,
  }) as HrProfilo;
const site = (id: string, extra = {}): HrSede =>
  ({
    company_id: "demo", indirizzo: null, citta: null, provincia: null, cap: null, created_at: "2026-12-04T00:00:00Z",
    id,
    nome: id,
    attiva: true,
    lat: null,
    lng: null,
    raggio_mt: 200,
    ...extra,
  }) as HrSede;
function Url() {
  return <output data-testid="url">{useLocation().search}</output>;
}
function mount(element: React.ReactNode, query = "") {
  return render(
    <MemoryRouter initialEntries={[`/azienda/personale?${query}`]}>
      {element}
      <Url />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  Object.assign(state, {
    profiles: [
      profile("Direttore"),
      profile("Anna", { responsabile_id: "Direttore", reparto: "Tecnico" }),
      profile("Autonomo", { sede_id: null }),
    ],
    sites: [
      site("s1", { nome: "Milano" }),
      site("s2", { nome: "Roma", attiva: false, lat: 41, lng: 12 }),
    ],
    gone: [],
    profileError: false,
    siteError: false,
    peopleError: false,
    loading: false,
    readOnly: false,
    deniedSiteActions: [],
    company: "demo",
  });
  vi.clearAllMocks();
  state.create.mockReset();
});
afterEach(cleanup);

describe("organigramma: flussi e regressioni", () => {
  it("resets open dialogs when the company changes", () => {
    const view = mount(<TabOrganigramma />);
    fireEvent.click(screen.getByRole("button", { name: "Nuova persona" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    state.company = "other";
    view.rerender(
      <MemoryRouter>
        <TabOrganigramma />
        <Url />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("keeps user zoom until fit is explicitly requested", () => {
    mount(<TabOrganigramma />);
    const initial = screen.getByLabelText("Zoom organigramma").textContent;
    fireEvent.click(
      screen.getByRole("button", { name: "Riduci organigramma" }),
    );
    expect(screen.getByLabelText("Zoom organigramma").textContent).not.toBe(
      initial,
    );
    fireEvent.click(screen.getByRole("button", { name: "Adatta alla vista" }));
    expect(screen.getByLabelText("Zoom organigramma").textContent).toBe(
      initial,
    );
  });
  it("opens the first profile dialog even with no profiles", () => {
    state.profiles = [];
    mount(<TabOrganigramma />);
    fireEvent.click(screen.getByRole("button", { name: "Nuova persona" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Nuovo profilo aperto",
    );
  });
  it("shows a query error instead of pretending there are no employees", () => {
    state.profileError = true;
    state.profiles = [];
    mount(<TabOrganigramma />);
    expect(screen.getByRole("alert")).toHaveTextContent("non disponibile");
    expect(screen.queryByText("Nessun profilo nell’organigramma")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(state.retry).toHaveBeenCalled();
  });
  it("separates independent people and preserves ancestors in search", () => {
    mount(<TabOrganigramma />);
    expect(
      within(
        screen.getByRole("region", { name: "Profili senza collegamenti" }),
      ).getByText("Autonomo Rossi"),
    ).toBeInTheDocument();
    changeFormControl(
      screen.getByRole("textbox", { name: "Cerca persona nell’organigramma" }),
      { target: { value: "Anna" } },
    );
    const tree = screen.getByRole("region", { name: "Albero organizzativo" });
    expect(within(tree).getByText("Direttore Rossi")).toBeInTheDocument();
    expect(within(tree).getByText("Anna Rossi")).toBeInTheDocument();
    expect(screen.queryByText("Autonomo Rossi")).toBeNull();
  });
  it("chi ha perso il responsabile sta dietro un pulsante, col motivo, e si apre già sul campo giusto", () => {
    expect(mount(<TabOrganigramma />).container.textContent).not.toContain("Responsabile da rivedere");
    cleanup();
    state.gone = [profile("Vecchio", { attivo: false })];
    state.profiles = [...state.profiles, profile("Bruno", { responsabile_id: "Vecchio" }), profile("Carla", { responsabile_id: "Carla" }), profile("Dino", { responsabile_id: "Elsa" }), profile("Elsa", { responsabile_id: "Dino" }), profile("Fabio", { responsabile_id: "mai-visto" })];
    mount(<TabOrganigramma />);
    expect(screen.queryByText(/non lavora più qui/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Responsabile da rivedere/ }));
    const elenco = screen.getByRole("dialog");
    expect(within(elenco).getAllByRole("listitem").map((r) => r.textContent)).toEqual([
      "Bruno Rossi",
      "Fabio Rossi",
      "Carla RossiIl responsabile indicato è la persona stessa",
      "Dino RossiI responsabili si rimandano l'uno all'altro",
    ]);
    expect(within(within(elenco).getByRole("region", { name: "Il responsabile, Vecchio Rossi, non lavora più qui" })).getByText("Bruno Rossi")).toBeInTheDocument();
    expect(within(within(elenco).getByRole("region", { name: "Il responsabile non è più fra le persone attive" })).getByText("Fabio Rossi")).toBeInTheDocument();
    fireEvent.click(within(elenco).getByRole("button", { name: "Scegli il responsabile di Bruno Rossi" }));
    expect(screen.getByLabelText("Profilo HR mock")).toHaveTextContent("Bruno");
    expect(screen.getByLabelText("Profilo HR mock").dataset.responsabile).toBe("true");
  });
  it("un responsabile solo per tutto il gruppo; chi sta sotto di loro non si può scegliere", async () => {
    state.gone = [profile("Vecchio", { attivo: false })];
    const bruno = profile("Bruno", { responsabile_id: "Vecchio", updated_at: "v1" }), carla = profile("Carla", { responsabile_id: "Vecchio", updated_at: "v2" });
    state.profiles = [...state.profiles, bruno, carla, profile("Aiuto", { responsabile_id: "Bruno" }), profile("Garzone", { responsabile_id: "Aiuto" })];
    state.many.mockResolvedValue({ salvate: ["Bruno"], errori: { Carla: "Questa scheda è cambiata nel frattempo: ricontrolla e salva di nuovo." } });
    mount(<TabOrganigramma rivediResponsabili />);
    const elenco = screen.getByRole("dialog");
    const scelta = elenco.querySelector("select")!;
    expect([...scelta.options].map((o) => o.value)).toEqual(["", "Direttore", "Anna", "Autonomo"]);
    const premi = within(elenco).getByRole("button", { name: "Assegna a tutti e 2" });
    expect(premi).toBeDisabled();
    fireEvent.change(scelta, { target: { value: "Direttore" } });
    fireEvent.click(premi);
    expect(state.many).toHaveBeenCalledTimes(1);
    expect(state.many.mock.calls[0][0]).toEqual([{ profilo: bruno, dati: { responsabile_id: "Direttore" } }, { profilo: carla, dati: { responsabile_id: "Direttore" } }]);
    // Chi non è passato lo dice accanto al nome, e la scelta resta per riprovare.
    const errore = await within(elenco).findByRole("alert");
    expect(errore.closest("li")).toHaveTextContent("Carla");
    expect(scelta.value).toBe("Direttore");
  });
  it("dalla Regia l'elenco è già aperto; chi può solo guardare non ha niente da premere", () => {
    state.readOnly = true;
    state.profiles = [...state.profiles, profile("Bruno", { responsabile_id: "Vecchio" })];
    mount(<TabOrganigramma rivediResponsabili />);
    const elenco = screen.getByRole("dialog");
    expect(within(elenco).getByText("Bruno Rossi")).toBeInTheDocument();
    expect(within(elenco).queryByRole("button", { name: /^(Scegli il responsabile|Assegna)/ })).toBeNull();
    expect(elenco.querySelector("select")).toBeNull();
  });
  it("collapses and expands branches without remote mutations", () => {
    mount(<TabOrganigramma />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Comprimi collaboratori di Direttore Rossi",
      }),
    );
    expect(screen.queryByText("Anna Rossi")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Espandi collaboratori di Direttore Rossi",
      }),
    );
    expect(screen.getByText("Anna Rossi")).toBeInTheDocument();
    expect(state.save).not.toHaveBeenCalled();
  });
  it("handles no results with reset, and exposes keyboard profile buttons in list view", () => {
    mount(<TabOrganigramma />);
    changeFormControl(
      screen.getByRole("textbox", { name: "Cerca persona nell’organigramma" }),
      { target: { value: "zzzz" } },
    );
    expect(
      screen.getByText("Nessuna persona corrisponde ai filtri."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Mostra tutte le persone" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Apri profilo di Anna Rossi" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Anna");
  });
  it("keeps existing URL state while selecting a site", () => {
    mount(<TabOrganigramma />, "tab=organigramma&mese=2026-10&keep=yes");
    changeFormControl(screen.getByLabelText("Filtra sede"), {
      target: { value: "s1" },
    });
    expect(screen.getByTestId("url")).toHaveTextContent("sede_hr=s1");
    expect(screen.getByTestId("url")).toHaveTextContent("keep=yes");
    expect(screen.queryByText("Autonomo Rossi")).toBeNull();
  });
  it("read-only can inspect but cannot create or sync profiles", () => {
    state.readOnly = true;
    mount(<TabOrganigramma />);
    expect(
      screen.getByRole("button", { name: "Nuova persona" }),
    ).toBeDisabled();
    // «Importa dipendenti mancanti» sta nel menu: a chi guarda e basta il menu non compare.
    expect(screen.queryByRole("button", { name: "Altre azioni" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Autonomo Rossi/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("sola lettura");
    expect(
      screen.queryByRole("dialog", { name: "Profilo HR mock" }),
    ).toBeNull();
  });
});

/** Le azioni di una sede stanno nel menu in fondo alla sua riga. */
const scegliAzioneSede = (sede: string, azione: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: `Azioni sede ${sede}` }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: azione }));
};

describe("sedi: filtri, GPS, persone e scritture esplicite", () => {
  it("creates a site without granting or submitting GPS changes", () => {
    state.deniedSiteActions = ["gps", "edit", "delete", "import", "assign"];
    mount(<TabSedi />);
    expect(screen.queryByText("Consultazione in sola lettura.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nuova sede" }));
    expect(screen.getByLabelText("Latitudine")).toBeDisabled();
    expect(screen.getByLabelText("Raggio consentito (metri)")).toBeDisabled();
    changeFormControl(screen.getByLabelText("Nome sede *"), {
      target: { value: "Nuova" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crea sede" }));
    expect(state.create).toHaveBeenCalledWith(
      expect.objectContaining({ nome: "Nuova" }),
      expect.any(Object),
    );
    expect(state.create.mock.calls[0][0]).not.toHaveProperty("lat");
    expect(state.create.mock.calls[0][0]).not.toHaveProperty("raggio_mt");
  });
  it("GPS-only editing keeps anagrafica disabled and sends only the changed coordinate", () => {
    state.deniedSiteActions = ["edit", "create", "delete"];
    mount(<TabSedi />);
    scegliAzioneSede("Roma", "Modifica");
    expect(screen.getByLabelText("Nome sede *")).toBeDisabled();
    expect(screen.getByLabelText("Latitudine")).not.toBeDisabled();
    changeFormControl(screen.getByLabelText("Latitudine"), {
      target: { value: "42" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Salva configurazione" }),
    );
    expect(state.save).toHaveBeenCalledWith(
      { id: "s2", lat: 42 },
      expect.any(Object),
    );
  });
  it("anagrafica-only editing does not re-submit unchanged GPS values", () => {
    state.deniedSiteActions = ["gps"];
    mount(<TabSedi />);
    scegliAzioneSede("Roma", "Modifica");
    changeFormControl(screen.getByLabelText("Nome sede *"), {
      target: { value: "Nuova Roma" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Salva configurazione" }),
    );
    expect(state.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: "s2", nome: "Nuova Roma" }),
      expect.any(Object),
    );
    expect(state.save.mock.calls[0][0]).not.toHaveProperty("lat");
  });
  it("a read revocation hides an already open site detail without clearing an edit draft", () => {
    const view = mount(<TabSedi />);
    fireEvent.click(
      screen.getByRole("button", { name: "Dettagli sede Milano" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Milano");
    state.deniedSiteActions = ["view"];
    view.rerender(
      <MemoryRouter>
        <TabSedi />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Milano" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Non sei autorizzato");
  });
  it("assigns selected people together without changing payroll or permissions", () => {
    mount(<TabSedi />);
    scegliAzioneSede("Roma", "Assegna personale");
    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("checkbox", { name: "Anna Rossi" }),
    );
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Salva assegnazione" }),
    );
    expect(state.assign).toHaveBeenCalledWith(
      {
        siteId: "s2",
        people: [expect.objectContaining({ id: "Anna", sede_id: "s1" })],
      },
      expect.any(Object),
    );
    expect(state.save).not.toHaveBeenCalled();
  });
  it("removes a selection only from its current site", () => {
    mount(<TabSedi />);
    scegliAzioneSede("Milano", "Assegna personale");
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Anna Rossi" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Rimuovi dalla sede" }));
    expect(state.assign).toHaveBeenCalledWith({ siteId: null,
      people: [expect.objectContaining({ id: "Anna", sede_id: "s1" })],
    }, expect.any(Object));
    expect(state.save).not.toHaveBeenCalled();
  });
  it("keeps assignment usable with configuration denied, revealing names only", () => {
    state.deniedSiteActions = ["view", "gps", "edit", "delete", "create", "import"];
    mount(<TabSedi />);
    const surface = screen.getByRole("region", { name: "Assegna personale" });
    expect(surface).toHaveTextContent("Milano");
    expect(surface).not.toHaveTextContent("200");
    expect(screen.queryByRole("button", { name: "Dettagli sede Milano" })).toBeNull();
    fireEvent.click(within(surface).getAllByRole("button", { name: "Assegna personale" })[0]);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Anna Rossi" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Salva assegnazione" }));
    expect(state.assign).toHaveBeenCalledWith({ siteId: "s1", people: [expect.objectContaining({ id: "Anna" })] }, expect.any(Object));
  });
  it("loads only the editable group when consultation is denied", async () => {
    state.deniedSiteActions = ["view", "gps", "assign", "delete", "create", "import"];
    state.editContext.mockResolvedValue({id:"s1",nome:"Milano",indirizzo:"Via esistente",citta:"Milano",provincia:"MI",cap:"20100",attiva:true});
    mount(<TabSedi />);
    fireEvent.click(screen.getAllByRole("button", {name:"Modifica o disattiva"})[0]);
    const input = await screen.findByLabelText("Nome sede *");
    expect(screen.queryByLabelText("Latitudine")).toBeNull();
    changeFormControl(input, {target:{value:"Milano aggiornata"}});
    fireEvent.click(screen.getByRole("button", {name:"Salva configurazione"}));
    expect(state.save).toHaveBeenCalledWith({id:"s1",nome:"Milano aggiornata"},expect.any(Object));
  });
  it("separates active from GPS-configured and filters without writes", () => {
    mount(<TabSedi />);
    expect(screen.getByText("Da impostare")).toBeInTheDocument();
    expect(formOptions().getAllByRole("option", { name: "Area da impostare (1)" })).toHaveLength(1);
    changeFormControl(screen.getByLabelText("Filtra sedi"), {
      target: { value: "inactive" },
    });
    expect(screen.queryByRole("button", { name: "Dettagli sede Milano" })).toBeNull();
    expect(screen.getByRole("button", { name: "Dettagli sede Roma" })).toBeInTheDocument();
    expect(state.save).not.toHaveBeenCalled();
  });
  it("shows people including inactive and navigates to the scoped organigramma", () => {
    state.profiles.push(profile("Cessato", { attivo: false }));
    mount(<TabSedi />, "tab=sedi&mese=2026-10");
    fireEvent.click(
      screen.getByRole("button", { name: "Dettagli sede Milano" }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Cessato Rossi");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Vedi persone attive nell’organigramma",
      }),
    );
    expect(screen.getByTestId("url")).toHaveTextContent("tab=organigramma");
    expect(screen.getByTestId("url")).toHaveTextContent("sede_hr=s1");
    expect(screen.getByTestId("url")).toHaveTextContent("mese=2026-10");
  });
  it("does not turn people loading errors into zero assigned", () => {
    state.peopleError = true;
    mount(<TabSedi />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Persone assegnate non disponibili",
    );
    expect(screen.getAllByText("Non disponibili")).toHaveLength(2);
    expect(screen.queryByText("Nessuna")).toBeNull();
  });
  it("does not turn a sites error into an empty state", () => {
    state.siteError = true;
    state.sites = [];
    mount(<TabSedi />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sedi non disponibili");
    expect(screen.queryByText("Nessuna sede configurata")).toBeNull();
  });
  it("rejects a single coordinate and preserves the dialog", () => {
    mount(<TabSedi />);
    fireEvent.click(screen.getByRole("button", { name: "Nuova sede" }));
    changeFormControl(screen.getByLabelText("Nome sede *"), {
      target: { value: "Test" },
    });
    changeFormControl(screen.getByLabelText("Latitudine"), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crea sede" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "sia latitudine sia longitudine",
    );
    expect(state.create).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("creates without GPS only on explicit save and closes only on success", () => {
    mount(<TabSedi />);
    fireEvent.click(screen.getByRole("button", { name: "Nuova sede" }));
    changeFormControl(screen.getByLabelText("Nome sede *"), {
      target: { value: "  Test  " },
    });
    expect(state.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Crea sede" }));
    expect(state.create).toHaveBeenCalledWith(
      expect.objectContaining({
        nome: "Test",
        lat: null,
        lng: null,
        raggio_mt: 200,
      }),
      expect.any(Object),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("preserves entered data on save failure", () => {
    state.create.mockImplementation((_data, options) => options.onError());
    mount(<TabSedi />);
    fireEvent.click(screen.getByRole("button", { name: "Nuova sede" }));
    changeFormControl(screen.getByLabelText("Nome sede *"), {
      target: { value: "Test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crea sede" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Salvataggio non riuscito",
    );
    expect(screen.getByLabelText("Nome sede *")).toHaveValue("Test");
  });
  it("does not load external maps until explicitly requested", () => {
    mount(<TabSedi />);
    fireEvent.click(
      screen.getByRole("button", { name: "Dettagli sede Roma" }),
    );
    expect(screen.queryByTestId("external-map")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
    expect(screen.getByLabelText("Nome sede *")).toHaveValue("Roma");
    expect(screen.queryByTestId("external-map")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Mostra mappa e raggio" }),
    ).toBeInTheDocument();
  });
  it("in sola lettura non offre comandi per modificare", () => {
    state.readOnly = true;
    mount(<TabSedi />);
    expect(screen.getByText("Consultazione in sola lettura.")).toBeInTheDocument();
    for (const name of ["Nuova sede", "Importa sedi mancanti", /Azioni sede/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dettagli sede Milano" }));
    expect(screen.queryByRole("button", { name: "Modifica" })).toBeNull();
  });
  it("importa solo dopo aver spiegato cosa succede", () => {
    mount(<TabSedi />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Importa sedi mancanti" }));
    expect(state.import).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Quelle già presenti non cambiano");
    fireEvent.click(screen.getByRole("button", { name: "Importa" }));
    expect(state.import).toHaveBeenCalledTimes(1);
  });
  it("non lascia eliminare una sede che ha ancora persone", async () => {
    mount(<TabSedi />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Azioni sede Milano" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Elimina (prima sposta le persone)" })).toHaveAttribute("aria-disabled", "true");
    expect(state.remove).not.toHaveBeenCalled();
  });
});
