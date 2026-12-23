import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AttivitaCommessa } from "@/components/orders/AttivitaCommessa";

const m = vi.hoisted(() => ({ righe: [] as object[], errore: false, eq: vi.fn(), applica: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "io" } }) }));
vi.mock("@/hooks/useTaskStatuses", async () => { const { DEFAULT_TASK_STATUS_DEFINITIONS } = await import("@/lib/taskStatuses"); return { useTaskStatuses: () => ({ statuses: DEFAULT_TASK_STATUS_DEFINITIONS }) }; });
vi.mock("@/components/orders/FasiUfficio", () => ({ chiaveFasiUfficio: (id: string) => ["commessa-fasi-ufficio", id] }));
vi.mock("@/components/attivita/useCambioRapido", () => ({ useCambioRapido: () => ({ applicaStato: m.applica, inCorso: false }) }));
vi.mock("@/components/attivita/TaskById", () => ({ TaskById: ({ id }: { id: string }) => <p>Scheda {id}</p> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q = { select: () => q, neq: () => q, order: () => q, eq: (...a: unknown[]) => { m.eq(...a); return q; },
    limit: async () => ({ data: m.righe, error: m.errore ? new Error("Rete") : null }) };
  return q;
} } }));

const riga = (id: string, altro: object = {}) => ({ id, title: `Attività ${id}`, status: "da_fare", priority: "normale", due_date: "2099-01-07",
  completed_at: null as string | null, updated_at: "2026-12-23T09:00:00Z", assigned_to: null as string | null, ufficio_id: null as string | null, sort_order: 0,
  assegnata: null as object | null, ufficio: null as object | null, ...altro });
const mostra = (editable = true) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <AttivitaCommessa orderId="commessa" editable={editable} /></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); m.righe = []; m.errore = false; });
afterEach(cleanup);

it("mostra le attività aperte di ogni ambito con area e persona, quelle in attesa in fondo", async () => {
  m.righe = [riga("ferma", { status: "in_attesa" }), riga("area", { ufficio_id: "u", ufficio: { nome: "Ufficio tecnico" } }),
    riga("persona", { assigned_to: "p", assegnata: { first_name: "Luca", last_name: "Bruni" }, due_date: "2020-01-01", priority: "alta" })];
  mostra();
  await screen.findByRole("button", { name: "Attività area" });
  expect(m.eq).toHaveBeenCalledWith("company_id", "azienda"); expect(m.eq).toHaveBeenCalledWith("order_id", "commessa");
  expect(screen.getAllByRole("button").map(b => b.textContent)).toEqual(["Attività area", "Attività persona", "Attività ferma"]);
  expect(screen.getByText("Ufficio tecnico · Da prendere in carico")).toBeInTheDocument();
  expect(screen.getByText("Luca Bruni")).toBeInTheDocument();
  expect(screen.getByText("In ritardo")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Completa Attività ferma" })).toBeDisabled();
});

it("ne tiene tre in vista, apre la scheda e completa dalla riga", async () => {
  m.righe = ["1", "2", "3", "4"].map(n => riga(n)); mostra();
  await screen.findByRole("button", { name: "Attività 1" });
  expect(screen.queryByRole("button", { name: "Attività 4" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mostra tutte (4)" }));
  fireEvent.click(screen.getByRole("button", { name: "Attività 4" }));
  expect(screen.getByText("Scheda 4")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Completa Attività 2" }));
  expect(m.applica).toHaveBeenCalledWith(expect.objectContaining({ id: "2" }), "completata");
});

it("in sola lettura non si completa; senza attività non occupa spazio; se la lettura fallisce lo dice", async () => {
  m.righe = [riga("1")]; mostra(false);
  expect(await screen.findByRole("checkbox")).toBeDisabled(); cleanup();
  m.righe = []; const { container } = mostra(); await waitFor(() => expect(container).toBeEmptyDOMElement()); cleanup();
  m.errore = true; mostra(); expect(await screen.findByRole("alert")).toHaveTextContent("Attività non caricate.");
});
