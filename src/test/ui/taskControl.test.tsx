import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { vi, it, expect, afterEach, describe } from "vitest";
import { render, cleanup, screen, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CaricoLavoro } from "@/components/attivita/CaricoLavoro";
import { DaSistemare } from "@/components/attivita/DaSistemare";
import { RegoleAttivita } from "@/components/attivita/RegoleAttivita";
import { lavoroSquadra } from "@/lib/attivita/squadra";
import { DEFAULT_TASK_STATUS_DEFINITIONS } from "@/lib/taskStatuses";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";

const query = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: query } }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({ useCompanyStaffUsers: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/useUffici", () => ({ useUfficiAttivi: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrders: false, canViewEmployees: false }) }));
vi.mock("@/lib/attivita/operazioni", () => ({ edges: async () => [] as never[], rules: async () => ({ steps: [] as never[], created: 0, pending: 0 }) }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  query.mockClear();
});

const today = "2026-12-21", statuses = DEFAULT_TASK_STATUS_DEFINITIONS;
const rows = [
  { id: "A", title: "Rilievo", status: "da_fare", due_date: "2026-12-18", assigned_to: "U", estimated_hours: 6 },
  { id: "B", title: "Posa", status: "da_fare", due_date: "2027-03-10", assigned_to: "U", estimated_hours: 4 },
] as DashboardTask[];
const base = { companyId: "C", userId: "U", today, rows, chiudi: vi.fn(), project: () => "Cantiere" };
const monta = (nodo: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{nodo}</QueryClientProvider>);

describe("Regole · Proposte", () => {
  const regole = (create = vi.fn(), apri = vi.fn()) => {
    monta(<RegoleAttivita {...base} statuses={statuses} create={create} canLink={false} busy={false} apri={apri} />);
    fireEvent.click(screen.getByRole("button", { name: "Proposte" }));
    return { create, apri };
  };
  it("prepara un sollecito solo su conferma e non legge HR e ordini senza permessi", () => {
    const { create } = regole();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi regola" }));
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Prepara bozza"));
    expect(create).toHaveBeenCalledWith("", "U", "Sollecitare il responsabile · Rilievo", today, "Scadenza superata");
    fireEvent.click(screen.getByRole("button", { name: /^Rimuovi/ }));
    expect(screen.queryByText("Prepara bozza")).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
  it("le regole restano sul dispositivo e una voce rovinata non le fa sparire tutte", () => {
    localStorage.setItem("task-rules:C:U", JSON.stringify([null, { when: "boh" }, { when: "late", title: "Chiamare", owner: "U", days: 0 }]));
    regole();
    expect(screen.getByText("Chiamare · Rilievo")).toBeVisible();
  });
  it("chi non è amministratore non vede gli avvisi automatici", () => {
    regole();
    expect(screen.queryByRole("button", { name: "Avvisi e controlli" })).toBeNull();
  });
});

describe("Carico di lavoro", () => {
  const carico = (gestione = true, ore: Record<string, string> = {}) => monta(<CaricoLavoro {...base} until="2026-12-27" statuses={statuses}
    groups={lavoroSquadra(rows, statuses, today)} persona={() => "Carlo"} ore={ore} setOre={vi.fn()} gestione={gestione} />);
  it("mette gli arretrati nei primi 7 giorni e segna in rosso chi supera le ore libere", () => {
    carico(true, { U: "5" });
    const [, primi, dopo] = within(screen.getByRole("row", { name: /Carlo/ })).getAllByRole("cell").map(c => c.textContent);
    expect(primi).toBe("6 / 5 h");
    expect(dopo).toBe("0 h");
    expect(document.querySelector("td .text-destructive")).toHaveTextContent("6 / 5 h");
    expect(query).not.toHaveBeenCalled();
  });
  it("si allarga a 90 giorni e raggruppa per ufficio", () => {
    carico();
    fireEvent.change(screen.getByLabelText("Prossimi giorni"), { target: { value: "90" } });
    expect(screen.getByRole("columnheader", { name: "Giorni 61–90" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Raggruppa per"), { target: { value: "office" } });
    expect(screen.getByText("Senza ufficio")).toBeVisible();
  });
  it("l’obiettivo si salva sul dispositivo; chi non gestisce vede solo il lavoro da fare", () => {
    const vista = carico();
    fireEvent.click(screen.getByRole("button", { name: "Risultati" }));
    fireEvent.change(screen.getByLabelText("Obiettivo · Carlo"), { target: { value: "3" } });
    expect(JSON.parse(localStorage.getItem("task-goals:C:U")!)).toEqual({ "person:7:U": 3 });
    vista.unmount();
    carico(false);
    expect(screen.queryByRole("button", { name: "Risultati" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Scarica CSV" })).toBeNull();
  });
});

describe("Da sistemare", () => {
  it("filtra per motivo e prepara con Silvio il recupero dei ritardi", async () => {
    const briefing = vi.fn(), apri = vi.fn();
    window.addEventListener("silvio:open-chat", briefing);
    try {
      monta(<DaSistemare {...base} gestione riga={{ statuses, persona: () => "Carlo", gestibile: () => true, dataModificabile: () => true, cambia: vi.fn(), apri }} />);
      fireEvent.click(screen.getByRole("button", { name: /^Scadute/ }));
      fireEvent.click(screen.getByRole("button", { name: "Rilievo" }));
      expect(apri).toHaveBeenCalledWith(rows[0]);
      fireEvent.keyDown(screen.getByRole("button", { name: /Prepara con Silvio/ }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Recupero dei ritardi" }));
      expect(briefing.mock.calls[0][0].detail.draft).toContain("piano di recupero");
      expect(query).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("silvio:open-chat", briefing);
    }
  });
});
