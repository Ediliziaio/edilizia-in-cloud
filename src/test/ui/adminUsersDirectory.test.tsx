import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import UsersList from "@/pages/admin/UsersList";
import type { AdminUsersFilters, AdminUserRow, AdminUserSession } from "@/hooks/superadmin/useAdminUsers";
import { escapeRicerca, leggiFiltri } from "@/lib/admin/userDirectory";
import { ruoloDiIngresso } from "@/hooks/superadmin/useAccediComeUtente";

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

const apriViste = () => fireEvent.keyDown(screen.getByRole("button", { name: /^Vista utenti/ }), { key: "Enter" });
const vociVista = () => { apriViste(); return screen.getAllByRole("menuitemcheckbox").map((v) => v.textContent); };
const scegliVista = (nome: string) => { apriViste(); fireEvent.click(screen.getByRole("menuitemcheckbox", { name: new RegExp(`^${nome}`) })); };

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  qa.telefono = false; qa.io = "io"; qa.ruolo = "super_admin"; qa.countsError = false; qa.sessions = [];
  qa.rows = [persona()];
  qa.block.mockReset(); qa.reset.mockReset(); qa.revoke.mockReset(); qa.filters.mockReset(); qa.rpc.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Utenti: stato nell'indirizzo", () => {
  it("ripristina ricerca, vista, filtri e pagina da un link", () => {
    mostra(`/admin/utenti?q=anna&vista=attivi&azienda=${AZIENDA}&ruolo=company_admin&pagina=2`);
    expect(ultimaRichiesta()).toMatchObject({ search: "anna", stato: "attivi", companyId: AZIENDA, role: "company_admin", page: 1 });
    expect(screen.getByRole("textbox", { name: "Cerca utenti" })).toHaveValue("anna");
    expect(screen.getByRole("button", { name: "Vista utenti: Attivi" })).toBeInTheDocument();
    expect(screen.getByText("Mostro 51–100 di 120 utenti")).toBeInTheDocument();
  });
  it("indietro e avanti ripristinano il filtro precedente", () => {
    mostra();
    fireEvent.click(screen.getByRole("button", { name: /^Bloccati/ }));
    expect(parametri().get("vista")).toBe("bloccati");
    act(() => { vai(-1); });
    expect(ultimaRichiesta().stato).toBeNull();
    act(() => { vai(1); });
    expect(ultimaRichiesta().stato).toBe("bloccati");
  });
  it("ignora valori non validi senza errori", () => {
    mostra("/admin/utenti?vista=boh&pagina=-3&azienda=xyz&ruolo=%3Cx%3E&utente=123");
    expect(ultimaRichiesta()).toMatchObject({ stato: null, page: 0, companyId: "", role: "" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(leggiFiltri(new URLSearchParams(`azienda=${AZIENDA}&gruppo=Nord&pagina=0`))).toMatchObject({ gruppo: "", pagina: 1 });
  });
  it("ricerca e filtro ravvicinati non si perdono e si riparte da pagina 1", () => {
    vi.useFakeTimers();
    mostra("/admin/utenti?pagina=2");
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca utenti" }), { target: { value: "neri" } });
    // Mentre si scrive le righe vecchie non sono azionabili.
    expect(screen.queryByRole("button", { name: /Apri scheda/ })).not.toBeInTheDocument();
    scegliVista("Attivi");
    act(() => { vi.advanceTimersByTime(500); });
    expect(parametri().get("q")).toBe("neri");
    expect(parametri().get("vista")).toBe("attivi");
    expect(parametri().get("pagina")).toBeNull();
  });
  it("la ricerca scritta sostituisce la voce di cronologia dopo una pausa", () => {
    vi.useFakeTimers();
    mostra();
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca utenti" }), { target: { value: "anna" } });
    expect(parametri().get("q")).toBeNull();
    act(() => { vi.advanceTimersByTime(400); });
    expect(parametri().get("q")).toBe("anna");
    expect(ultimaRichiesta().search).toBe("anna");
  });
  it("mostra i conteggi solo senza altri filtri e mai uno zero inventato", () => {
    mostra();
    expect(screen.getByRole("button", { name: "Bloccati 3" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mai entrati 7" })).toBeInTheDocument();
    cleanup();
    mostra("/admin/utenti?q=anna");
    expect(screen.queryByRole("button", { name: /^Bloccati/ })).not.toBeInTheDocument();
    expect(vociVista()).toContain("Bloccati");
    cleanup();
    qa.countsError = true;
    mostra();
    expect(screen.queryByRole("button", { name: /^Bloccati/ })).not.toBeInTheDocument();
    expect(vociVista()).toContain("Bloccati");
  });
});

describe("Utenti: scheda e azioni", () => {
  it("indietro chiude la scheda, la chiusura con la X non lascia cronologia rotta", () => {
    mostra("/admin/utenti?vista=attivi");
    apri();
    expect(parametri().get("utente")).toBe(UNO);
    act(() => { vai(-1); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    apri();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /close|chiudi/i }));
    expect(parametri().get("utente")).toBeNull();
    expect(parametri().get("vista")).toBe("attivi");
    act(() => { vai(1); });
    expect(parametri().get("utente")).toBe(UNO);
  });
  it("chiudendo restituisce il focus a conferma e riga di partenza", async () => {
    mostra();
    apri();
    const blocca = screen.getByRole("button", { name: "Blocca" });
    blocca.focus();
    fireEvent.click(blocca);
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(blocca).toHaveFocus());
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /close|chiudi/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Apri scheda di Anna Neri" })).toHaveFocus());
  });
  it("apre la scheda da link diretto anche se la persona non è nell'elenco", () => {
    qa.rows = [persona({ id: DUE, nome: "Bruno Blu", bloccato: false })];
    mostra(`/admin/utenti?vista=bloccati&utente=${DUE}`);
    const scheda = screen.getByRole("dialog");
    expect(within(scheda).getByText("Bruno Blu")).toBeInTheDocument();
    expect(within(scheda).getByRole("link", { name: "Impresa Rossi" })).toHaveAttribute("href", `/admin/aziende/${AZIENDA}`);
    fireEvent.click(within(scheda).getByRole("button", { name: /close|chiudi/i }));
    expect(parametri().get("utente")).toBeNull();
  });
  it("dice «non trovato» per un link a un utente che non esiste", () => {
    mostra(`/admin/utenti?utente=${DUE}`);
    expect(screen.getByText(/Utente non trovato/)).toBeInTheDocument();
  });
  it("il blocco chiede conferma, manda il motivo una volta sola e in errore lo conserva", () => {
    mostra();
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Blocca" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("tutti i suoi dispositivi vengono disconnessi");
    const campo = screen.getByLabelText("Motivo (facoltativo)");
    fireEvent.change(campo, { target: { value: "  Non lavora più qui " } });
    const conferma = screen.getByRole("button", { name: "Blocca accesso" });
    act(() => { conferma.click(); conferma.click(); });
    expect(qa.block).toHaveBeenCalledTimes(1);
    expect(qa.block.mock.calls[0][0]).toEqual({ userId: UNO, blocked: true, reason: "Non lavora più qui" });
    act(() => { qa.block.mock.calls[0][1].onSettled(); });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(campo).toHaveValue("  Non lavora più qui ");
  });
  it("senza motivo usa il testo predefinito", () => {
    mostra();
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Blocca" }));
    fireEvent.click(screen.getByRole("button", { name: "Blocca accesso" }));
    expect(qa.block.mock.calls[0][0].reason).toBe("Bloccato dall'amministratore");
  });
  it("non permette di bloccare il proprio account", () => {
    qa.io = UNO;
    mostra();
    apri();
    expect(screen.getByRole("button", { name: "Blocca" })).toBeDisabled();
    expect(screen.getByText("È il tuo account: non puoi bloccarlo.")).toBeInTheDocument();
  });
  it("un blocco temporaneo è leggibile e si può sbloccare con conferma", () => {
    qa.rows = [persona({ bloccato_fino: new Date(Date.now() + 3_600_000).toISOString(), tentativi_falliti: 5 })];
    mostra();
    expect(screen.getByText("Blocco temporaneo")).toBeInTheDocument();
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Sblocca" }));
    expect(qa.block).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sblocca accesso" }));
    expect(qa.block.mock.calls[0][0]).toEqual({ userId: UNO, blocked: false });
  });
  it("chiude una sola sessione attiva, dopo conferma", () => {
    qa.sessions = [
      { id: "s1", browser: null, sistema: null, dispositivo: null, ip: null, azienda_nome: null, ultima_attivita: null, attiva: true, collegata: true, motivo_revoca: null },
      { id: "s3", browser: "Chrome", sistema: null, dispositivo: null, ip: null, azienda_nome: null, ultima_attivita: null, attiva: true, collegata: false, motivo_revoca: null },
      { id: "s2", browser: "Safari", sistema: "iOS", dispositivo: null, ip: null, azienda_nome: null, ultima_attivita: null, attiva: false, motivo_revoca: null },
    ];
    mostra();
    apri();
    expect(screen.getByText("Browser e sistema non sono stati registrati.")).toBeInTheDocument();
    const chiudi = screen.getAllByRole("button", { name: /^Chiudi la sessione/ });
    expect(chiudi).toHaveLength(1);
    expect(screen.getByText(/Non si può chiudere da sola/)).toBeInTheDocument();
    fireEvent.click(chiudi[0]);
    expect(qa.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Chiudi sessione" }));
    expect(qa.revoke.mock.calls[0][0]).toEqual({ userId: UNO, sessionId: "s1" });
  });
});

describe("Utenti: accedi come utente", () => {
  it("chiede conferma e chiama il server una volta sola con l'email giusta", async () => {
    qa.invoke.mockReset(); qa.invoke.mockResolvedValue({ data: null, error: Error("prova") });
    mostra(); apri();
    fireEvent.click(screen.getByRole("button", { name: "Accedi come utente" }));
    expect(qa.invoke).not.toHaveBeenCalled();
    const conferma = screen.getByRole("button", { name: "Accedi" });
    await act(async () => { conferma.click(); conferma.click(); });
    expect(qa.invoke).toHaveBeenCalledTimes(1);
    expect(qa.invoke).toHaveBeenCalledWith("sign-in-as-user", { body: { email: "anna@example.test" } });
    // Accesso non riuscito: la conferma resta aperta.
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
  it("non compare per lo staff né sul proprio account, e per un bloccato dice perché no", () => {
    qa.ruolo = "platform_support"; mostra(); apri();
    expect(screen.queryByRole("button", { name: "Accedi come utente" })).not.toBeInTheDocument();
    cleanup(); qa.ruolo = "super_admin"; qa.io = UNO; mostra(); apri();
    expect(screen.queryByRole("button", { name: "Accedi come utente" })).not.toBeInTheDocument();
    cleanup(); qa.io = "io"; qa.rows = [persona({ bloccato: true })]; mostra(); apri();
    expect(screen.getByRole("button", { name: "Accedi come utente" })).toBeDisabled();
    expect(screen.getByText(/prima sbloccala/)).toBeInTheDocument();
  });
  it("con più ruoli entra nell'area di lavoro", () => {
    expect(ruoloDiIngresso(["customer", "employee"])).toBe("employee");
    expect(ruoloDiIngresso(["accountant", "company_admin"])).toBe("company_admin");
    expect(ruoloDiIngresso(["sconosciuto"])).toBeNull();
  });
});

describe("Utenti: ordinamento", () => {
  it("clic sul titolo ordina sul server, il secondo clic gira, e si riparte da pagina 1", () => {
    mostra("/admin/utenti?pagina=2");
    expect(ultimaRichiesta()).toMatchObject({ ordine: "accesso", verso: "desc" });
    fireEvent.click(screen.getByRole("button", { name: "Persona" }));
    expect(ultimaRichiesta()).toMatchObject({ ordine: "nome", verso: "asc", page: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Persona" }));
    expect(ultimaRichiesta()).toMatchObject({ ordine: "nome", verso: "desc" });
    fireEvent.click(screen.getByRole("button", { name: "Accesso" }));
    expect(parametri().toString()).toBe("");
    expect(leggiFiltri(new URLSearchParams("ordine=boh&verso=su"))).toMatchObject({ ordine: "accesso", verso: "desc" });
  });
});

describe("Utenti: reset password", () => {
  it.each([
    ["un Superadmin", { ruoli: ["super_admin"] }, /Superadmin non si reimposta/],
    ["chi non ha ruoli", { ruoli: null }, /Senza un ruolo/],
    ["chi non ha email", { email: null }, /Senza email/],
  ])("non si offre per %s e dice perché", (_chi, extra, motivo) => {
    qa.rows = [persona(extra as Partial<AdminUserRow>)];
    mostra();
    apri();
    expect(screen.getByRole("button", { name: "Reset password" })).toBeDisabled();
    expect(screen.getByText(motivo)).toBeInTheDocument();
  });
  it("se il server rifiuta conserva il motivo vero", async () => {
    qa.invoke.mockResolvedValue({ error: Object.assign(Error("Edge Function returned a non-2xx status code"), { context: { json: async () => ({ error: "Accesso al portale spento" }) } }) });
    const reale = await vi.importActual<typeof import("@/hooks/superadmin/useAdminUsers")>("@/hooks/superadmin/useAdminUsers");
    const { result } = renderHook(() => reale.useAdminUserActions(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
    });
    await expect(result.current.resetPassword.mutateAsync({ userId: UNO })).rejects.toThrow("Accesso al portale spento");
  });
});

const menu = (nome = "Anna Neri") => fireEvent.keyDown(screen.getByRole("button", { name: `Azioni per ${nome}` }), { key: "Enter" });

describe("Utenti: azioni sulla riga", () => {
  it("accede con un clic dalla riga, con conferma e senza aprire la scheda", async () => {
    qa.invoke.mockReset(); qa.invoke.mockResolvedValue({ data: null, error: Error("prova") });
    mostra();
    fireEvent.click(screen.getByRole("button", { name: "Accedi come Anna Neri" }));
    expect(parametri().get("utente")).toBeNull();
    expect(qa.invoke).not.toHaveBeenCalled();
    await act(async () => { screen.getByRole("button", { name: "Accedi" }).click(); });
    expect(qa.invoke).toHaveBeenCalledWith("sign-in-as-user", { body: { email: "anna@example.test" } });
  });
  it("blocca dal menu con la stessa conferma del popup e restituisce il focus", async () => {
    mostra(); menu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Blocca" }));
    expect(parametri().get("utente")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Blocca accesso" }));
    expect(qa.block.mock.calls[0][0]).toEqual({ userId: UNO, blocked: true, reason: "Bloccato dall'amministratore" });
    act(() => { qa.block.mock.calls[0][1].onSuccess(); qa.block.mock.calls[0][1].onSettled(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Azioni per Anna Neri" })).toHaveFocus());
  });
  it("sul proprio account non si entra né ci si blocca, e un bloccato si sblocca", async () => {
    qa.io = UNO; mostra();
    expect(screen.getByRole("button", { name: "Accedi come Anna Neri" })).toBeDisabled();
    menu();
    expect(await screen.findByRole("menuitem", { name: /^Blocca/ })).toHaveAttribute("aria-disabled", "true");
    cleanup(); qa.io = "io"; qa.rows = [persona({ bloccato: true })]; mostra(); menu();
    expect(await screen.findByRole("menuitem", { name: "Sblocca" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /^Blocca/ })).not.toBeInTheDocument();
  });
  it("lo staff può solo copiare l'email", async () => {
    qa.ruolo = "platform_support"; mostra();
    expect(screen.queryByRole("button", { name: /^Accedi come/ })).not.toBeInTheDocument();
    menu();
    expect((await screen.findAllByRole("menuitem")).map((v) => v.textContent)).toEqual(["Copia email"]);
  });
});

describe("Utenti: chi non è mai entrato", () => {
  const mai = (extra: Partial<AdminUserRow> = {}) => persona({ ultimo_accesso: null, creato_il: new Date(Date.now() - 45 * 86_400_000).toISOString(), ...extra });
  it("dice da quanto aspetta e rimanda l'accesso dalla riga", () => {
    qa.rows = [mai()]; mostra("/admin/utenti?vista=mai_entrati");
    expect(screen.getByText("Mai, da 45gg")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rimanda accesso a Anna Neri" }));
    expect(qa.reset).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("anna@example.test");
    fireEvent.click(screen.getByRole("button", { name: "Rimanda accesso" }));
    expect(qa.reset.mock.calls[0][0]).toEqual({ userId: UNO, rimanda: true });
  });
  it("a un bloccato non si rimanda, e fuori dalla vista il pulsante sta nel menu", async () => {
    qa.rows = [mai({ bloccato: true })]; mostra("/admin/utenti?vista=mai_entrati");
    expect(screen.getByRole("button", { name: /^Rimanda accesso a/ })).toBeDisabled();
    cleanup(); qa.rows = [mai()]; mostra();
    expect(screen.queryByRole("button", { name: /^Rimanda accesso a/ })).not.toBeInTheDocument();
    menu();
    expect(await screen.findByRole("menuitem", { name: "Rimanda accesso" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Reset password" })).not.toBeInTheDocument();
  });
  it("su telefono il pulsante c'è solo in questa vista", () => {
    qa.telefono = true; qa.rows = [mai()]; mostra("/admin/utenti?vista=mai_entrati");
    expect(screen.getByRole("button", { name: "Rimanda accesso a Anna Neri" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /aspetta da 45 giorni/ })).toBeInTheDocument();
    cleanup(); mostra();
    expect(screen.queryByRole("button", { name: /^Rimanda accesso a/ })).not.toBeInTheDocument();
  });
  it("il server riceve la richiesta di primo accesso", async () => {
    qa.invoke.mockReset(); qa.invoke.mockResolvedValue({ error: null });
    const reale = await vi.importActual<typeof import("@/hooks/superadmin/useAdminUsers")>("@/hooks/superadmin/useAdminUsers");
    const { result } = renderHook(() => reale.useAdminUserActions(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
    });
    await act(async () => { await result.current.resetPassword.mutateAsync({ userId: UNO, rimanda: true }); });
    expect(qa.invoke).toHaveBeenCalledWith("reset-customer-password", { body: { userId: UNO, rimanda_accesso: true } });
  });
});

describe("Utenti: cambio pagina", () => {
  it("porta il focus in cima all'elenco", () => {
    mostra();
    fireEvent.click(screen.getByRole("button", { name: "Pagina utenti successiva" }));
    expect(parametri().get("pagina")).toBe("2");
    expect(document.activeElement).toHaveTextContent(/^Mostro 51–100 di 120/);
  });
});

describe("Utenti: telefono", () => {
  it("usa schede con un solo comando ciascuna, senza tabella", () => {
    qa.telefono = true;
    mostra();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const scheda = screen.getByRole("button", { name: /^Apri scheda di Anna Neri\. Attivo\. Amministratore\. Impresa Rossi\. Ultimo accesso/ });
    expect(scheda).toHaveTextContent("Impresa Rossi");
    expect(scheda).toHaveTextContent("Attivo");
    expect(scheda.querySelector("button, a, input")).toBeNull();
    expect(screen.getByRole("button", { name: "Pagina utenti successiva" })).toHaveClass("h-11", "w-11");
    apri();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
  it("senza nome usa l'email una volta sola", () => {
    qa.rows = [persona({ nome: null })];
    mostra();
    expect(screen.getAllByText("anna@example.test")).toHaveLength(1);
  });
});

describe("Utenti: richiesta al server", () => {
  it("tratta % _ e \\ come testo e lascia intatti gli id", async () => {
    expect(escapeRicerca("a_b%c\\d")).toBe("a\\_b\\%c\\\\d");
    expect(escapeRicerca(UNO)).toBe(UNO);
    qa.rpc.mockResolvedValue({ data: [], error: null });
    const reale = await vi.importActual<typeof import("@/hooks/superadmin/useAdminUsers")>("@/hooks/superadmin/useAdminUsers");
    const client = new QueryClient();
    renderHook(() => reale.useAdminUsers({ search: " mario_rossi " }), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await waitFor(() => expect(qa.rpc).toHaveBeenCalledWith("admin_search_directory_users", expect.objectContaining({ p_search: "mario\\_rossi" })));
  });
});
