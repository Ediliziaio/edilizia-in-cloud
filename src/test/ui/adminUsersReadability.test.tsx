import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { AdminUserSession } from "@/hooks/superadmin/useAdminUsers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import UsersList from "@/pages/admin/UsersList";
import { AdminBreadcrumb } from "@/components/admin/header/AdminBreadcrumb";

const { usersQuery, AZIENDA } = vi.hoisted(() => ({ usersQuery: vi.fn(), AZIENDA: "00000000-0000-4000-8000-0000000000c1" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/hooks/superadmin/useCompanyGroups", () => ({
  useCompanyGroups: () => ({ data: [{ name: "Scavolo", companyIds: ["company-a", "company-b"] }] }),
  useAccountsOverview: () => ({ data: { accounts: 224, with_profile: 213, without_profile: 11, portal: 6, roles: ["company_admin", "customer"], companies: [{ id: AZIENDA, name: "Azienda A", accounts: 5, portal: 0 }, { id: null, name: "Senza azienda", accounts: 13, portal: 0 }] } }),
}));
vi.mock("@/hooks/superadmin/useAdminUserHistory", () => {
  const vuota = () => ({ data: [] as unknown[], isLoading: false, error: null as unknown, refetch: vi.fn() });
  return { useAdminUserCompanies: vuota, useAdminUserLogins: vuota, useAdminUserAudit: vuota, useAdminUserCompanyState: () => ({ data: null as unknown, isLoading: false, error: null as unknown, refetch: vi.fn() }) };
});
vi.mock("@/hooks/superadmin/useAdminUsers", () => ({
  useAdminUsers: (filters: { pageSize?: number }) => {
    if (filters.pageSize === 50) usersQuery(filters);
    return ({ data: { rows: [{ id: "demo", nome: "Persona demo", email: "demo@example.test", azienda_nome: "Azienda demo", ruoli: ["company_admin", "salesperson"], ultimo_accesso: null as string | null, sessioni_attive: 1, tentativi_falliti: 0, bloccato: false }], total: 1 }, isLoading: false });
  },
  useAdminUserSessions: () => ({ data: [] as AdminUserSession[] }),
  useAdminUserActions: () => ({ setBlocked: {}, revokeSessions: {}, resetPassword: {}, correggi: {} }),
}));
beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);
const mostra = () => render(<MemoryRouter initialEntries={["/admin/utenti"]}><UsersList /></MemoryRouter>);

describe("Leggibilità della pagina Utenti", () => {
  it.each(["/admin/utenti", "/admin/utenti/"])("usa il nome corretto nel percorso %s", (path) => {
    render(<MemoryRouter initialEntries={[path]}><AdminBreadcrumb /></MemoryRouter>);
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Utenti");
  });
  it("filtra per azienda, ruolo e gruppo e azzera i filtri", () => {
    mostra();
    fireEvent.click(screen.getByRole("button", { name: /^Filtri utenti/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Azienda accessibile/ }));
    fireEvent.click(screen.getByRole("option", { name: "Azienda A" }));
    changeFormControl(screen.getByLabelText("Ruolo"), { target: { value: "customer" } });
    expect(usersQuery).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: AZIENDA, role: "customer", page: 0 }));
    changeFormControl(screen.getByLabelText("Gruppo aziendale"), { target: { value: "Scavolo" } });
    expect(usersQuery).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: "", group: "Scavolo", role: "customer" }));
    fireEvent.click(screen.getByRole("button", { name: "Azzera ricerca e filtri" }));
    expect(usersQuery).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: "", group: "", role: "", stato: null }));
  });
  it("tiene il riepilogo in un pannello a richiesta", () => {
    mostra();
    expect(screen.getByRole("heading", { name: "Utenti", level: 2 }).closest("section")).toHaveTextContent(/Account\s*224/);
    expect(screen.queryByLabelText("Riepilogo account")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riepilogo" }));
    expect(screen.getByLabelText("Riepilogo account")).toHaveTextContent("224 account totali");
    expect(screen.getByLabelText("Riepilogo account")).toHaveTextContent("11 senza profilo");
  });
  it("mostra ruoli leggibili, stato e numero di sessioni", () => {
    mostra();
    expect(screen.getByText("Amministratore")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByTitle("Amministratore, Venditore")).toBeInTheDocument();
    expect(screen.queryByText("company_admin")).not.toBeInTheDocument();
    expect(screen.getByText("1 sessione attiva")).toBeInTheDocument();
    expect(screen.getByText("Mai entrato")).toBeInTheDocument();
  });
});
