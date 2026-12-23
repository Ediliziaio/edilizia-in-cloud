import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import UsersList from "@/pages/admin/UsersList";
import type { AdminUsersFilters, AdminUserRow, AdminUserSession } from "@/hooks/superadmin/useAdminUsers";
import { nomeMotivo } from "@/lib/admin/userDirectory";

const AZIENDA = "00000000-0000-4000-8000-0000000000c1";
const UNO = "00000000-0000-4000-8000-000000000001";
const DUE = "00000000-0000-4000-8000-000000000002";

const qa = vi.hoisted(() => ({
  telefono: false, io: "io", ruolo: "super_admin", rows: [] as unknown[], counts: { bloccati: 3, mai_entrati: 7 } as Record<string, number>,
  countsError: false, sessions: [] as unknown[],
  block: vi.fn(), revoke: vi.fn(), reset: vi.fn(), filters: vi.fn(), rpc: vi.fn(), invoke: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: qa.rpc, functions: { invoke: qa.invoke } } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => qa.telefono }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: qa.io }, role: qa.ruolo, profile: { email: "io@example.test" }, refreshAuth: vi.fn() }) }));
vi.mock("@/hooks/superadmin/useCompanyGroups", () => ({
  useCompanyGroups: () => ({ data: [] as unknown[] }),
  useAccountsOverview: () => ({ data: { accounts: 80, with_profile: 80, without_profile: 0, portal: 0, roles: ["company_admin"], companies: [{ id: AZIENDA, name: "Impresa Rossi", accounts: 2, portal: 0 }] } }),
}));
vi.mock("@/hooks/superadmin/useAdminUserHistory", () => {
  const vuota = () => ({ data: [] as unknown[], isLoading: false, error: null as unknown, refetch: vi.fn() });
  return { useAdminUserCompanies: vuota, useAdminUserLogins: vuota, useAdminUserAudit: vuota, useAdminUserCompanyState: () => ({ data: null as unknown, isLoading: false, error: null as unknown, refetch: vi.fn() }) };
});
vi.mock("@/hooks/superadmin/useAdminUsers", () => ({
  useAdminUsers: (f: AdminUsersFilters, o: { enabled?: boolean } = {}) => {
    if (o.enabled === false) return { data: undefined as unknown, error: null as unknown, isLoading: false };
    if (f.pageSize === 1 && f.stato) {
      return { data: qa.countsError ? undefined : { rows: [] as unknown[], total: qa.counts[f.stato] }, error: qa.countsError ? Error("x") : null, isLoading: false };
    }
    if (f.pageSize === 1) {
      const rows = (qa.rows as AdminUserRow[]).filter((r) => r.id === f.search);
      return { data: { rows, total: rows.length }, error: null as unknown, isLoading: false, refetch: vi.fn() };
    }
    qa.filters(f);
    const rows = (qa.rows as AdminUserRow[]).filter((r) => (f.stato === "bloccati" ? r.bloccato : true));
    return { data: { rows, total: rows.length ? 120 : 0 }, error: null as unknown, isLoading: false, refetch: vi.fn() };
  },
  useAdminUserSessions: () => ({ data: qa.sessions as AdminUserSession[], isLoading: false, error: null as unknown, refetch: vi.fn() }),
  useAdminUserActions: () => ({
    setBlocked: { mutate: qa.block, isPending: false },
    revokeSessions: { mutate: qa.revoke, isPending: false },
    resetPassword: { mutate: qa.reset, isPending: false },
    correggi: { mutate: vi.fn(), isPending: false },
  }),
}));

const persona = (extra: Partial<AdminUserRow> = {}): AdminUserRow => ({
  id: UNO, nome: "Anna Neri", email: "anna@example.test", telefono: "+39 000", azienda_id: AZIENDA, azienda_nome: "Impresa Rossi",
  ruoli: ["company_admin"], bloccato: false, motivo_blocco: null, bloccato_fino: null, tentativi_falliti: 0,
  ultimo_accesso: new Date().toISOString(), sessioni_attive: 0, creato_il: "2026-01-01T00:00:00Z", totale: 120, ...extra,
});

