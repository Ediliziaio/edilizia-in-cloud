import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BudgetManodopera } from "@/components/orders/BudgetManodopera";

const db = vi.hoisted(() => ({
  update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), single: vi.fn(),
  refresh: vi.fn(), invalidateQueries: vi.fn(),
}));
vi.mock("@/lib/orders/refreshWorkQueries", () => ({ refreshWorkQueries: db.refresh }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => db }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "co" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => db } }));
beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of [db.update, db.eq, db.is, db.select]) fn.mockReturnValue(db);
});
afterEach(cleanup);
const riga: import("@/lib/orders/laborEconomics").LaborLedgerRow = { id: "a", employee_id: "e", employee: null, hours_worked: 8, total_cost: 208, hourly_rate: 26,
  phase_id: "p", fase: { name: "Rilievo" }, cost_preventivo: null, planned_hours: null, planned_hourly_rate: null };
it("calcola con la tariffa disponibile senza trasformare le ore registrate in piano", async () => {
  render(<BudgetManodopera orderId="o" nome="Operaia" riga={riga} tariffa={30} />);
  const input = screen.getByLabelText("Ore previste");
  expect(input).toHaveValue("");
  fireEvent.change(input, { target: { value: "-1" } });
  expect(screen.getByText("Salva previsto")).toBeDisabled();
  fireEvent.change(input, { target: { value: "2,5" } });
  expect(screen.getByText("75,00 €")).toBeVisible();
  expect(db.update).not.toHaveBeenCalled();
  const patch = { planned_hours: 2.5, planned_hourly_rate: 30, cost_preventivo: 75 };
  db.single.mockResolvedValue({ data: patch });
  fireEvent.click(screen.getByText("Salva previsto"));
  await waitFor(() => expect(db.refresh).toHaveBeenCalledOnce());
  expect(db.update).toHaveBeenCalledWith(patch);
  expect(db.eq).toHaveBeenCalledWith("order_id", "o");
  expect(db.eq).toHaveBeenCalledWith("phase_id", "p");
  expect(db.is).toHaveBeenCalledWith("cost_preventivo", null);
});
it("usa il piano salvato prima della tariffa attuale e segnala conflitti senza dichiarare successo", async () => {
  render(<BudgetManodopera orderId="o" nome="Operaia" riga={{ ...riga, planned_hours: 5, planned_hourly_rate: 24 }} tariffa={30} />);
  expect(screen.getByText("120,00 €")).toBeVisible();
  db.single.mockResolvedValue({ data: null, error: new Error() });
  fireEvent.click(screen.getByText("Salva previsto"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(db.refresh).not.toHaveBeenCalled();
});
it("non usa il costo consuntivo se manca la tariffa", () => {
  render(<BudgetManodopera orderId="o" nome="Operaia" riga={riga} tariffa={null} />);
  expect(screen.queryByText("Salva previsto")).toBeNull();
});
