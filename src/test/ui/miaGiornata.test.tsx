import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MyDayView } from "@/components/attivita/MyDayView";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { DEFAULT_TASK_STATUS_DEFINITIONS } from "@/lib/taskStatuses";
import { setupRadixMenus } from "@/test/helpers/radixMenus";

setupRadixMenus();
const stato = vi.hoisted(() => ({
  query: {} as Record<string, unknown>, sola: false, scritte: [] as unknown[], refetch: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, effectiveCompany: { id: "a" }, role: "accountant" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false, solaLettura: stato.sola, isLoading: false }) }));
vi.mock("@/hooks/useDashboardTasks", () => ({ useDashboardTasks: () => ({ data: undefined as unknown, isPending: false, isError: false, refetch: stato.refetch, ...stato.query }) }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: () => ({ statuses: DEFAULT_TASK_STATUS_DEFINITIONS }) }));
vi.mock("@/lib/taskActivityLog", () => ({ logTaskActivity: vi.fn(), describeTaskChanges: vi.fn() }));
vi.mock("@/components/attivita/TaskById", () => ({ TaskById: ({ id, messaggi, close }: { id: string; messaggi?: boolean; close: () => void }) => <button onClick={close}>{`Scheda ${id}${messaggi ? " messaggi" : ""}`}</button> }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = {};
  for (const nome of ["update", "eq", "is", "select"]) q[nome] = (...args: unknown[]) => { stato.scritte.push([nome, ...args]); return q; };
  q.single = async () => ({ data: { id: "t1", updated_at: "v2" }, error: null as null });
  q.maybeSingle = q.single;
  return q;
} } }));

const task = (id: string, extra: Partial<DashboardTask> = {}) => ({
  id, title: `Lavoro ${id}`, status: "da_fare", priority: "normale", assigned_to: "io", created_by: "io", updated_at: "v1", due_date: null, ufficio_id: null, order: { order_code: "COM-7" }, ...extra,
}) as unknown as DashboardTask;
const monta = (aggiungi?: (giorno: string) => void) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><MyDayView aggiungi={aggiungi} /></QueryClientProvider></MemoryRouter>);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 22, 12)); stato.query = {}; stato.sola = false; stato.scritte = []; stato.refetch.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("mette le attività da fare giorno per giorno e lascia fuori quelle chiuse", () => {
  stato.query = { data: [task("t1", { due_date: "2026-12-20" }), task("t2", { due_date: "2026-12-22" }), task("t3"), task("t4", { status: "completata" })] };
  monta();
  expect(screen.getByText("Lavoro t1")).toBeInTheDocument();
  expect(screen.getByText("Lavoro t2")).toBeInTheDocument();
  expect(screen.getByText("Lavoro t3")).toBeInTheDocument();
  expect(screen.queryByText("Lavoro t4")).toBeNull();
  expect(screen.getByText("Scadute")).toBeInTheDocument();
  expect(screen.getByText(/^Oggi · /)).toBeInTheDocument();
  expect(screen.getByText("Senza data")).toBeInTheDocument();
});
it("dalla riga si cambia la priorità e si apre la scheda", async () => {
  stato.query = { data: [task("t1", { due_date: "2026-12-22" })] };
  monta();
  fireEvent.click(screen.getByRole("button", { name: "Cambia priorità · Lavoro t1" }));
  fireEvent.click(await screen.findByRole("button", { name: "Urgente" }));
  await waitFor(() => expect(stato.scritte).toContainEqual(["update", expect.objectContaining({ priority: "urgente" })]));
  expect(stato.scritte).toContainEqual(["eq", "updated_at", "v1"]);
  fireEvent.click(screen.getByText("Lavoro t1"));
  fireEvent.click(await screen.findByRole("button", { name: "Scheda t1" }));
  expect(screen.queryByRole("button", { name: "Scheda t1" })).toBeNull();
});
it("in sola lettura non offre modifiche", () => {
  stato.sola = true;
  stato.query = { data: [task("t1", { due_date: "2026-12-22" })] };
  monta();
  expect(screen.queryByRole("button", { name: "Cambia priorità · Lavoro t1" })).toBeNull();
});
it("distingue attesa, errore ed elenco vuoto", () => {
  stato.query = { isPending: true };
  const vista = monta();
  expect(screen.getByRole("status", { name: "Caricamento attività…" })).toBeInTheDocument();
  vista.unmount();
  stato.query = { isError: true };
  const guasta = monta();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(stato.refetch).toHaveBeenCalledOnce();
  guasta.unmount();
  stato.query = { data: [] };
  monta();
  expect(screen.getByText("Non hai attività da fare.")).toBeInTheDocument();
});
