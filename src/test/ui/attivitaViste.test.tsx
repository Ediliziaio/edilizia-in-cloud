import { setupRadixMenus } from "@/test/helpers/radixMenus";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EccezioniOperative } from "@/components/operazioni/EccezioniOperative";
import { TaskAgendaView } from "@/components/attivita/TaskAgendaView";
import { TaskCalendarView } from "@/components/attivita/TaskCalendarView";
import { TaskCommands } from "@/components/attivita/TaskCommands";
import { TaskStatsView } from "@/components/attivita/TaskStatsView";
import { VistiSalvate } from "@/components/attivita/VistiSalvate";
import type { RigaLavoro } from "@/components/attivita/RigaAttivita";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";

type Esito = { data?: unknown; error: { message: string } | null };
const db = vi.hoisted(() => ({
  righe: {} as Record<string, unknown[]>,
  scritture: [] as string[],
  /** Quando c'è, la lettura aspetta: serve a vedere cosa succede prima della risposta. */
  attesa: null as Promise<unknown> | null,
  rifiuta: "",
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabella: string) => {
  let operazione = "";
  const q: Record<string, unknown> = {};
  for (const nome of ["select", "eq", "not", "order", "limit"]) q[nome] = () => q;
  for (const nome of ["upsert", "delete", "insert"]) q[nome] = () => { operazione = nome; db.scritture.push(nome + " " + tabella); return q; };
  q.then = (ok: (esito: Esito) => void) => {
    const rispondi = () => ok(operazione && operazione === db.rifiuta ? { error: { message: "rifiutata" } } : { data: operazione ? null : db.righe[tabella] ?? [], error: null });
    if (!operazione && db.attesa) void db.attesa.then(rispondi); else rispondi();
  };
  return q;
} } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const conferma = vi.hoisted(() => vi.fn<(domanda: { title: string }) => Promise<boolean>>());
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => conferma }));
vi.mock("@/lib/operazioni/operazioni", async originale => ({
  ...await originale<typeof import("@/lib/operazioni/operazioni")>(), operazioniRpc: async (): Promise<unknown[]> => [],
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" }, role: "company_admin", effectiveCompany: { id: "a" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false }) }));

const riga: RigaLavoro = { statuses, persona: () => "Anna Rossi", gestibile: () => true, dataModificabile: () => true, cambia: vi.fn(), apri: vi.fn() };
const lavoro = (title: string, due_date: string | null, extra: object = {}) =>
  ({ id: title, title, due_date, status: "da_fare", priority: "normale", assigned_to: "io", updated_at: "v1", ...extra }) as unknown as DashboardTask;
const fra = (giorni: number) => format(addDays(new Date(), giorni), "yyyy-MM-dd");
const ambiente = ({ children }: { children: ReactNode }) => <MemoryRouter>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{children}</QueryClientProvider>
</MemoryRouter>;
const monta = (nodo: ReactNode) => render(nodo, { wrapper: ambiente });

setupRadixMenus();
beforeEach(() => { vi.clearAllMocks(); db.righe = {}; db.scritture = []; db.attesa = null; db.rifiuta = ""; localStorage.clear(); });
afterEach(cleanup);

describe("Calendario del team", () => {
  const sei = Array.from({ length: 6 }, (_, i) => lavoro("Posa " + (i + 1), "2027-01-12"));
  it("un giorno pieno mostra le prime e apre l'elenco intero", async () => {
    monta(<TaskCalendarView mese={new Date(2027, 0, 1)} cambiaMese={vi.fn()} righe={sei} riga={riga} commessa={() => "Villa Rossi"} aggiungi={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: /^Posa \d.*Anna Rossi$/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "+3 altre · martedì 12 gennaio" }));
    const giorno = within(await screen.findByRole("dialog", { name: "Martedì 12 gennaio 2027 · 6" }));
    fireEvent.click(giorno.getByRole("button", { name: "Posa 6" }));
    expect(riga.apri).toHaveBeenCalledWith(sei[5]);
  });
  it("il «+» crea in quel giorno; chi legge soltanto non lo vede", () => {
    const aggiungi = vi.fn();
    const vista = (con?: (giorno: string) => void) => <TaskCalendarView mese={new Date(2027, 0, 1)} cambiaMese={vi.fn()} righe={[]} riga={riga} commessa={() => ""} aggiungi={con} />;
    const { rerender } = monta(vista(aggiungi));
    fireEvent.click(screen.getByRole("button", { name: "Nuova attività · mercoledì 20 gennaio" }));
    expect(aggiungi).toHaveBeenCalledWith("2027-01-20");
    rerender(vista());
    expect(screen.queryByRole("button", { name: /^Nuova attività/ })).toBeNull();
  });
});

it("l'agenda mette prima le scadute, poi i giorni in ordine e in fondo quelle senza data", () => {
  const aggiungi = vi.fn();
  monta(<TaskAgendaView riga={riga} commessa={() => ""} aggiungi={aggiungi} righe={[
    lavoro("Senza", null), lavoro("Oggi", fra(0)), lavoro("Vecchia", fra(-2)), lavoro("Vecchissima", fra(-9)),
    // Una attività chiusa non è in ritardo: resta nel suo giorno.
    lavoro("Chiusa", fra(-5), { status: "completata" }), lavoro("Domani", fra(1)),
  ]} />);
  const titoli = screen.getAllByRole("region").map(gruppo => gruppo.getAttribute("aria-label")!);
  expect(titoli[0]).toBe("Scadute");
  expect(titoli[2]).toMatch(/^Oggi · /);
  expect(titoli[3]).toMatch(/^Domani · /);
  expect(titoli[4]).toBe("Senza data");
  const scadute = within(screen.getByRole("region", { name: "Scadute" }));
  expect(scadute.getAllByText(/^Vecchi/).map(voce => voce.textContent)).toEqual(["Vecchissima", "Vecchia"]);
  // Non si crea un'attività già scaduta.
  expect(scadute.queryByRole("button", { name: /^Nuova attività/ })).toBeNull();
  fireEvent.click(within(screen.getByRole("region", { name: "Senza data" })).getByRole("button", { name: /^Nuova attività/ }));
  expect(aggiungi).toHaveBeenCalledWith("");
});

it("dalle barre dell'analisi si arriva alle attività contate", () => {
  const filtra = vi.fn();
  monta(<TaskStatsView scadute={2} statuses={statuses} filtra={filtra} report={{
    total: 10, completed: 4, avgHours: 30, sample: 4, statuses: { da_fare: 6, completata: 4 },
    priorities: { alta: 3, normale: 7 }, categories: { generale: 10 }, days: { [fra(0)]: 1 },
  }} />);
  expect(screen.getByText("40% del totale")).toBeVisible();
  fireEvent.click(within(screen.getByRole("region", { name: "Per priorità" })).getByRole("button", { name: /^Alta/ }));
  expect(filtra).toHaveBeenCalledWith("priorita", "alta");
  // Una voce a zero non apre un elenco vuoto.
  expect(screen.getByRole("button", { name: /^Urgente/ })).toBeDisabled();
  fireEvent.click(within(screen.getByRole("region", { name: "Per stato" })).getByRole("button", { name: /^Da fare/ }));
  expect(filtra).toHaveBeenLastCalledWith("stato", "da_fare");
});

describe("⌘K", () => {
  const righe = [lavoro("Posa infissi", null), lavoro("Posa scala", null), lavoro("Rilievo", null)];
  const apriRicerca = async () => {
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    return screen.findByRole("combobox");
  };
  it("si cerca e si sceglie con le frecce, senza mouse", async () => {
    const open = vi.fn();
    monta(<TaskCommands rows={righe} open={open} create={vi.fn()} describe={() => "Villa Rossi"} />);
    const campo = await apriRicerca();
    fireEvent.change(campo, { target: { value: "posa" } });
    expect(screen.getAllByRole("option")).toHaveLength(3); // due trovate e «Crea»
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(open).toHaveBeenCalledWith(righe[1]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("se non c'è niente, Invio crea quello che si è scritto", async () => {
    const create = vi.fn();
    monta(<TaskCommands rows={righe} open={vi.fn()} create={create} describe={() => ""} />);
    const campo = await apriRicerca();
    fireEvent.change(campo, { target: { value: "ordinare vetri" } });
    expect(screen.getByText("Nessuna attività trovata")).toBeVisible();
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(create).toHaveBeenCalledWith("ordinare vetri");
  });
});

it("una vista salvata si elimina solo dopo la conferma", async () => {
  db.righe.task_saved_views = [{ id: "v", name: "Le mie scadute", filters: {}, is_shared: true, user_id: "io" }];
  monta(<VistiSalvate companyId="a" userId="io" filtriCorrenti={{}} onApplica={vi.fn()} />);
  await screen.findByRole("button", { name: "Viste salvate" });
  const cestino = async () => {
    if (!screen.queryByRole("menu")) fireEvent.keyDown(screen.getByRole("button", { name: "Viste salvate" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Elimina la vista Le mie scadute" }));
  };
  conferma.mockResolvedValueOnce(false);
  await cestino();
  await waitFor(() => expect(conferma).toHaveBeenCalledWith(expect.objectContaining({ title: "Eliminare la vista \"Le mie scadute\"?" })));
  expect(db.scritture).toEqual([]);
  conferma.mockResolvedValueOnce(true);
  await cestino();
  await waitFor(() => expect(db.scritture).toEqual(["delete task_saved_views"]));
});

it("«Eccezioni» ha il titolo dove si trova da sola e lo lascia alla scheda dentro le Attività", async () => {
  const { rerender } = monta(<EccezioniOperative companyId="a" />);
  const titolo = await screen.findByRole("heading", { level: 3 });
  expect(titolo).not.toHaveClass("sr-only");
  rerender(<EccezioniOperative companyId="a" senzaTitolo />);
  expect(screen.getByRole("heading", { level: 3 })).toHaveClass("sr-only");
});

describe("Gli stati sono dell'azienda, non del computer", () => {
  const vecchia = "edilizia.task-statuses.a";
  const stato = (value: string, label: string) => ({ value, label, stage: "doing", tone: "blue", order_index: 10, locked: false });
  const usa = () => renderHook(() => useTaskStatuses("a"), { wrapper: ambiente }).result;

  it("una copia rimasta su un vecchio computer non riscrive quelli decisi dall'azienda", async () => {
    localStorage.setItem(vecchia, JSON.stringify([stato("collaudo_vecchio", "Collaudo vecchio")]));
    db.righe.company_task_statuses = [stato("collaudo", "Collaudo")];
    let rispondi = () => {};
    db.attesa = new Promise<void>(ok => { rispondi = ok; });
    const stati = usa();
    // Prima della risposta «nessuno stato» vuol dire «non lo so»: non si scrive niente.
    await act(async () => { await new Promise(ok => setTimeout(ok, 30)); });
    expect(db.scritture).toEqual([]);
    await act(async () => { rispondi(); });
    await waitFor(() => expect(stati.current.statuses.map(s => s.value)).toContain("collaudo"));
    await waitFor(() => expect(localStorage.getItem(vecchia)).toBeNull());
    expect(stati.current.statuses.map(s => s.value)).not.toContain("collaudo_vecchio");
    expect(db.scritture).toEqual([]);
  });
  it("se l'azienda non ne ha, quelli del computer salgono una volta sola", async () => {
    localStorage.setItem(vecchia, JSON.stringify([stato("collaudo", "Collaudo")]));
    usa();
    await waitFor(() => expect(localStorage.getItem(vecchia)).toBeNull());
    expect(db.scritture.filter(voce => voce.startsWith("upsert"))).toHaveLength(1);
  });
  it("salvando, prima scrive e poi toglie: se la scrittura fallisce non si perde niente", async () => {
    db.righe.company_task_statuses = [stato("collaudo", "Collaudo")];
    const stati = usa();
    await waitFor(() => expect(stati.current.customStatuses).toHaveLength(1));
    await act(async () => { await stati.current.saveStatuses(stati.current.statuses); });
    expect(db.scritture).toEqual(["upsert company_task_statuses", "delete company_task_statuses"]);
    db.scritture = [];
    db.rifiuta = "upsert";
    await act(async () => { await expect(stati.current.saveStatuses(stati.current.statuses)).rejects.toBeTruthy(); });
    expect(db.scritture).toEqual(["upsert company_task_statuses"]);
  });
});
