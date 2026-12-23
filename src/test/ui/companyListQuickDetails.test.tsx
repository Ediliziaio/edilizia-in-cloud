import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CompanyExpandedRow } from "@/components/admin/company/CompanyExpandedRow";
vi.mock("@/components/admin/company/CompanyTagsCell", () => ({ CompanyTagsCell: (): null => null }));
vi.mock("@/components/admin/company/NotaRapida", () => ({ NotaRapida: (): null => null }));
const persone = vi.hoisted(() => ({ righe: [] as Record<string, unknown>[] }));
const anagrafica = vi.hoisted(() => ({ valore: {} as Record<string, unknown> }));
vi.mock("@/hooks/superadmin/useAnagraficaCliente", () => ({ useAnagraficaCliente: () => anagrafica.valore }));
vi.mock("@/hooks/superadmin/useAdminUsers", () => ({ useAdminUsers: () => ({ data: { rows: persone.righe, total: persone.righe.length }, isLoading: false, error: null as unknown, refetch: vi.fn() }) }));
beforeEach(() => { persone.righe = []; anagrafica.valore = { data: { phone: null, vat_number: null, pec: null, sdi_code: null, legal_city: null }, isLoading: false, error: null, refetch: vi.fn() }; });
afterEach(cleanup);
const mostra = (company: Record<string, unknown>) => render(<MemoryRouter><CompanyExpandedRow company={{ id: "demo", status: "active", ...company }} lista="sort=mrr" ordersAvailable={false} tags={[]} /></MemoryRouter>);
const open = (limit: number | null) => render(<MemoryRouter><CompanyExpandedRow company={{id:"demo",status:"active"}} planLimits={{max_orders:limit,max_users:limit}} orderStats={{count:0,totalValue:0,lastOrderDate:null}} tags={[]} /></MemoryRouter>);
describe("Limiti nel riepilogo azienda", () => {
  it("distingue un limite assente da un piano illimitato", () => {
    open(null);
    expect(screen.getAllByText(/Limite non specificato/)).toHaveLength(2);
    expect(screen.queryByText(/Illimitati/)).not.toBeInTheDocument();
  });
  it("mostra illimitati senza rapporti negativi", () => {
    open(-1);
    expect(screen.getAllByText(/Illimitati/)).toHaveLength(2);
    expect(screen.queryByText(/\/-1/)).not.toBeInTheDocument();
  });
  it("non presenta il limite zero come illimitato", () => {
    open(0);
    expect(screen.getAllByText(/0 · bloccati/)).toHaveLength(2);
    expect(screen.queryByText(/Illimitati/)).not.toBeInTheDocument();
  });
});

describe("Dettaglio che si apre sotto il cliente", () => {
  it("riconosce bonifico e regalato, non li chiama «non impostato»", () => {
    mostra({ payment_method: "bonifico" });
    expect(screen.getByText("Bonifico")).toBeInTheDocument();
    cleanup();
    mostra({ payment_method: "comped" });
    expect(screen.getByText("Regalato")).toBeInTheDocument();
    expect(screen.queryByText(/Manca il metodo/)).not.toBeInTheDocument();
  });
  it("una prova finita è finita, senza giorni negativi, e porta alla scheda giusta", () => {
    mostra({ status: "trial", payment_method: "none", trial_ends_at: new Date(Date.now() - 5 * 86_400_000).toISOString() });
    const azione = screen.getByRole("link", { name: /Prova finita/ });
    expect(azione).toHaveAttribute("href", "/admin/aziende/demo?list=sort%3Dmrr&tab=abbonamento");
    expect(screen.queryByText(/-\d/)).not.toBeInTheDocument();
  });
  it("dice quali contatti mancano; per la fattura basta il codice SDI", () => {
    anagrafica.valore = { ...anagrafica.valore, data: { phone: "+39 333 1", vat_number: null, pec: null, sdi_code: "ABC1234", legal_city: "Bari" } };
    mostra({ payment_method: "stripe" });
    expect(screen.getByText("Mancano:").parentElement).toHaveTextContent("Mancano: partita IVA");
    expect(screen.getByRole("link", { name: "Chiama" })).toHaveAttribute("href", "tel:+393331");
  });
  it("se i contatti non si leggono non dice che mancano", () => {
    anagrafica.valore = { data: undefined, isLoading: false, error: new Error("rete"), refetch: vi.fn() };
    mostra({ payment_method: "stripe" });
    expect(screen.getByText(/Contatti non disponibili/)).toBeInTheDocument();
    expect(screen.queryByText("Mancano:")).not.toBeInTheDocument();
  });
  it("non mostra voci a zero quando il punteggio c'è ma il dettaglio no", () => {
    const serverHealth = { company_id: "demo", score: 21, health: "critical", login_score: 0, orders_score: 0, features_score: 0, team_score: 0, engagement_score: 0 } as never;
    render(<MemoryRouter><CompanyExpandedRow company={{ id: "demo", status: "active" }} healthData={{ score: 21, order_count: 0, user_count: 1, has_customers: false, has_staff: false, serverHealth }} tags={[]} /></MemoryRouter>);
    expect(screen.getByText(/dettaglio del punteggio non è disponibile/)).toBeInTheDocument();
    expect(screen.queryByText("0/25")).not.toBeInTheDocument();
  });
});
describe("Persone nel dettaglio", () => {
  it("distingue lo staff dai clienti del portale", () => {
    render(<MemoryRouter><CompanyExpandedRow company={{ id: "demo", status: "active" }} staffCount={0} portalCount={7} ordersAvailable={false} tags={[]} /></MemoryRouter>);
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "0 staff, 7 clienti del portale")).toBeInTheDocument();
  });
  it("elenca chi può entrare con il suo ultimo accesso", () => {
    persone.righe = [
      { id: "u1", nome: "Anna Neri", email: "anna@example.test", ruoli: ["company_admin"], ultimo_accesso: new Date(Date.now() - 3 * 86_400_000).toISOString(), creato_il: "2026-01-01T00:00:00Z" },
      { id: "u2", nome: "Bruno Blu", email: "bruno@example.test", ruoli: [], ultimo_accesso: null, creato_il: new Date(Date.now() - 20 * 86_400_000).toISOString() },
    ];
    mostra({ payment_method: "stripe" });
    expect(screen.getByRole("link", { name: /Anna Neri.*3gg fa/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Bruno Blu.*Mai, da 20gg/ })).toBeInTheDocument();
  });
});
