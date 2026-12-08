import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskDependencySection } from "@/components/attivita/TaskDependencySection";

const backend = vi.hoisted(() => ({ calls: [] as { table: string; filters: [string, unknown][] }[], fail: false, readonly: false, seed: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: backend.readonly }) }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: () => ({ statuses: [] as unknown[] }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  const call = { table, filters: [] as [string, unknown][] }; backend.calls.push(call);
  const query: Record<string, unknown> = {};
  for (const name of ["select", "eq", "neq", "order", "limit", "ilike"]) query[name] = (...args: unknown[]) => { call.filters.push([name, args]); return query; };
  query.then = (resolve: (v: unknown) => void) => resolve(backend.fail ? { data: null, error: { message: "denied" } } : { data: backend.seed && table === "task_dependencies" ? [{ depends_on: { id: "private", title: "Fase riservata", status: "da_fare", priority: "alta" }, task: null }] : [], error: null });
  return query;
} } }));
const clients = new Set<QueryClient>();
afterEach(async () => {
  // Radix FocusScope restores focus in a zero-delay unmount timer. Finish that
  // work while this jsdom realm (and its CustomEvent constructor) is still alive.
  cleanup();
  for (const client of clients) client.clear();
  clients.clear();
  await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 0)); });
});
beforeEach(() => { backend.calls = []; backend.fail = false; backend.readonly = false; backend.seed = false; });
function mount(taskId = "task-one", companyId = "company-one", client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  clients.add(client);
  return { client, ...render(<QueryClientProvider client={client}><TaskDependencySection taskId={taskId} companyId={companyId} /></QueryClientProvider>) };
}
async function openPicker() {
  await waitFor(() => expect(screen.getByRole("button", { name: "Aggiungi" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
}
describe("Dipendenze: ricerca server e stato affidabile", () => {
  it("distingue un errore delle fonti da nessuna dipendenza", async () => {
    backend.fail = true; mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere le dipendenze");
    expect(screen.queryByText("Nessuna dipendenza")).not.toBeInTheDocument();
  });
  it("rimuove titoli e badge in cache quando la rilettura viene negata", async () => {
    backend.seed = true; const { client } = mount();
    await screen.findByText("Fase riservata"); expect(screen.getByText("Bloccata")).toBeInTheDocument();
    backend.fail = true;
    await client.invalidateQueries({ queryKey: ["task-dependencies"] });
    await screen.findByRole("alert");
    expect(screen.queryByText("Fase riservata")).not.toBeInTheDocument();
    expect(screen.queryByText("Bloccata")).not.toBeInTheDocument();
  });
  it("cerca sul server con limite e caratteri wildcard letterali", async () => {
    mount(); await openPicker();
    fireEvent.change(screen.getByPlaceholderText("Cerca attività..."), { target: { value: "posa_20%" } });
    await waitFor(() => expect(backend.calls.some(c => c.table === "tasks" && c.filters.some(([method, args]) => method === "ilike" && JSON.stringify(args).includes("posa\\\\_20\\\\%")))).toBe(true));
    const calls = backend.calls.filter(c => c.table === "tasks");
    expect(calls.every(c => c.filters.some(([m, args]) => m === "limit" && (args as number[])[0] <= 51))).toBe(true);
  });
  it("non riutilizza il picker di un’altra attività o azienda", async () => {
    const a = mount(); await openPicker();
    await waitFor(() => expect(backend.calls.filter(c => c.table === "tasks")).toHaveLength(1));
    a.unmount(); const b = mount("task-two", "company-one", a.client); await openPicker();
    await waitFor(() => expect(backend.calls.filter(c => c.table === "tasks")).toHaveLength(2)); b.unmount();
    mount("task-two", "company-two", a.client); await openPicker();
    await waitFor(() => expect(backend.calls.filter(c => c.table === "tasks")).toHaveLength(3));
    expect(a.client.getQueryCache().getAll().filter(q => q.queryKey[0] === "task-dependencies").map(q => q.queryKey)).toEqual(expect.arrayContaining([expect.arrayContaining(["company-one"]), expect.arrayContaining(["company-two"])]));
  });
  it("in sola lettura non propone modifiche", async () => {
    backend.readonly = true; mount();
    expect(screen.queryByRole("button", { name: "Aggiungi" })).not.toBeInTheDocument();
  });
});
