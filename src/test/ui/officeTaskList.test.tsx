import "@testing-library/jest-dom/vitest";
import { it, vi, expect, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OfficeTaskList } from "@/components/orders/OfficeTaskList";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";
import type { OfficeRow } from "@/components/orders/OfficeWorkspace";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/useTaskSignals", () => ({ useTaskSignals: () => new Map() }));
const row = (id: string, over: Partial<OfficeRow> = {}): OfficeRow => ({
  id,
  title: id,
  priority: "normale",
  due_date: null,
  status: "da_fare",
  completed_at: null,
  assigned_to: "anna",
  office_stage: null,
  ufficio_id: null,
  activity_scope: "generale",
  sort_order: null,
  attende_fase_id: null,
  bloccata_da_task_id: null,
  notes: null,
  updated_at: "v1",
  ...over,
});
const rows = [row("Misure"), row("Posa", { status: "in_attesa" }), row("Consegna")];
function page({ editable = true, admin = true, visible = rows } = {}) {
  const cambia = vi.fn();
  const cambiaMolte = vi.fn().mockResolvedValue(true);
  const open = vi.fn();
  const elenco = (chiave: string) => (
    <QueryClientProvider client={new QueryClient()}>
      <OfficeTaskList
        company="a"
        user="u"
        scope="s"
        chiave={chiave}
        tutte={visible}
        visible={visible}
        editable={editable}
        admin={admin}
        pending={false}
        statuses={statuses}
        names={new Map([["anna", "Anna"], ["paolo", "Paolo"]])}
        people={["anna", "paolo"]}
        who={() => "Anna"}
        blocked={() => "Bloccata"}
        stage={() => "s"}
        stages={[["s", "Generale"]]}
        open={open}
        cambia={cambia}
        cambiaMolte={cambiaMolte}
        vuoto={<p>Nessuna riga</p>}
      />
    </QueryClientProvider>
  );
  const vista = render(elenco("aperte|"));
  return { cambia, cambiaMolte, open, filtra: () => vista.rerender(elenco("tutte|")) };
}
const casella = (nome: string) => screen.getByRole("button", { name: nome });
const scegli = (campo: string, voce: string) => {
  fireEvent.click(casella(campo));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: voce }));
};
afterEach(cleanup);

it("cambia i quattro campi dalla riga senza aprire la scheda", () => {
  const { cambia, open } = page();
  scegli("Cambia assegnatario · Misure", "Paolo");
  expect(cambia).toHaveBeenLastCalledWith(rows[0], "assigned_to", "paolo");
  scegli("Cambia stato · Misure", "In corso");
  expect(cambia).toHaveBeenLastCalledWith(rows[0], "status", "in_corso");
  scegli("Cambia priorità · Misure", "Urgente");
  expect(cambia).toHaveBeenLastCalledWith(rows[0], "priority", "urgente");
  fireEvent.click(casella("Cambia scadenza · Misure"));
  fireEvent.change(screen.getByLabelText("Scadenza"), { target: { value: "2027-01-03" } });
  fireEvent.click(casella("Salva"));
  expect(cambia).toHaveBeenLastCalledWith(rows[0], "due_date", "2027-01-03");
  expect(open).not.toHaveBeenCalled();
});

it("completa e riapre dal cerchio; chi aspetta ha il lucchetto e il motivo", () => {
  const { cambia } = page({ visible: [...rows, row("Rilievo", { status: "completata" })] });
  fireEvent.click(casella("Completa · Misure"));
  expect(cambia).toHaveBeenLastCalledWith(rows[0], "status", "completata");
  fireEvent.click(casella("Riapri · Rilievo"));
  expect(cambia).toHaveBeenLastCalledWith(expect.objectContaining({ id: "Rilievo" }), "status", "da_fare");
  expect(screen.queryByRole("button", { name: "Completa · Posa" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cambia stato · Posa" })).toBeNull();
  expect(screen.getByText("Bloccata")).toBeVisible();
});

it("sceglie solo le righe che si possono cambiare e le cambia insieme", async () => {
  const { cambiaMolte } = page();
  fireEvent.click(casella("Seleziona più attività"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona le attività gestibili di questa pagina" }));
  expect(screen.getByRole("status")).toHaveTextContent("2 selezionate");
  scegli("Cambia assegnatario · 2 selezionate", "Paolo");
  expect(cambiaMolte).toHaveBeenCalledWith([rows[0], rows[2]], "assigned_to", "paolo", "Paolo");
  // Andata a buon fine: la selezione riparte da capo.
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Tocca le attività da selezionare"));
});

it("tiene la selezione se il salvataggio non riesce e la toglie quando cambia il filtro", async () => {
  const { cambiaMolte, filtra } = page();
  cambiaMolte.mockResolvedValue(false);
  fireEvent.click(casella("Seleziona più attività"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona attività · Misure" }));
  scegli("Cambia priorità · 1 selezionata", "Alta");
  await waitFor(() => expect(cambiaMolte).toHaveBeenCalledWith([rows[0]], "priority", "alta", undefined));
  expect(screen.getByRole("status")).toHaveTextContent("1 selezionata");
  filtra();
  expect(screen.getByRole("status")).toHaveTextContent("Tocca le attività da selezionare");
});

it("un’attività d’area non si riassegna da qui", () => {
  page({ visible: [row("Permessi", { ufficio_id: "tecnico" })] });
  expect(screen.queryByRole("button", { name: "Cambia assegnatario · Permessi" })).toBeNull();
  expect(casella("Cambia stato · Permessi")).toBeVisible();
  fireEvent.click(casella("Seleziona più attività"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona attività · Permessi" }));
  expect(screen.queryByRole("button", { name: "Cambia assegnatario · 1 selezionata" })).toBeNull();
  expect(casella("Cambia stato · 1 selezionata")).toBeVisible();
});

it("in bacheca le schede ferme non si spostano", () => {
  page();
  fireEvent.click(casella("Bacheca"));
  expect(casella("Cambia stato · Misure")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Cambia stato · Posa" })).toBeNull();
});

it("in sola lettura la scheda si apre e niente si cambia", () => {
  const { open } = page({ editable: false, admin: false });
  expect(screen.queryByRole("button", { name: /^Cambia |^Completa|Seleziona più/ })).toBeNull();
  fireEvent.click(casella("Misure"));
  expect(open).toHaveBeenCalledWith("Misure", undefined);
});

it("senza righe da mostrare lo dice", () => {
  page({ visible: [] });
  expect(screen.getByText("Nessuna riga")).toBeVisible();
});
