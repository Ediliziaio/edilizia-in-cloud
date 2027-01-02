import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { TabProfili } from "@/pages/azienda/personale/tabs/TabProfili";

const m = vi.hoisted(() => ({
  p: { isAdmin: true, canViewPersone: true, canViewCosts: true, canEditPersone: true, solaLettura: false, isLoading: false },
  rpc: vi.fn(), invoke: vi.fn(), scheda: vi.fn(),
}));
const persona = (id: string, nome: string, cognome: string, altro: Record<string, unknown> = {}) =>
  ({ id, nome, cognome, attivo: true, tipo_contratto: "indeterminato", user_id: null as string | null, ...altro });
const PROFILI = [
  persona("a", "Anna", "Bianchi", { mansione: "Muratore", reparto: "Squadra A", data_assunzione: "2024-03-01", responsabile_id: "b" }),
  persona("b", "Luca", "Verdi", { telefono: "333 1112223" }),
  persona("c", "Carlo", "Neri", { attivo: false }),
];
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "demo" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.p }));
vi.mock("@/hooks/useUsciteDimenticate", () => ({
  useUsciteDimenticate: () => ({ uscite: [] as never[], timbranti: new Set<string>(), isLoading: false, isError: false, refetch: vi.fn() }),
  useAggiungiUscita: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: PROFILI, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useHrDocumenti", () => ({ useHrScadenzeCounts: () => ({ data: new Map([["a", { scaduti: 2, inScadenza: 0 }]]), isError: false }), useHrTipiDocumento: () => ({ data: new Map([["a", new Set(["documento_identita"])]]) }) }));
vi.mock("@/components/hr/HrProfiloSheet", () => ({ HrProfiloSheet: (props: Record<string, unknown>): null => { m.scheda(props); return null; } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, functions: { invoke: m.invoke } } }));

const Dove = () => { const l = useLocation(); return <span data-testid="dove" data-fila={(l.state as { fila?: string[] } | null)?.fila?.join()}>{l.pathname}</span>; };
const monta = (filtro?: string) => {
  const albero = () => <MemoryRouter><QueryClientProvider client={qc}><TabProfili filtroIniziale={filtro} /><Dove /></QueryClientProvider></MemoryRouter>;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const vista = render(albero());
  return { ridisegna: () => vista.rerender(albero()) };
};
const accendi = async (...nomi: string[]) => {
  fireEvent.click(screen.getByRole("button", { name: /colonne/i }));
  for (const c of nomi) fireEvent.click(await screen.findByRole("checkbox", { name: c }));
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
};
const riga = (nome: string) => screen.getByRole("link", { name: `Apri profilo di ${nome}` }).closest("tr")!;

beforeEach(() => {
  localStorage.clear();
  m.p = { isAdmin: true, canViewPersone: true, canViewCosts: true, canEditPersone: true, solaLettura: false, isLoading: false };
  m.scheda.mockClear();
  m.rpc.mockReset().mockImplementation(async (fn: string) => ({
    error: null as unknown,
    data: fn === "programmazione_persone_extra" ? [{ hr_profilo_id: "a", costo_orario: 24.5 }, { hr_profilo_id: "b", costo_orario: null }]
      : fn === "personale_senza_costo" ? [{ profilo_id: "b", nome: "Luca", cognome: "Verdi", mansione: null, stipendio_lordo: null, ore_mese: null }]
      : [],
  }));
  m.invoke.mockReset().mockImplementation(async (_f: string, { body }: { body: { page: number } }) => ({
    error: null as unknown,
    data: { oltre: false, persone: body.page ? [] : [{ chiave: "e:1", nome: "Anna Bianchi", profilo: "a", utente: null, telefono: "393331111111", stato: "Riconosciuto", modo: "ruolo", ruolo: "operaio" }] },
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Personale → Profili a tabella", () => {
  it("una riga per persona, un dato per colonna: costo, WhatsApp, scadenze, responsabile", async () => {
    monta();
    const r = within(riga("Anna Bianchi"));
    await waitFor(() => expect(r.getByText(/24,50/)).toBeTruthy());
    for (const testo of ["Muratore", "2 scaduti"]) expect(r.getByText(testo)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Apri profilo di Carlo Neri" })).toBeNull();
  });

  it("la colonna WhatsApp si accende e dice lo stato", async () => {
    monta(); await accendi("WhatsApp");
    expect(await within(riga("Anna Bianchi")).findByText("Riconosciuto")).toBeTruthy();
  });

  it("di serie solo le colonne che servono; le altre si accendono da «Colonne»", async () => {
    monta();
    const teste = () => screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(teste()).toEqual(["Persona", "Mansione", "Squadra", "Oggi", "Scadenze", "Dati mancanti", "Costo orario", "Accesso", "Telefono"]);
    expect(within(riga("Anna Bianchi")).queryByText("Squadra A")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /colonne/i }));
    for (const c of ["Reparto", "Data Assunzione", "Responsabile"]) fireEvent.click(await screen.findByRole("checkbox", { name: c }));
    for (const testo of ["Muratore", "Squadra A", "01/03/2024", "Luca Verdi"]) expect(within(riga("Anna Bianchi")).getAllByText(testo)).toHaveLength(1);
  });

  it("l'avviso del costo orario non sta nella pagina e non si moltiplica quando si ridisegna", async () => {
    const errori = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { ridisegna } = monta();
    await within(riga("Luca Verdi")).findByText("Da scrivere");
    for (let i = 0; i < 4; i++) ridisegna();
    expect(screen.queryByText(/senza costo orario/i, { selector: "button span" })).toBeNull();
    expect(screen.queryByText("Chi può scrivere?")).toBeNull();
    expect(errori.mock.calls.filter((c) => /same key|unique "key"/.test(String(c[0])))).toEqual([]);
  });

  it("«Da scrivere» apre la scheda già sul costo; il nome porta alla sua pagina", async () => {
    monta();
    fireEvent.click(await within(riga("Luca Verdi")).findByText("Da scrivere"));
    expect(m.scheda).toHaveBeenLastCalledWith(expect.objectContaining({ open: true, apriSuCosto: true, profilo: PROFILI[1] }));
    fireEvent.click(screen.getByRole("link", { name: "Apri profilo di Anna Bianchi" }));
    expect(screen.getByTestId("dove").textContent).toBe("/azienda/personale/persone/a");
  });

  it("dalla cella WhatsApp si aprono i permessi di quella persona, senza aprire la scheda", async () => {
    monta(); await accendi("WhatsApp");
    fireEvent.click(await within(riga("Anna Bianchi")).findByText("Riconosciuto"));
    expect(await screen.findByLabelText("Permessi di Anna Bianchi")).toBeTruthy();
    expect(m.scheda).toHaveBeenLastCalledWith(expect.objectContaining({ open: false }));
  });

  it("chi non vede i costi o non è amministratore non ha quelle colonne e non le legge", async () => {
    m.p = { ...m.p, isAdmin: false, canViewCosts: false };
    monta();
    await Promise.resolve();
    expect(screen.queryByRole("columnheader", { name: "Costo orario" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "WhatsApp" })).toBeNull();
    expect(m.invoke).not.toHaveBeenCalled();
    expect(m.rpc.mock.calls.map((c) => c[0] as string)).not.toContain("programmazione_persone_extra");
  });

  it.each(["can_view_costs.1", "can_view_costs.2", "can_view_costs.3", "can_view_employees.1", "can_view_employees.2"])(
    "con revoca %s non carica né mostra tariffe", (id) => {
      m.p = Object.assign({ ...m.p, isAdmin: false }, {
        actionPolicy: { version: 1, actions: { [id]: { decision: "deny", scope: "company" } } },
      });
      monta();
      expect(screen.queryByRole("columnheader", { name: /Costo orario/i })).toBeNull();
      expect(m.rpc.mock.calls.map((c) => c[0] as string)).not.toContain("programmazione_persone_extra");
      expect(m.rpc.mock.calls.map((c) => c[0] as string)).not.toContain("personale_senza_costo");
    },
  );

  it("una revoca a schermata aperta nasconde la tariffa già caricata", async () => {
    const { ridisegna } = monta();
    expect(await screen.findByText(/24,50/)).toBeTruthy();
    m.rpc.mockClear();
    m.p = Object.assign({ ...m.p, isAdmin: false }, {
      actionPolicy: { version: 1, actions: { "can_view_employees.2": { decision: "deny", scope: "company" } } },
      actionPermissionsRevision: 2,
    });
    ridisegna();
    expect(screen.queryByText(/24,50/)).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /Costo orario/i })).toBeNull();
    expect(m.rpc.mock.calls.map((c) => c[0])).not.toContain("personale_senza_costo");
  });

  it("la sola revoca della retribuzione conserva la tariffa ma non chiede lordo e ore", async () => {
    m.p = Object.assign({ ...m.p, isAdmin: false }, {
      actionPolicy: { version: 1, actions: { "can_view_employees.3": { decision: "deny", scope: "company" } } },
    });
    monta();
    expect(await screen.findByText(/24,50/)).toBeTruthy();
    expect(m.rpc.mock.calls.map((c) => c[0])).not.toContain("personale_senza_costo");
  });

  it("«Senza documenti obbligatori» mostra solo chi non li ha, e le frecce della pagina seguono quell'elenco", async () => {
    monta("senzaDocumenti");
    // Ad Anna basta il documento d'identità (non è di cantiere); Carlo non è più attivo.
    expect(screen.getByText("Senza documenti obbligatori (1)")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Apri profilo di Anna Bianchi" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Apri profilo di Luca Verdi" }));
    expect(screen.getByTestId("dove")).toHaveAttribute("data-fila", "b");
  });

  it("cliccando la testa si ordina", async () => {
    monta();
    const nomi = () => screen.getAllByRole("link", { name: /^Apri profilo di/ }).map((b) => b.getAttribute("aria-label"));
    expect(nomi()[0]).toContain("Bianchi");
    fireEvent.click(screen.getByRole("button", { name: "Persona" }));
    expect(nomi()[0]).toContain("Verdi");
  });
});