let posizione = "";
let vai: ReturnType<typeof useNavigate>;
function Sonda(): null {
  const { search } = useLocation();
  const navigate = useNavigate();
  useEffect(() => { posizione = search; vai = navigate; }, [search, navigate]);
  return null;
}
const parametri = () => new URLSearchParams(posizione);
const mostra = (indirizzo = "/admin/utenti") => render(
  <MemoryRouter initialEntries={[indirizzo]}><UsersList /><Sonda /></MemoryRouter>,
);
const ultimaRichiesta = () => qa.filters.mock.calls.at(-1)![0] as AdminUsersFilters;
const apri = (nome = "Anna Neri") => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Apri scheda di ${nome}`) }));

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  localStorage.clear();
  qa.telefono = false; qa.io = "io"; qa.ruolo = "super_admin"; qa.countsError = false; qa.sessions = [];
  qa.rows = [persona()];
  qa.block.mockReset(); qa.reset.mockReset(); qa.revoke.mockReset(); qa.filters.mockReset(); qa.rpc.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Utenti: da controllare", () => {
  const daControllare = () => persona({ ultimo_accesso: null, motivi_controllo: ["senza_ruolo", "mai_entrato"], ruoli: [] });
  it("chiede la vista al database e mostra il motivo al posto dello stato", () => {
    qa.rows = [daControllare()]; mostra("/admin/utenti?vista=da_controllare");
    expect(ultimaRichiesta().stato).toBe("da_controllare");
    expect(screen.getByRole("columnheader", { name: "Motivo" })).toBeInTheDocument();
    expect(screen.getByText("Senza ruolo")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
  });
  it("fuori dalla vista resta lo stato, e la scheda spiega tutti i motivi", () => {
    qa.rows = [daControllare()]; mostra();
    expect(screen.queryByText("Senza ruolo")).not.toBeInTheDocument();
    apri();
    expect(screen.getByRole("dialog")).toHaveTextContent(/Non ha nessun ruolo.*non è mai entrato/);
  });
  it("il blocco per tentativi non si spiega due volte", () => {
    qa.rows = [persona({ motivi_controllo: ["troppi_tentativi"], bloccato_fino: new Date(Date.now() + 600_000).toISOString() })];
    mostra("/admin/utenti?vista=da_controllare"); apri();
    expect(screen.getByRole("dialog")).toHaveTextContent("Troppi tentativi di accesso falliti");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("Ha sbagliato troppe volte");
  });
  it("se non c'è nessuno lo dice bene, e un motivo sconosciuto non rompe la pagina", () => {
    qa.rows = []; mostra("/admin/utenti?vista=da_controllare");
    expect(screen.getByText("Nessuno da controllare")).toBeInTheDocument();
    expect(nomeMotivo("motivo_futuro").breve).toBe("Da controllare");
  });
  it("sul telefono il motivo si vede e si sente", () => {
    qa.telefono = true; qa.rows = [daControllare()]; mostra("/admin/utenti?vista=da_controllare");
    expect(screen.getByRole("button", { name: /^Apri scheda di Anna Neri.*Da controllare: Senza ruolo, Mai entrato/ })).toBeInTheDocument();
  });
});

describe("Utenti: colonne a scelta", () => {
  const menu = () => fireEvent.keyDown(screen.getByRole("button", { name: "Colonne visibili" }), { key: "Enter" });
  it("si aggiunge una colonna, resta alla visita dopo e si torna all'automatico", async () => {
    mostra();
    expect(screen.queryByRole("columnheader", { name: "Telefono" })).not.toBeInTheDocument();
    menu(); fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Telefono" }));
    expect(screen.getByRole("columnheader", { name: "Telefono", hidden: true })).toBeInTheDocument();
    cleanup(); mostra();
    expect(screen.getByRole("columnheader", { name: "Telefono" })).toBeInTheDocument();
    expect(screen.getByText("+39 000")).toBeInTheDocument();
    menu(); fireEvent.click(await screen.findByRole("menuitem", { name: /Scegli da solo/ }));
    expect(screen.queryByRole("columnheader", { name: "Telefono", hidden: true })).not.toBeInTheDocument();
    expect(localStorage.getItem("users_visible_cols")).toBeNull();
  });
  it("nome e stato non si possono togliere, una scelta rovinata si ignora", async () => {
    localStorage.setItem("users_visible_cols", '["boh"]'); mostra(); menu();
    expect((await screen.findAllByRole("menuitemcheckbox")).map((v) => v.textContent)).toEqual(["Email", "Telefono", "Azienda", "Ruolo", "Ultimo accesso", "Account creato il"]);
    expect(screen.queryByRole("menuitem", { name: /Scegli da solo/ })).not.toBeInTheDocument();
  });
});

describe("Utenti: viste salvate", () => {
  const leMie = () => fireEvent.click(screen.getByRole("button", { name: /^Le mie viste/ }));
  it("salva filtri e ordine senza pagina né scheda, e li riapre", () => {
    mostra("/admin/utenti?q=anna&vista=attivi&ordine=nome&pagina=2");
    leMie();
    fireEvent.change(screen.getByRole("textbox", { name: "Nome della vista utenti" }), { target: { value: "Anne attive" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(JSON.parse(localStorage.getItem("users_saved_views")!)).toEqual([{ name: "Anne attive", params: "q=anna&vista=attivi&ordine=nome" }]);
    expect(screen.getByRole("button", { name: "Le mie viste, scelta: Anne attive" })).toBeInTheDocument();
    cleanup(); mostra("/admin/utenti?vista=bloccati&ruolo=customer");
    leMie(); fireEvent.click(screen.getByRole("button", { name: "Anne attive" }));
    expect(Object.fromEntries(parametri())).toEqual({ q: "anna", vista: "attivi", ordine: "nome" });
    expect(screen.getByRole("textbox", { name: "Cerca utenti" })).toHaveValue("anna");
    leMie(); fireEvent.click(screen.getByRole("button", { name: "Rimuovi vista Anne attive" }));
    expect(localStorage.getItem("users_saved_views")).toBe("[]");
  });
  it("senza niente di scelto spiega come fare", () => {
    mostra(); leMie();
    expect(screen.getByText(/imposta prima una ricerca/)).toBeInTheDocument();
  });
});
