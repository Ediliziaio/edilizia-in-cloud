import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserCompany } from "@/components/admin/users/UserCompany";
import { UserHistory } from "@/components/admin/users/UserHistory";
import type { AdminUserRow, AdminUserSession } from "@/hooks/superadmin/useAdminUsers";

const qa = vi.hoisted(() => ({ aziende: {} as unknown, accessi: {} as unknown, azioni: {} as unknown, stato: {} as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/superadmin/useAdminUserHistory", () => ({
  useAdminUserCompanies: () => qa.aziende, useAdminUserLogins: () => qa.accessi, useAdminUserAudit: () => qa.azioni, useAdminUserCompanyState: () => qa.stato,
}));
const esito = (data: unknown, error: unknown = null) => ({ data, error, isLoading: false, refetch: vi.fn() });
const utente = { id: "u1", nome: "Anna Neri", email: "anna@example.test", telefono: null, azienda_id: "a1", azienda_nome: "Impresa Rossi", ruoli: [], bloccato: false, creato_il: "2026-01-01T10:00:00Z" } as unknown as AdminUserRow;
const azienda = (extra = {}) => ({ id: "a1", status: "active", trial_ends_at: null as string | null, payment_method: "bonifico", subscription_plans: { name: "Pro", price_monthly: 99 }, company_subscriptions: [] as unknown[], ...extra });
const mostraAzienda = () => render(<MemoryRouter><UserCompany utente={utente} /></MemoryRouter>);
const mostraStoria = (sessioni: unknown[] = []) => render(<UserHistory utente={utente} sessioni={sessioni as AdminUserSession[]} sessioniInCaricamento={false} />);

beforeEach(() => { qa.aziende = esito([]); qa.accessi = esito([]); qa.azioni = esito([]); qa.stato = esito(azienda()); });
afterEach(cleanup);

describe("Finestra utente: azienda", () => {
  it("elenca le altre aziende senza ripetere la principale", () => {
    qa.aziende = esito([{ id: "a1", nome: "Impresa Rossi", ruolo: "company_admin", stato: "active" }, { id: "a2", nome: "Impresa Verdi", ruolo: "company_admin", stato: "suspended" }]);
    mostraAzienda();
    expect(screen.getAllByText("Impresa Rossi")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Impresa Verdi" })).toBeInTheDocument();
    expect(screen.getByText(/sospeso/)).toBeInTheDocument();
  });
  it.each([
    ["paga", {}, /Paga.*99/],
    ["è regalata", { payment_method: "comped" }, /Regalato/],
    ["è in prova", { status: "trial" }, /è in prova/],
    ["è scaduta", { status: "expired" }, /^Non paga$/],
  ])("dice se %s", (_nome, extra, testo) => {
    qa.stato = esito(azienda(extra));
    mostraAzienda();
    expect(screen.getByText("Pro")).toBeInTheDocument();
    expect(screen.getByText(testo)).toBeInTheDocument();
  });
  it("mostra quando finisce la prova, solo a chi è in prova", () => {
    const fine = new Date(Date.now() + 5 * 86_400_000).toISOString();
    qa.stato = esito(azienda({ status: "trial", trial_ends_at: fine })); mostraAzienda();
    expect(screen.getByText(/^Ancora 5 giorni/)).toBeInTheDocument();
    cleanup(); qa.stato = esito(azienda({ status: "trial", trial_ends_at: "2026-01-02T00:00:00Z" })); mostraAzienda();
    expect(screen.getByText(/^Finita il/)).toBeInTheDocument();
    cleanup(); qa.stato = esito(azienda({ trial_ends_at: fine })); mostraAzienda();
    expect(screen.queryByText("Prova")).not.toBeInTheDocument();
  });
  it("un errore non diventa «Nessun piano»", () => {
    qa.stato = esito(undefined, Error("x")); mostraAzienda();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare piano e pagamenti");
    expect(screen.queryByText("Nessuno")).not.toBeInTheDocument();
    cleanup(); qa.stato = esito(null); mostraAzienda();
    expect(screen.getByRole("alert")).toHaveTextContent("non visibili con i tuoi permessi");
  });
});

describe("Finestra utente: cronologia", () => {
  it("unisce accessi, azioni e sessioni finite dal più recente, senza quelle attive", () => {
    qa.accessi = esito([{ id: "1", riuscito: true, motivo: null, ip: "203.0.113.7", quando: "2026-12-01T10:00:00Z" }, { id: "2", riuscito: false, motivo: "invalid_credentials", ip: null, quando: "2026-12-01T09:00:00Z" }]);
    qa.azioni = esito([{ id: "3", azione: "block_user", autore: "Marco Blu", motivo: "Contratto finito", quando: "2026-12-02T10:00:00Z" }]);
    mostraStoria([
      { id: "s1", attiva: false, browser: "Safari", sistema: "iOS", ultima_attivita: "2026-12-01T09:30:00Z" },
      { id: "s2", attiva: true, browser: "Chrome", ultima_attivita: "2026-12-03T09:30:00Z" },
    ]);
    const righe = screen.getAllByRole("listitem").map((r) => r.textContent ?? "");
    expect(righe.map((r) => r.split(" · ")[0].replace(/\d.*/, ""))).toEqual(["Account bloccato", "Entrato", "Ultima attività", "Password sbagliata", "Account creato"]);
    expect(righe[0]).toContain("da Marco Blu · Contratto finito");
    expect(screen.queryByText(/Chrome/)).not.toBeInTheDocument();
  });
  it("un errore di una fonte si vede e non nasconde le altre", () => {
    qa.azioni = esito([], Error("x"));
    mostraStoria();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare le azioni degli amministratori");
    expect(screen.getByText("Account creato")).toBeInTheDocument();
  });
  it("mostra i primi movimenti e il resto a richiesta, dicendo che non sono tutti", () => {
    qa.accessi = esito(Array.from({ length: 10 }, (_, i) => ({ id: String(i), riuscito: true, motivo: null as string | null, ip: null as string | null, quando: `2026-12-01T1${i}:00:00Z` })));
    mostraStoria();
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutte (11)" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(11);
    expect(screen.getByText(/solo i movimenti più recenti/)).toBeInTheDocument();
  });
});
