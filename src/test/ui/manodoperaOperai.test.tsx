/**
 * Manodopera e Mezzi → Operai. L'elenco mostra squadra, documenti e mezzi. Chi può
 * solo guardare non vede «Nuovo operaio». La pagina mostra solo le schede che
 * la persona può aprire.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  giornata: [] as unknown[],
  operai: [] as unknown[],
  permessi: {
    canViewOperai: true, canEditOperai: true, canViewOrders: true, canViewSubappaltatori: true, canViewMezzi: false,
    isAdmin: false, solaLettura: false, isLoading: false,
    canViewSettingsOrders: false,
  },
  schede: ["operai", "subappaltatori"] as string[],
  squadre: [] as unknown[],
  diario: [] as unknown[],
}));

vi.mock("@/hooks/useOperai", async (orig) => {
  const vero = await orig<typeof import("@/hooks/useOperai")>();
  const mutazione = () => ({ mutate: vi.fn(), isPending: false });
  return {
    ...vero,
    oggiRoma: () => "2026-09-25",
    useGiornataOperai: () => ({ data: stato.giornata, isLoading: false, error: null as Error | null, refetch: vi.fn(), isFetching: false }),
    useOperai: () => ({ data: stato.operai, isLoading: false, error: null as Error | null, refetch: vi.fn(), isFetching: false }),
    useSalvaOperaio: mutazione,
    useSalvaSquadra: mutazione,
    useSciogliSquadra: mutazione,
    useSquadraSuCommessa: mutazione,
    useSquadre: () => ({ data: stato.squadre, isLoading: false, error: null as Error | null, refetch: vi.fn(), isFetching: false }),
    usePersoneSquadra: () => ({ data: [] as unknown[] }),
    useDiarioGiorno: () => ({ data: stato.diario, isLoading: false, error: null as Error | null }),
  };
});
vi.mock("@/components/manodopera/AccessoAppOperaio", async (original) => ({
  ...await original<typeof import("@/components/manodopera/AccessoAppOperaio")>(),
  useStatiAppOperai: () => ({ data: { a: { stato: "bloccato" }, b: { stato: "mai_dato" } } }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/hooks/useSchedeManodopera", () => ({ useSchedeManodopera: () => ({ schede: stato.schede, inCaricamento: false }) }));
vi.mock("@/hooks/useStatoPiano", () => ({ useStatoPiano: () => ({ isScopriPlan: false }) }));
vi.mock("@/pages/azienda/SubappaltatoriPage", () => ({ default: () => <p>pagina subappaltatori</p> }));
vi.mock("@/pages/azienda/MezziList", () => ({ default: () => <p>pagina mezzi</p> }));

import OperaiTab from "@/pages/azienda/manodopera/OperaiTab";
import ManodoperaPage from "@/pages/azienda/manodopera/ManodoperaPage";

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});
afterAll(() => vi.restoreAllMocks());
afterEach(() => cleanup());

describe("Vista iniziale degli operai", () => {
  it.each(["/azienda/manodopera?tab=operai", "/azienda/manodopera?tab=operai&vista=oggi"])("apre l’elenco per %s", (url) => {
    render(<MemoryRouter initialEntries={[url]}><OperaiTab /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Elenco" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Giornata" })).toBeNull();
  });
});

describe("Operai, le squadre", () => {
  it("mostra responsabile fuori squadra, componenti e commesse, e chi è senza squadra", () => {
    stato.squadre = [{
      id: "s1", nome: "Squadra Posa Nord", colore: "#EA580C",
      responsabile: { id: "g", nome: "Giulia", cognome: "Ufficio", mansione: "Geometra", colore_avatar: null, e_componente: false },
      componenti: [{ id: "a", nome: "Luca", cognome: "Barbieri", mansione: "Posatore", colore_avatar: null, ha_accesso_app: true }],
      commesse: [{ order_id: "o1", codice: "ORD-2026-001", cliente: "Costruzioni Rossi Srl", dal: "2026-09-20", al: null, oggi: true }],
    }];
    stato.operai = [
      { id: "a", nome: "Luca", cognome: "Barbieri", attivo: true, squadra_id: "s1", squadra: "Squadra Posa Nord", colore_avatar: null },
      { id: "z", nome: "Piero", cognome: "Libero", attivo: true, squadra_id: null, squadra: null, colore_avatar: null },
    ];
    stato.giornata = [];
    render(<MemoryRouter initialEntries={["/azienda/manodopera?tab=operai&vista=squadre"]}><OperaiTab /></MemoryRouter>);

    const card = screen.getByRole("article", { name: "Squadra Posa Nord" });
    expect(card.textContent).toContain("Giulia Ufficio");
    expect(card.textContent).toContain("(Geometra)");
    expect(within(card).getByRole("link", { name: /ORD-2026-001 · Costruzioni Rossi Srl/ }).getAttribute("href")).toBe("/azienda/ordini/o1");
    expect(screen.getByRole("region", { name: "Operai senza squadra" }).textContent).toContain("Piero Libero");
    expect(screen.getByRole("button", { name: /Nuova squadra/ })).toBeTruthy();
  });
});

describe("Operai, l'elenco", () => {
  it("mostra squadra, documenti e mezzo, e il costo NON c'è (sta nel Personale)", () => {
    stato.operai = [
      { id: "a", nome: "Luca", cognome: "Barbieri", mansione: "Muratore", telefono: "3331234567", email: null, colore_avatar: null, foto_url: null, attivo: true, data_assunzione: null, tipo_contratto: "indeterminato", employee_id: "e1", ha_accesso_app: true, documenti_scaduti: 1, documenti_in_scadenza: 0, prossima_scadenza: null, mezzi: "Ducato bianco", cantieri_attivi: 2, squadra_id: "s1", squadra: "Squadra Posa Nord", squadra_colore: "#EA580C" },
      { id: "b", nome: "Marco", cognome: "Verdi", mansione: null, telefono: null, email: null, colore_avatar: null, foto_url: null, attivo: true, data_assunzione: null, tipo_contratto: null, employee_id: "e2", ha_accesso_app: false, documenti_scaduti: 0, documenti_in_scadenza: 0, prossima_scadenza: null, mezzi: null, cantieri_attivi: 0, squadra_id: null, squadra: null, squadra_colore: null },
    ];
    render(<MemoryRouter initialEntries={["/azienda/manodopera?tab=operai&vista=elenco"]}><OperaiTab /></MemoryRouter>);

    const tabella = screen.getByRole("table");
    expect(within(tabella).getByText("1 scaduto")).toBeTruthy();
    expect(within(tabella).getByText("Ducato bianco")).toBeTruthy();
    expect(within(tabella).getByText("App bloccata")).toBeTruthy();
    expect(within(tabella).getByText("Accesso mai dato")).toBeTruthy();
    expect(within(tabella).getByText("Squadra Posa Nord")).toBeTruthy();
    expect(tabella.textContent).not.toMatch(/costo|€/i);
    expect(screen.getAllByText("Senza squadra").length).toBeGreaterThan(0);
  });

  it("chi può solo guardare non vede «Nuovo operaio»", () => {
    stato.permessi = { ...stato.permessi, solaLettura: true };
    stato.giornata = [];
    stato.operai = [];
    render(<MemoryRouter><OperaiTab /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: /Nuovo/ })).toBeNull();
    expect(screen.getByText("Non ci sono ancora operai")).toBeTruthy();
    stato.permessi = { ...stato.permessi, solaLettura: false };
  });
});

describe("Manodopera e Mezzi", () => {
  it("mostra solo le schede che la persona può aprire", () => {
    stato.giornata = [];
    render(<MemoryRouter initialEntries={["/azienda/manodopera?tab=mezzi"]}><ManodoperaPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Manodopera e Mezzi" })).toBeTruthy();
    const schede = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(schede).toEqual(["Operai", "Subappaltatori"]);
    // «?tab=mezzi» senza il permesso dei mezzi apre la prima scheda disponibile.
    expect(screen.getByRole("tab", { name: "Operai" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("Squadre: rimandi al calendario", () => {
  function prepara() {
    stato.permessi = { ...stato.permessi, canViewSettingsOrders: true, isAdmin: false, solaLettura: false };
    stato.squadre = [
      { id: "s1", nome: "Nord", componenti: [], commesse: [], responsabile: null },
      { id: "s2", nome: "Sud", componenti: [], commesse: [], responsabile: null },
    ];
    stato.operai = []; stato.giornata = [];
  }
  it("apre la squadra indicata dalle impostazioni e torna al suo calendario", () => {
    prepara();
    render(<MemoryRouter initialEntries={["/azienda/manodopera?tab=operai&vista=squadre&squadra=s2"]}><OperaiTab /></MemoryRouter>);
    expect(screen.queryByRole("article", { name: "Nord" })).toBeNull();
    const squadra = screen.getByRole("article", { name: "Sud" });
    expect(within(squadra).getByRole("link", { name: "Calendario Google della squadra" })).toHaveAttribute("href", "/azienda/impostazioni/calendari-lavori?tab=squadre&squadra=s2");
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutte le squadre" }));
    expect(screen.getByRole("article", { name: "Nord" })).toBeInTheDocument();
  });
  it("non propone impostazioni a chi non può consultarle", () => {
    prepara(); stato.permessi.canViewSettingsOrders = false;
    render(<MemoryRouter initialEntries={["/azienda/manodopera?tab=operai&vista=squadre"]}><OperaiTab /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: "Calendari delle squadre" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Calendario Google della squadra" })).toBeNull();
  });
  it("un rimando non più valido non nasconde le squadre disponibili", () => {
    prepara();
    render(<MemoryRouter initialEntries={["/azienda/manodopera?tab=operai&vista=squadre&squadra=archiviata"]}><OperaiTab /></MemoryRouter>);
    expect(screen.getByText("La squadra richiesta non è attiva o non è disponibile.")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });
});
