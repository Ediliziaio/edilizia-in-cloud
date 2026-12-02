import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DailyHoursView } from "@/components/personale/DailyHoursPanel";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import type { DailyHoursController } from "@/hooks/useDailyHours";
import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";

vi.mock("@/components/personale/OreMensiliDownload", () => ({ OreMensiliDownload: (): null => null }));

const people = Array.from({ length: 10 }, (_, index) => ({ id: `p-${index + 1}`, name: `Persona ${index + 1}`, active: true }));
const input = () => ({
  allowed: true, canEdit: true, showCosts: false, companyId: "azienda", month: "2026-12", setMonth: vi.fn(),
  loading: false, error: null as string | null, retry: vi.fn(), teamsError: undefined as string | undefined,
  data: { people, activePeople: people, orders: [{ id: "c", name: "Cantiere Rossi" }], lines: [] as DailyHoursLine[], unassigned: [] as DailyHoursUnassigned[] },
  teams: [{ id: "s", name: "Squadra 10", employeeIds: people.map(p => p.id) }],
  save: vi.fn().mockResolvedValue({ id: "r", stato: "approvato", da_valorizzare: false }),
  cancel: vi.fn(), assign: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined), correct: vi.fn(),
}) satisfies DailyHoursController;
afterEach(cleanup);

it("prepara la squadra, modifica le ore di una persona, mostra gli esiti e riprova solo la riga in errore", async () => {
  const controller = input();
  controller.save.mockImplementationOnce(async () => { throw new Error("Conferma non ricevuta"); });
  render(<DailyHoursView controller={controller} orderId="c" />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Altre modalità di registrazione" }), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("menuitem", { name: "Inserimento rapido" }));
  changeFormControl(screen.getByRole("combobox", { name: "Squadra" }), { target: { value: "s" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi squadra" }));
  const personFour = within(screen.getByRole("group", { name: "Persona 4" }));
  fireEvent.change(personFour.getByLabelText("Ordinarie"), { target: { value: "6" } });
  fireEvent.change(personFour.getByLabelText("Straordinarie"), { target: { value: "2" } });
  changeFormControl(personFour.getByRole("combobox", { name: "Tipologia ore" }), { target: { value: "festivo" } });
  fireEvent.click(screen.getByRole("button", { name: "Verifica prima di salvare" }));
  expect(controller.save).not.toHaveBeenCalled();
  expect(screen.getByText(/Persona 4.*6 h \+ 2 h/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Conferma registrazioni" }));
  await screen.findByText("Conferma non ricevuta");
  expect(controller.save).toHaveBeenCalledTimes(10);
  expect(controller.save.mock.calls[3][0]).toMatchObject({ employeeId: "p-4", hours: 6, overtime: 2, teamId: "s", hourType: "festivo" });
  expect(controller.save.mock.calls[4][0]).toMatchObject({ employeeId: "p-5", hours: 8, overtime: 0, teamId: "s" });
  fireEvent.click(screen.getByRole("button", { name: "Riprova le righe da verificare" }));
  await waitFor(() => expect(controller.save).toHaveBeenCalledTimes(11));
  expect(controller.save.mock.calls[10]).toEqual(controller.save.mock.calls[0]);
  await screen.findByText("10 riuscite, 0 da verificare");
});

it("apre il registro dalla griglia mensile con giorno, commessa e persona precompilati", () => {
  const controller = input();
  render(<DailyHoursView controller={controller} initialEntry={{ day: "2026-10-10", employeeId: "p-4", orderId: "c" }} />);
  expect(screen.getByLabelText("Data")).toHaveValue("2026-10-10");
  expect(screen.getByLabelText("Dipendente")).toHaveTextContent("Persona 4");
  expect(screen.getByLabelText("Cantiere / commessa")).toHaveTextContent("Cantiere Rossi");
});
