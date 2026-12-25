import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, Link, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CompaniesList from "@/pages/admin/CompaniesList";
import { EMPTY_FILTERS, type CompanyFilters } from "@/hooks/superadmin/useCompanyFilters";

const qa = vi.hoisted(() => ({ shrink: false, pending: false, query: null as null | { placeholderData?: unknown }, segments: null as CompanyFilters | null, errors: new Set<string>(), retries: [] as string[], legacy: false }));
const company = { id: "synthetic-company", name: "Impresa sintetica", status: "active", sector: "altro", created_at: "invalid-date", trial_ends_at: null as null, subscription_plans: null as null };
const empty: never[] = [];
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_manage_companies: true, super_admin: true, bulk_actions: false, allowed_company_ids: null as null } }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "synthetic-admin" } }), getCachedTokens: () => { throw Error("No credentials allowed"); } }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/useHealthScores", () => ({ useHealthScores: () => ({ data: empty, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/superadmin/useCompanyGroups", () => ({ useCompanyGroups: () => ({ data: empty, isLoading: false }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => false }));
vi.mock("@/components/admin/company/CompaniesKPIStrip", () => ({ CompaniesKPIStrip: (): null => null }));
vi.mock("@/components/admin/company/CompanyQuickActions", () => ({ CompanyQuickActions: (): null => null }));
vi.mock("@/components/admin/company/BulkActionsBar", () => ({ BulkActionsBar: (): null => null }));
vi.mock("@/components/admin/company/CompanySegmentFilters", () => ({ CompanySegmentFilters: ({ filters, onFiltersChange }: { filters: CompanyFilters; onFiltersChange: (value: CompanyFilters) => void }) => {
  qa.segments = filters;
  return <button onClick={() => onFiltersChange({ ...EMPTY_FILTERS, regions: ["Lombardia"] })}>Applica regione sintetica</button>;
} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: new Proxy({}, { get: () => { throw Error("No real API allowed"); } }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: () => { throw Error("No company mutation allowed"); }, isPending: false }),
  useQuery: (options: { queryKey: unknown[]; placeholderData?: (previous: unknown) => unknown; enabled?: boolean }) => {
    const [, update] = useState(0);
    const name = options.queryKey[0]; let data: unknown = {};
    if (name === "admin-companies-full") {
      qa.query = options; const page = options.queryKey[1] as number;
      data = { data: page > 1 ? [] : [company], totalCount: qa.shrink ? 1 : 51, ordinatoDalServer: true };
      if (qa.pending) data = options.placeholderData?.(data);
    } else if (["admin-companies-summary", "admin-companies-health", "admin-companies-reseller-info", "admin-companies-accountant-info", "admin-companies-producer-info", "admin-subscription-plans-list"].includes(String(name))) data = empty;
    if (name === "admin-companies-user-counts-v2") data = { staff: { "synthetic-company": 4 }, customers: { "synthetic-company": 2 }, total: { "synthetic-company": 6 }, mode: qa.legacy ? "total-only" : "split" };
    if (name === "admin-companies-order-stats") data = { "synthetic-company": { count: 7, totalValue: 125, lastOrderDate: null as null } };
    if (name === "admin-companies-last-access") data = { "synthetic-company": "2026-12-01" };
    return { error: qa.errors.has(String(name)) ? Error("Synthetic read error") : null, data, isLoading: qa.pending && name === "admin-companies-full", isFetching: qa.pending && name === "admin-companies-full", isError: false, refetch: () => { qa.retries.push(String(name)); qa.errors.delete(String(name)); update(value => value + 1); } };
  },
}));
beforeEach(() => { localStorage.clear(); qa.shrink = false; qa.pending = false; qa.query = null; qa.segments = null; qa.errors.clear(); qa.retries = []; qa.legacy = false; });
afterEach(cleanup);
function HistoryControls() {
  const location = useLocation(), navigate = useNavigate();
  return <><Link to="/admin/aziende?q=second&status=trial">Vista B sintetica</Link><button onClick={() => navigate(-1)}>Indietro test</button><button onClick={() => navigate(1)}>Avanti test</button><output aria-label="URL corrente">{location.search}</output></>;
}
const show = (url = "/admin/aziende") => render(<MemoryRouter initialEntries={[url]}><HistoryControls /><CompaniesList /></MemoryRouter>);
describe("Aziende: viste e recupero paginazione", () => {
  it("porta ricerca ed elenco davanti alle priorità e mostra le colonne che entrano nella finestra", () => {
    show();
    const search = screen.getByRole("textbox", { name: "Cerca azienda per nome o email" });
    const table = screen.getByRole("table", { name: "Elenco aziende" });
    expect(search.compareDocumentPosition(table)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByText("Indicatori e priorità")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Filtri aziende/ }));
    expect(screen.getByText("Filtra le aziende")).toBeInTheDocument();
    expect(table).toBeInTheDocument();
    const headers = within(table).getAllByRole("columnheader").map(header => header.textContent);
    expect(headers).toContain("Da fare");
    expect(headers).toContain("Canone");
    expect(headers).toContain("Accesso");
    expect(headers.some(header => header?.includes("Staff"))).toBe(false);
  });
  it("aggiorna il vecchio layout predefinito e conserva le colonne personalizzate", () => {
    localStorage.setItem("companies_visible_cols", JSON.stringify(["plan", "mrr", "users", "lastAccess", "health"]));
    const first = show();
    expect(within(screen.getByRole("table", { name: "Elenco aziende" })).queryByRole("columnheader", { name: /Staff/ })).not.toBeInTheDocument();
    first.unmount();
    localStorage.setItem("companies_visible_cols", JSON.stringify(["plan", "mrr", "users"]));
    show();
    expect(within(screen.getByRole("table", { name: "Elenco aziende" })).getByRole("columnheader", { name: /Canone/ })).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Elenco aziende" })).getByRole("columnheader", { name: /Staff/ })).toBeInTheDocument();
  });
  it("il nome resta fermo a sinistra, su un fondo pieno", () => {
    show(); const cella = screen.getAllByText("Impresa sintetica")[0].closest("td");
    expect(cella).toHaveClass("sticky", "left-0", "bg-card");
  });
  it("JSON null nello storage non blocca l'elenco", async () => {
    localStorage.setItem("companies_saved_views", "null"); show();
    await screen.findAllByText("Impresa sintetica");
  });
  it("una pagina che scompare lascia un ritorno con i filtri intatti", async () => {
    show(); await screen.findAllByText("Impresa sintetica"); qa.shrink = true;
    fireEvent.click(screen.getAllByRole("button").filter(button => button.querySelector('.lucide-chevron-right')).at(-1)!);
    await screen.findByText("Pagina non più disponibile");
    fireEvent.click(screen.getByRole("button", { name: "Vai alla pagina 1" }));
    await screen.findAllByText("Impresa sintetica");
  });
  it("salva i segmenti e caricare una vista storica rimuove quelli precedenti", async () => {
    localStorage.setItem("companies_saved_views", JSON.stringify([{ name: "Vista storica", params: "status=active" }])); show();
    fireEvent.click(screen.getByRole("button", { name: /^Filtri aziende/ }));
    fireEvent.click(screen.getByRole("button", { name: "Applica regione sintetica" }));
    fireEvent.click(screen.getByRole("button", { name: "Mostra risultati" }));
    fireEvent.click(screen.getByRole("button", { name: /^Le mie viste/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nome della vista aziende" }), { target: { value: "Regione" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    const stored = JSON.parse(localStorage.getItem("companies_saved_views")!);
    expect(stored.find((view: { name: string }) => view.name === "Regione").segments.regions).toEqual(["Lombardia"]);
    fireEvent.click(screen.getByRole("button", { name: /^Le mie viste/ })); fireEvent.click(screen.getByRole("button", { name: "Vista storica" })); await waitFor(() => expect(screen.getByRole("button", { name: "Le mie viste, scelta: Vista storica" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: /^Filtri aziende/ }));
    await waitFor(() => expect(qa.segments?.regions).toEqual([]));
    fireEvent.click(screen.getByRole("button", { name: "Mostra risultati" }));
    fireEvent.click(screen.getByRole("button", { name: /^Le mie viste/ })); fireEvent.click(screen.getByRole("button", { name: "Regione" })); await waitFor(() => expect(screen.getByRole("button", { name: "Le mie viste, scelta: Regione" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: /^Filtri aziende/ }));
    await waitFor(() => expect(qa.segments?.regions).toEqual(["Lombardia"]));
  });
  it("un errore nei conteggi non visualizza i valori precedenti e riprova solo quella fonte", async () => {
    localStorage.setItem("companies_visible_cols", JSON.stringify(["users", "customers", "orders", "lastAccess"]));
    qa.errors.add("admin-companies-user-counts-v2"); show();
    const table = screen.getByRole("table", { name: "Elenco aziende" });
    const row = within(table).getAllByRole("row")[1];
    expect(within(row).queryByText("4")).not.toBeInTheDocument(); expect(within(row).queryByText("2")).not.toBeInTheDocument();
    expect(within(row).getAllByText("N/D")).toHaveLength(2); expect(within(row).getByText("7")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova dati aziende non disponibili" }));
    await waitFor(() => expect(within(row).getByText("4")).toBeInTheDocument()); expect(qa.retries).toEqual(["admin-companies-user-counts-v2"]);
  });
  it("il formato legacy non inventa staff/clienti zero", () => {
    localStorage.setItem("companies_visible_cols", JSON.stringify(["users", "customers"])); qa.legacy = true; show();
    expect(screen.getByText("È disponibile solo il totale utenti: staff e clienti non sono separati.")).toBeInTheDocument();
    const row = within(screen.getByRole("table", { name: "Elenco aziende" })).getAllByRole("row")[1]; expect(within(row).getAllByText("N/D")).toHaveLength(2);
  });
  it("ultimo accesso fallito non equivale a Mai e riepilogo fallito non equivale a zero aziende", () => {
    qa.errors.add("admin-companies-summary"); qa.errors.add("admin-companies-last-access"); show();
    expect(screen.getByText(/^Riepilogo non disponibile/)).toBeInTheDocument();
    const row = within(screen.getByRole("table", { name: "Elenco aziende" })).getAllByRole("row")[1]; expect(within(row).queryByText("Mai")).not.toBeInTheDocument(); expect(within(row).getByText("N/D")).toBeInTheDocument();
  });
  it("filtri dipendenti da una fonte fallita non mostrano un falso elenco vuoto", async () => {
    qa.errors.add("admin-companies-summary"); show("/admin/aziende?revenue=paying");
    expect(screen.getByRole("alert", { name: "Dati necessari ai filtri non disponibile" })).toBeInTheDocument();
    expect(screen.queryByText("Nessuna azienda trovata")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi filtri e mostra le aziende" })); await screen.findAllByText("Impresa sintetica");
  });
  it("Indietro/Avanti ripristina input e URL senza riscritture del timer precedente", async () => {
    show("/admin/aziende?q=first&status=active");
    const input = screen.getByRole("textbox", { name: "Cerca azienda per nome o email" });
    fireEvent.click(screen.getByRole("link", { name: "Vista B sintetica" })); expect(input).toHaveValue("second");
    fireEvent.change(input, { target: { value: "draft" } }); fireEvent.click(screen.getByRole("button", { name: "Indietro test" }));
    expect(input).toHaveValue("first"); await act(async () => { await new Promise(resolve => setTimeout(resolve, 450)); });
    expect(screen.getByLabelText("URL corrente")).toHaveTextContent("q=first&status=active");
    fireEvent.click(screen.getByRole("button", { name: "Avanti test" })); expect(input).toHaveValue("draft");
    fireEvent.change(input, { target: { value: "" } }); await waitFor(() => expect(screen.getByLabelText("URL corrente")).toHaveTextContent(/^\?status=trial$/));
  });
  it("salva anche una ricerca non ancora inviata al server", () => {
    show(); fireEvent.change(screen.getByRole("textbox", { name: "Cerca azienda per nome o email" }), { target: { value: "rapida" } });
    fireEvent.click(screen.getByRole("button", { name: /^Le mie viste/ })); fireEvent.change(screen.getByRole("textbox", { name: "Nome della vista aziende" }), { target: { value: "Rapida" } }); fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    const saved: { params: string }[] = JSON.parse(localStorage.getItem("companies_saved_views")!); expect(new URLSearchParams(saved[0].params).get("q")).toBe("rapida");
  });
  it("durante il caricamento di un nuovo filtro non espone le righe precedenti", async () => {
    const view = show(); await screen.findAllByText("Impresa sintetica"); qa.pending = true;
    view.rerender(<MemoryRouter><CompaniesList /></MemoryRouter>);
    expect(screen.queryAllByText("Impresa sintetica")).toHaveLength(0);
    expect(qa.query?.placeholderData).toBeUndefined();
  });
});
