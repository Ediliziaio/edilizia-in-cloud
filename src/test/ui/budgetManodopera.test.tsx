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
const voce = { nome: "Operaia", riga, tariffa: 30 };
const props = { orderId: "o", chiudi: vi.fn(), setInvio: vi.fn() };
it("calcola con la tariffa disponibile senza trasformare le ore registrate in piano", async () => {
  render(<BudgetManodopera {...props} voci={[voce]} />);
  const input = screen.getByLabelText("Ore previste");
  expect(input).toHaveValue("");
  fireEvent.change(input, { target: { value: "-1" } });
  expect(screen.getByText("Salva previsto")).toBeDisabled();
  fireEvent.change(input, { target: { value: "2,5" } });
  expect(screen.getAllByText("75,00 €")).toHaveLength(2);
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
  render(<BudgetManodopera {...props} voci={[{ ...voce, riga: { ...riga, planned_hours: 5, planned_hourly_rate: 24 } }]} />);
  expect(screen.getAllByText("120,00 €")).toHaveLength(2);
  db.single.mockResolvedValue({ data: null, error: new Error() });
  fireEvent.click(screen.getByText("Salva previsto"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(db.refresh).not.toHaveBeenCalled();
});
it("non usa il costo consuntivo se manca la tariffa", () => {
  render(<BudgetManodopera {...props} voci={[{ ...voce, tariffa: null }]} />);
  expect(screen.getByText("Salva previsto")).toBeDisabled();
});
it("somma solo le ore inserite e riprova solo la riga in conflitto", async () => {
  render(<BudgetManodopera {...props} voci={[voce, { ...voce, nome: "Luca", riga: { ...riga, id: "b" } },
    { ...voce, nome: "Anna", riga: { ...riga, id: "c" } }]} />);
  const campi = screen.getAllByRole("textbox");
  fireEvent.change(campi[0], { target: { value: "2,5" } });
  fireEvent.change(campi[1], { target: { value: "3" } });
  expect(screen.getByText("5,5 h")).toBeVisible();
  expect(screen.getByText("165,00 €")).toBeVisible();
  expect(screen.getByText("Subtotale")).toBeVisible();
  expect(screen.getByText("2 / 3")).toBeVisible();
  db.single.mockResolvedValueOnce({ data: { planned_hours: 2.5, planned_hourly_rate: 30, cost_preventivo: 75 } })
    .mockResolvedValueOnce({ error: new Error() })
    .mockResolvedValueOnce({ data: { planned_hours: 3, planned_hourly_rate: 30, cost_preventivo: 90 } });
  fireEvent.click(screen.getByText("Salva previsto"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(db.update).toHaveBeenCalledTimes(2);
  expect(props.chiudi).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("3")).toBeVisible();
  fireEvent.click(screen.getByText("Salva previsto"));
  await waitFor(() => expect(props.chiudi).toHaveBeenCalledOnce());
  expect(db.update).toHaveBeenCalledTimes(3);
  expect(db.eq).not.toHaveBeenCalledWith("id", "c");
});
