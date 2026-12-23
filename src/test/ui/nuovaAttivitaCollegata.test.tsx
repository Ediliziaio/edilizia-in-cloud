import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { RelatedTasks } from "@/components/attivita/TaskDocuments";

const id = "aaaa1111-2222-4333-8444-555555555555";
const state = vi.hoisted(() => ({ access: {} as Record<string, boolean>, dialog: vi.fn(), contains: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, effectiveCompany: { id: "c" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => state.access }));
vi.mock("@/components/attivita/ProgettiInterni", () => ({ useInternalProjects: vi.fn() }));
vi.mock("@/components/tasks/TaskDialog", () => ({ TaskDialog: (p: { defaultLinks: unknown; onSaved: () => void; onOpenChange: (o: boolean) => void }) => {
  state.dialog(p.defaultLinks);
  return <button onClick={() => { p.onSaved(); p.onOpenChange(false); }}>Salva finto</button>;
} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({
  select() { return this; }, eq() { return this; }, contains: state.contains.mockReturnThis(),
  order() { return this; }, limit: async () => ({ data: [{ id: "t", title: "Verifica", status: "da_fare" }] }),
}) } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); state.access = {}; });
function mount(child: React.ReactNode, da = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(<MemoryRouter initialEntries={[da]}><QueryClientProvider client={client}>{child}</QueryClientProvider></MemoryRouter>);
  return invalidate;
}

it("apre la nuova attività con la scheda già collegata e aggiorna gli elenchi", async () => {
  state.access = { canViewMezzi: true };
  const invalidate = mount(<NuovaAttivitaCollegata kind="mezzi" id={id} />);
  expect(state.dialog).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Nuova attività" }));
  fireEvent.click(await screen.findByText("Salva finto"));
  expect(state.dialog).toHaveBeenCalledWith([{ kind: "mezzi", id }]);
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["tasks"] });
  await waitFor(() => expect(screen.queryByText("Salva finto")).toBeNull());
});

it.each([
  ["senza il permesso su quel tipo di scheda", { canViewMezzi: false }],
  ["in sola lettura", { canViewMezzi: true, solaLettura: true }],
  ["mentre i permessi si caricano", { canViewMezzi: true, isLoading: true }],
])("non compare %s", (_, access) => {
  state.access = access;
  mount(<NuovaAttivitaCollegata kind="mezzi" id={id} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("mostra le attività della scheda dove la barra in alto non le dice", async () => {
  state.access = { canViewSettingsSuppliers: true, canViewMezzi: true };
  mount(<NuovaAttivitaCollegata kind="suppliers" id={id} />, "/azienda/impostazioni/fornitori?fornitore=" + id);
  expect(await screen.findByText(/Attività \(1/)).toBeInTheDocument();
  cleanup();
  mount(<NuovaAttivitaCollegata kind="mezzi" id={id} />, "/azienda/mezzi/" + id);
  await new Promise(r => setTimeout(r, 50));
  expect(screen.queryByText(/Attività \(/)).toBeNull();
});

it.each([
  ["documenti_fiscali", "/azienda/documenti/" + id + "/dettaglio"],
  ["documenti_fiscali", "/azienda/documenti/" + id],
  ["invoices", "/azienda/documenti/importata/" + id],
  ["subappaltatori_sicurezza", "/azienda/subappaltatori/" + id],
])("la scheda %s ritrova le sue attività da %s", async (kind, path) => {
  state.access = { canViewBilling: true, canManagePayments: true, canViewSubappaltatori: true };
  mount(<RelatedTasks company="c" path={path} />);
  expect(await screen.findByText(/Verifica/)).toBeInTheDocument();
  expect(state.contains).toHaveBeenCalledWith("linked_documents", JSON.stringify([{ kind, id }]));
});
