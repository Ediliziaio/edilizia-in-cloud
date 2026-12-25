import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { addDays, format } from "date-fns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskStatCards } from "@/components/tasks/TaskStatCards";
import { SortableTaskRow } from "@/components/attivita/SortableTaskRow";
import { Squadra } from "@/components/attivita/Squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import type { TaskStatusDefinition } from "@/lib/taskStatuses";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a" }, user: { id: "u1" }, role: "company_admin" }) }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: (): { statuses: TaskStatusDefinition[] } => ({ statuses: [] }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, a?: Record<string, unknown>) => s.replace(/\{([^}]+)\}/g, (_, k) => String(a?.[k] ?? k)),
  dateFnsCampo: (): undefined => undefined,
  intlCampo: () => "it",
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: null as null, error: null as null }) } }));

const statuses = [{ value: "da_fare", label: "Da fare", stage: "todo", tone: "slate", order: 0 }] as unknown as TaskStatusDefinition[];
const giorno = (n: number) => format(addDays(new Date(), n), "yyyy-MM-dd");
const persona = (id: string, first_name: string) => ({ id, first_name, last_name: "Rossi" });
const task = (extra: Record<string, unknown> = {}) => ({
  id: "t1", title: "Rilievo bagno", status: "da_fare", priority: "normale", category: "generale", due_date: giorno(-3),
  assigned_to: "u1", created_by: "u1", assigned_profile: persona("u1", "Mario"), creator_profile: persona("u1", "Mario"), ...extra,
});
function monta(nodo: React.ReactNode) {
  return render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{nodo}</QueryClientProvider></MemoryRouter>);
}
afterEach(cleanup);

