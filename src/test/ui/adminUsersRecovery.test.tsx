import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import UsersList from "@/pages/admin/UsersList";
import type { AdminUsersFilters, AdminUserRow, AdminUserSession } from "@/hooks/superadmin/useAdminUsers";
import { changeFormControl } from "@/test/helpers/changeFormControl";

const AZIENDA = "00000000-0000-4000-8000-0000000000c1";
const qa = vi.hoisted(() => ({
  usersError: false, sessionsError: false, emptyNext: false,
  retry: vi.fn(), retrySessions: vi.fn(), reset: vi.fn(), block: vi.fn(), filters: vi.fn(),
}));
const user: AdminUserRow = { id: "00000000-0000-4000-8000-000000000001", nome: "Persona sintetica", email: "persona@example.test", telefono: null, azienda_id: AZIENDA, azienda_nome: "Azienda sintetica", ruoli: ["company_admin"], bloccato: false, motivo_blocco: null, bloccato_fino: null, tentativi_falliti: 0, ultimo_accesso: "invalid-date", sessioni_attive: 1, creato_il: "2026-01-01T00:00:00Z", totale: 51 };

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/hooks/superadmin/useCompanyGroups", () => ({
  useCompanyGroups: () => ({ data: [{ name: "Gruppo", companyIds: [AZIENDA] }] }),
  useAccountsOverview: () => ({ data: { accounts: 51, with_profile: 51, without_profile: 0, portal: 0, roles: [] as string[], companies: [{ id: AZIENDA, name: "Azienda sintetica", accounts: 51, portal: 0 }] } }),
}));
vi.mock("@/hooks/superadmin/useAdminUserHistory", () => {
  const vuota = () => ({ data: [] as unknown[], isLoading: false, error: null as unknown, refetch: vi.fn() });
  return { useAdminUserCompanies: vuota, useAdminUserLogins: vuota, useAdminUserAudit: vuota, useAdminUserCompanyState: () => ({ data: null as unknown, isLoading: false, error: null as unknown, refetch: vi.fn() }) };
});
vi.mock("@/hooks/superadmin/useAdminUsers", () => ({
  useAdminUsers: (filters: AdminUsersFilters) => {
    if (filters.pageSize === 50) qa.filters(filters);
    const vuota = qa.emptyNext && (filters.page ?? 0) > 0;
    return { data: { rows: vuota ? [] : [user], total: vuota ? 0 : 51 }, isLoading: false, error: qa.usersError ? Error("Synthetic error") : null, refetch: qa.retry };
  },
  useAdminUserSessions: () => ({ data: [] as AdminUserSession[], isLoading: false, error: qa.sessionsError ? Error("Synthetic session error") : null, refetch: qa.retrySessions }),
  useAdminUserActions: () => ({ setBlocked: { mutate: qa.block, isPending: false }, revokeSessions: { mutate: vi.fn(), isPending: false }, resetPassword: { mutate: qa.reset, isPending: false }, correggi: { mutate: vi.fn(), isPending: false } }),
}));

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  qa.usersError = false; qa.sessionsError = false; qa.emptyNext = false;
  qa.retry.mockReset(); qa.retrySessions.mockReset(); qa.reset.mockReset(); qa.block.mockReset(); qa.filters.mockReset();
});
afterEach(cleanup);

const mostra = () => render(<MemoryRouter initialEntries={["/admin/utenti"]}><UsersList /></MemoryRouter>);
const apriScheda = () => fireEvent.click(screen.getByRole("button", { name: "Apri scheda di Persona sintetica" }));

describe("Recupero e sicurezza delle azioni nella directory utenti", () => {
  it("non interpreta un errore come zero account e offre Riprova", () => {
    qa.usersError = true; mostra();
    expect(screen.getByText("Account non disponibili")).toBeInTheDocument();
    expect(screen.queryByText("Mostro 0 utenti")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apri scheda/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova caricamento utenti" }));
    expect(qa.retry).toHaveBeenCalledTimes(1);
  });
  it("permette di tornare indietro quando la pagina richiesta è diventata vuota", () => {
    qa.emptyNext = true; mostra();
    fireEvent.click(screen.getByRole("button", { name: "Pagina utenti successiva" }));
    expect(screen.getByText("Pagina non più disponibile")).toBeInTheDocument();
    expect(screen.queryByText("2 / 1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Torna alla prima pagina" }));
    expect(screen.getByRole("button", { name: "Apri scheda di Persona sintetica" })).toBeInTheDocument();
  });
  it("cambiando azienda rimuove il gruppo precedente", () => {
    mostra();
    fireEvent.click(screen.getByRole("button", { name: /^Filtri utenti/ }));
    changeFormControl(screen.getByLabelText("Gruppo aziendale"), { target: { value: "Gruppo" } });
    fireEvent.click(screen.getByRole("button", { name: /^Azienda accessibile/ }));
    fireEvent.click(screen.getByRole("option", { name: "Azienda sintetica" }));
    expect(qa.filters).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: AZIENDA, group: "", page: 0 }));
  });
  it("una data non valida non blocca l'intero elenco", () => {
    mostra();
    expect(screen.getByText("Data non disponibile")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Cerca utenti" })).toBeInTheDocument();
  });
  it("un errore delle sessioni non dice che non esistono accessi", () => {
    qa.sessionsError = true; mostra();
    apriScheda();
    expect(screen.getByText("Impossibile caricare le sessioni.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova sessioni" }));
    expect(qa.retrySessions).toHaveBeenCalledTimes(1);
  });
  it("il reset richiede conferma e due click simultanei inviano una sola richiesta", () => {
    mostra();
    apriScheda();
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(qa.reset).not.toHaveBeenCalled();
    const submit = screen.getByRole("button", { name: "Reset e invia" });
    act(() => { submit.click(); submit.click(); });
    expect(qa.reset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    act(() => { qa.reset.mock.calls[0][1].onSettled(); });
    fireEvent.click(submit);
    expect(qa.reset).toHaveBeenCalledTimes(2);
    act(() => { qa.reset.mock.calls[1][1].onSuccess(); qa.reset.mock.calls[1][1].onSettled(); });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
  it("il blocco chiude la conferma solo dopo la risposta del server e lascia la scheda aperta", () => {
    mostra();
    apriScheda();
    fireEvent.click(screen.getByRole("button", { name: "Blocca" }));
    expect(qa.block).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Blocca accesso" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    act(() => { qa.block.mock.calls[0][1].onSuccess(); qa.block.mock.calls[0][1].onSettled(); });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Persona sintetica")).toBeInTheDocument();
  });
});
