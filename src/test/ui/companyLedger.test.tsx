import { describe, it, expect, vi, afterEach } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  within,
} from "@testing-library/react";
import { CompanyLedger } from "@/components/admin/company/CompanyLedger";
import { stamp } from "@/components/admin/company/companyLedgerTime";
afterEach(cleanup);
const open = vi.fn();
function setup() {
  render(
    <CompanyLedger
      title="Ticket"
      columns={["Titolo", "Stato", "Data"]}
      action={null}
      filters={[1]}
      loading={false}
      error=""
      rows={Array.from({ length: 26 }, (_, i) => ({
        id: String(i),
        open,
        extra: "descrizione-" + i,
        date: new Date(2026, 1, i + 1).toISOString(),
        values: ["Prova " + i, i === 1 ? "Risolto" : "Aperto", "data"],
      }))}
    />,
  );
}
describe("Registro azienda", () => {
  it("pagina, cerca nella descrizione, apre e azzera", () => {
    setup();
    fireEvent.click(screen.getByText("Successiva"));
    expect(screen.getByText("Prova 0")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "descrizione-23" },
    });
    fireEvent.click(screen.getByText("Prova 23"));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("Azzera"));
    expect(screen.getByText("Prova 25")).toBeTruthy();
  });
  it("ordina per data e mantiene il limite", () => {
    setup();
    fireEvent.click(screen.getByText(/Data ↓/));
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows.length).toBe(26);
    expect(rows[1].textContent).toContain("Prova 0");
    expect(stamp("invalid")).toBe("—");
  });
});