describe("Attività del team: meno rumore, stessi dati", () => {
  it("i numeri in alto sono pillole con il conteggio e filtrano", () => {
    const filtra = vi.fn();
    monta(<TaskStatCards activeFilter="active" onFilterClick={filtra}
      active={144} inReview={0} expiring={5} overdue={127} completedThisWeek={1} />);
    const scadute = screen.getByRole("button", { name: "Scadute 127" });
    expect(screen.getByRole("button", { name: "Aperte 144" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(scadute);
    expect(filtra).toHaveBeenCalledWith("overdue");
  });

  const riga = (t: ReturnType<typeof task>) => monta(<table><tbody><SortableTaskRow task={t} statusOptions={statuses} isSelected={false} dragDisabled
    onToggleSelect={vi.fn()} onSelect={vi.fn()} onToggleComplete={vi.fn()} /></tbody></table>);
  it("la riga dice i giorni di ritardo e chi l’ha creata solo se è un’altra persona", () => {
    const prima = riga(task());
    expect(screen.getByText("Giorni di ritardo · 3")).toBeInTheDocument();
    expect(screen.queryByText(/Creata da/)).toBeNull();
    prima.unmount();
    riga(task({ created_by: "u2", creator_profile: persona("u2", "Luca") }));
    expect(screen.getByText(/Luca/)).toBeInTheDocument();
  });

  const azioni = () => ({
    onChangeStatus: vi.fn(), onChangePriority: vi.fn(), onChangeDueDate: vi.fn(), onDuplicate: vi.fn(), onPostpone: vi.fn(), onDelete: vi.fn(),
  });
  it("ha il cerchio accanto al titolo e la casella in testa, e si modifica dalla riga senza aprire la scheda", () => {
    const completa = vi.fn(), apri = vi.fn(), scegli = vi.fn(), fai = azioni();
    monta(<table><tbody><SortableTaskRow task={task()} statusOptions={statuses} isSelected={false} dragDisabled azioni={fai}
      onToggleSelect={scegli} onSelect={apri} onToggleComplete={completa} /></tbody></table>);
    const [prima, titolo] = screen.getAllByRole("cell");
    fireEvent.click(within(prima).getByRole("checkbox", { name: "Seleziona attività: Rilievo bagno" }));
    expect(scegli).toHaveBeenCalledTimes(1);
    fireEvent.click(within(titolo).getByRole("button", { name: /^Passa a .*: Rilievo bagno$/ }));
    expect(completa).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cambia priorità · Rilievo bagno" }));
    fireEvent.click(screen.getByRole("button", { name: "Urgente" }));
    expect(fai.onChangePriority).toHaveBeenCalledWith("urgente");
    expect(apri).not.toHaveBeenCalled();
    fireEvent.click(within(titolo).getByRole("button", { name: "Rilievo bagno" }));
    expect(apri).toHaveBeenCalledTimes(1);
  });
  it("lo stato e la scadenza tornano nel menu solo quando la loro colonna è nascosta", () => {
    const vista = (colonne?: string[]) => {
      const { unmount } = monta(<table><tbody><SortableTaskRow task={task()} statusOptions={statuses} isSelected={false} dragDisabled azioni={azioni()} colonne={colonne}
        onToggleSelect={vi.fn()} onSelect={vi.fn()} onToggleComplete={vi.fn()} /></tbody></table>);
      fireEvent.contextMenu(screen.getAllByRole("row")[0]);
      const voci = screen.getAllByRole("menuitem").map(voce => voce.textContent);
      unmount();
      return voci;
    };
    expect(vista()).toEqual(["Apri dettaglio", "Duplica", "Elimina"]);
    expect(vista(["titolo", "priorita"])).toEqual(["Apri dettaglio", "Sposta in", "Rimanda · A domani", "Rimanda · Di una settimana", "Duplica", "Elimina"]);
  });

  describe("Persone", () => {
    const rows = [task(), task({ id: "t2", title: "Ordine", assigned_to: "u2", due_date: giorno(4) }), task({ id: "t3", title: "Preventivo", assigned_to: "u1", due_date: giorno(4) })] as unknown as DashboardTask[];
    const riga = {
      statuses, persona: (r: DashboardTask) => (r.assigned_to === "u1" ? "Mario Rossi" : "Luca Bianchi"),
      gestibile: () => true, dataModificabile: () => true, cambia: vi.fn(), apri: vi.fn(),
    };
    const squadra = (extra: Partial<Parameters<typeof Squadra>[0]> = {}) => monta(<Squadra companyId="a" userId="u1" admin busy={false} canLink rows={rows} riga={riga} project={() => "—"} create={vi.fn()} {...extra} />);

    it("è una tabella sola: i numeri aprono le attività di quella persona", () => {
      squadra();
      const tabella = screen.getByRole("table");
      expect(within(tabella).queryByText("Rilievo bagno")).toBeNull();
      const scadute = screen.getByRole("button", { name: "Mario Rossi · Scadute: 1" });
      fireEvent.click(scadute);
      expect(scadute).toHaveAttribute("aria-pressed", "true");
      expect(within(tabella).getByText("Rilievo bagno")).toBeInTheDocument();
      expect(within(tabella).queryByText("Preventivo")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Rilievo bagno" }));
      expect(riga.apri).toHaveBeenCalledWith(rows[0]);
      fireEvent.click(scadute);
      expect(within(tabella).queryByText("Rilievo bagno")).toBeNull();
    });

    it("non mostra colonne di soli zeri e si ordina dall’intestazione", () => {
      squadra();
      expect(screen.queryByRole("columnheader", { name: /In attesa|In revisione/ })).toBeNull();
      const nomi = () => screen.getAllByRole("button", { expanded: false }).map(b => b.textContent).filter(x => /Rossi|Bianchi/.test(x ?? ""));
      fireEvent.click(screen.getByRole("button", { name: "Aperte" }));
      expect(screen.getByRole("columnheader", { name: "Aperte" })).toHaveAttribute("aria-sort", "descending");
      expect(nomi()[0]).toMatch(/Mario Rossi/);
    });

    it("cerca una persona e tiene gli strumenti fuori dalla tabella", () => {
      const vista = squadra();
      for (const nome of [/Da sistemare/, "Carico di lavoro", "Regole"]) expect(screen.getByRole("button", { name: nome })).toBeInTheDocument();
      fireEvent.change(screen.getByRole("searchbox", { name: "Cerca una persona" }), { target: { value: "luca" } });
      expect(screen.queryByText("Mario Rossi")).toBeNull();
      expect(screen.getByText("Luca Bianchi")).toBeInTheDocument();
      vista.unmount();
      squadra({ create: undefined });
      expect(screen.queryByRole("button", { name: "Regole" })).toBeNull();
    });
  });
});
