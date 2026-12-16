import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UsersList from "@/pages/admin/UsersList";
import type { AdminUsersFilters, AdminUserRow, AdminUserSession } from "@/hooks/superadmin/useAdminUsers";
import { changeFormControl } from "@/test/helpers/changeFormControl";

const qa = vi.hoisted(() => ({
  usersError: false, sessionsError: false, emptyNext: false, resetPending: false,
  retry: vi.fn(), retrySessions: vi.fn(), reset: vi.fn(), block: vi.fn(), filters: vi.fn(),
}));
const user: AdminUserRow = { id: "synthetic-user", nome: "Persona sintetica", email: "persona@example.test", telefono: null, azienda_id: "company", azienda_nome: "Azienda sintetica", ruoli: ["company_admin"], bloccato: false, motivo_blocco: null, bloccato_fino: null, tentativi_falliti: 0, ultimo_accesso: "invalid-date", sessioni_attive: 1, creato_il: "2026-01-01T00:00:00Z", totale: 51 };
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/superadmin/useCompanyGroups", () => ({
  useCompanyGroups: () => ({ data: [{ name: "Gruppo", companyIds: ["company"] }] }),
  useAccountsOverview: () => ({ data: { accounts: 51, with_profile: 51, without_profile: 0, portal: 0, roles: [] as string[], companies: [{ id: "company", name: "Azienda sintetica", accounts: 51, portal: 0 }] } }),
}));
vi.mock("@/hooks/superadmin/useAdminUsers", () => ({
  useAdminUsers: (filters: AdminUsersFilters) => {
    qa.filters(filters);
    return { data: { rows: qa.emptyNext && (filters.page ?? 0) > 0 ? [] : [user], total: qa.emptyNext && (filters.page ?? 0) > 0 ? 0 : 51 }, isLoading: false, isFetching: false, error: qa.usersError ? Error("Synthetic error") : null, refetch: qa.retry };
  },
  useAdminUserSessions: () => ({ data: [] as AdminUserSession[], isLoading: false, error: qa.sessionsError ? Error("Synthetic session error") : null, refetch: qa.retrySessions }),
  useAdminUserActions: () => ({ setBlocked: { mutate: qa.block, isPending: false }, revokeSessions: { mutate: vi.fn(), isPending: false }, resetPassword: { mutate: qa.reset, isPending: qa.resetPending } }),
}));
beforeEach(() => {
  qa.usersError = false; qa.sessionsError = false; qa.emptyNext = false; qa.resetPending = false;
  qa.retry.mockReset(); qa.retrySessions.mockReset(); qa.reset.mockReset(); qa.block.mockReset(); qa.filters.mockReset();
});
afterEach(cleanup);

describe("Recupero e sicurezza delle azioni nella directory utenti", () => {
  it("non interpreta un errore come zero account e offre Riprova", () => {
    qa.usersError = true; render(<UsersList />);
    expect(screen.getByText("Account non disponibili")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apri scheda/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova caricamento utenti" }));
    expect(qa.retry).toHaveBeenCalledTimes(1);
  });
  it("permette di tornare indietro quando l'ultima pagina diventa vuota", () => {
    qa.emptyNext = true; render(<UsersList />);
    fireEvent.click(screen.getByRole("button", { name: "Pagina utenti successiva" }));
    expect(qa.filters).toHaveBeenLastCalledWith(expect.objectContaining({page:0}));
    expect(screen.queryByText("Pagina 2 di 1")).not.toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Apri scheda di Persona sintetica" })).toBeInTheDocument();
  });
  it("cambiando azienda rimuove il gruppo precedente", () => {
    render(<UsersList />);
    changeFormControl(screen.getByLabelText("Gruppo aziendale"), { target: { value: "Gruppo" } });
    changeFormControl(screen.getByLabelText("Azienda accessibile"), { target: { value: "company" } });
    expect(qa.filters).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: "company", group: "", page: 0 }));
  });
  it("una data non valida non blocca l'intero elenco", () => {
    render(<UsersList />);
    expect(screen.getByText("Data non disponibile")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Cerca utenti" })).toBeInTheDocument();
  });
  it("un errore delle sessioni non dice che non esistono accessi", () => {
    qa.sessionsError = true; render(<UsersList />);
    fireEvent.click(screen.getByRole("button", { name: "Apri scheda di Persona sintetica" }));
    expect(screen.getByText("Impossibile caricare le sessioni.")).toBeInTheDocument();
    expect(screen.queryByText("Nessun accesso registrato.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova sessioni" }));
    expect(qa.retrySessions).toHaveBeenCalledTimes(1);
  });
  it("il reset richiede conferma e due click simultanei inviano una sola richiesta", () => {
    render(<UsersList />);
    fireEvent.click(screen.getByRole("button", { name: "Apri scheda di Persona sintetica" }));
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
  it("bloccare un utente chiude la scheda solo dopo conferma del server simulato", () => {
    render(<UsersList />);
    fireEvent.click(screen.getByRole("button", { name: "Apri scheda di Persona sintetica" }));
    fireEvent.click(screen.getByRole("button", { name: "Blocca" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(qa.block).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Motivo del blocco"),{target:{value:"Prova locale"}});
    fireEvent.click(screen.getByRole("button",{name:"Conferma"}));
    act(() => qa.block.mock.calls[0][1].onSuccess());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
