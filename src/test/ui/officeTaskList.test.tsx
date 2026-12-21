import "@testing-library/jest-dom/vitest";
import { it, vi, expect, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OfficeTaskList } from "@/components/orders/OfficeTaskList";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";
import type { OfficeRow } from "@/components/orders/OfficeWorkspace";
vi.mock("@/hooks/useTaskSignals", () => ({ useTaskSignals: () => new Map() }));
const row = (id: string, status = "da_fare"): OfficeRow => ({
  id,
  title: id,
  priority: "normale",
  due_date: null,
  status,
  assigned_to: "anna",
  office_stage: null,
  ufficio_id: null,
  activity_scope: "generale",
  sort_order: null,
  attende_fase_id: null,
  bloccata_da_task_id: null,
  notes: null,
  updated_at: "v1",
});
const rows = [row("Misure"), row("Posa", "in_attesa"), row("Consegna")];
function page(editable = true) {
  const save = vi.fn().mockResolvedValue([]);
  const open = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OfficeTaskList
        company="a"
        user="u"
        scope="s"
        visible={rows}
        today="2026-12-21"
        editable={editable}
        admin={editable}
        pending={false}
        statuses={statuses}
        names={
          new Map([
            ["anna", "Anna"],
            ["paolo", "Paolo"],
          ])
        }
        people={["anna", "paolo"]}
        who={() => "Anna"}
        late={() => false}
        blocked={() => "Bloccata"}
        stage={() => "s"}
        stages={[["s", "Generale"]]}
        open={open}
        save={save}
      />
    </QueryClientProvider>,
  );
  return { save, open };
}
afterEach(cleanup);
it("modifica i quattro campi senza aprire il dettaglio", () => {
  const { save, open } = page();
  for (const [label, field, value] of [
    ["Responsabile", "assigned_to", "paolo"],
    ["Stato", "status", "completata"],
    ["Priorità", "priority", "urgente"],
    ["Scadenza", "due_date", "2027-01-03"],
  ]) {
    fireEvent.change(screen.getByLabelText(label + " · Misure"), {
      target: { value },
    });
    expect(save).toHaveBeenLastCalledWith([rows[0]], { [field]: value });
  }
  expect(open).not.toHaveBeenCalled();
});
it("seleziona solo le righe modificabili e conserva i blocchi in bacheca", () => {
  const { save } = page();
  fireEvent.click(screen.getByLabelText(/Seleziona modificabili/));
  fireEvent.click(screen.getByText("A domani"));
  expect(save).toHaveBeenCalledWith([rows[0], rows[2]], {
    due_date: "2026-12-22",
  });
  fireEvent.click(screen.getByText("Bacheca"));
  expect(screen.getByLabelText("Stato · Posa")).toBeDisabled();
});
it("lascia la scheda consultabile in sola lettura", () => {
  const { open } = page(false);
  expect(screen.queryByLabelText(/Seleziona modificabili/)).toBeNull();
  expect(screen.getByLabelText("Scadenza · Misure")).toBeDisabled();
  fireEvent.click(screen.getByText("Misure"));
  expect(open).toHaveBeenCalledWith("Misure");
});
