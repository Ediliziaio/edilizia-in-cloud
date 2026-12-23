import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OreDiverseMese } from "@/components/personale/OreDiverseMese";
import { giornateDiverse } from "@/lib/personale/chiusuraMese";

const linea = (employeeId: string, day: string, hours: number, pending = false) => ({ key: `${employeeId}${day}${hours}`, reportId: "r", orderId: "o1", employeeId, day, hours, pending });
const giornata = (profilo_id: string, data: string, ore_lavorate: number | null, stato = "presente") => ({ profilo_id, data, stato, ore_lavorate, updated_at: "v1" });
const PROFILI = [{ id: "p1", employee_id: "e1", nome: "Anna", cognome: "Bianchi" }, { id: "p2", employee_id: "e2", nome: "Luca", cognome: "Verdi" }];
const m = vi.hoisted(() => ({ p: {} as Record<string, unknown>, linee: [] as unknown[], giornate: [] as unknown[], errore: null as string | null, form: vi.fn() }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.p }));
vi.mock("@/hooks/useOrganigramma", () => ({ useAllHrProfili: () => ({ data: PROFILI }) }));
vi.mock("@/hooks/useDailyHours", () => ({ useDailyHours: () => ({ allowed: true, canEdit: true, error: m.errore, retry: vi.fn(), data: m.errore ? undefined : { lines: m.linee, orders: [{ id: "o1", name: "Villa Rossi" }] } }) }));
vi.mock("@/hooks/useGiornate", () => ({ useGiornate: () => ({ data: m.giornate, isError: false, refetch: vi.fn() }) }));
vi.mock("@/components/personale/HrMensileRettifica", () => ({ HrMensileRettifica: (props: Record<string, unknown>) => { m.form(props); return <p>modulo</p>; } }));
beforeEach(() => { vi.clearAllMocks(); Object.assign(m, { p: { canEditPersone: true, solaLettura: false, isLoading: false }, errore: null, linee: [linea("e1", "2026-11-03", 8)], giornate: [giornata("p1", "2026-11-03", 7)] }); });
afterEach(cleanup);

it("solo le giornate davvero diverse: somma i cantieri e lascia fuori quello che ha già il suo passo", () => {
  const linee = [linea("e1", "2026-11-02", 4), linea("e1", "2026-11-02", 5), linea("e1", "2026-11-03", 8), linea("e1", "2026-11-04", 8), linea("e1", "2026-11-04", 1, true), linea("e1", "2026-11-05", 8), linea("e1", "2026-11-06", 8), linea("e2", "2026-11-02", 3)];
  const presenze = [giornata("p1", "2026-11-02", 8), giornata("p1", "2026-11-03", 8.25), giornata("p1", "2026-11-04", 6), giornata("p1", "2026-11-06", 0, "ferie"), giornata("p2", "2026-11-02", 5, "permesso")];
  expect(giornateDiverse(linee, PROFILI, presenze).map((d) => [d.profilo, d.data, d.cantiere, d.presenza, d.linee.length])).toEqual([["p1", "2026-11-02", 9, 8, 2], ["p2", "2026-11-02", 3, 5, 1]]);
  // Chi ha due schede non si indovina.
  expect(giornateDiverse(linee, [...PROFILI, { id: "p3", employee_id: "e1" }], presenze).map((d) => d.profilo)).toEqual(["p2"]);
});

it("si apre a richiesta e si corregge lì, con le ore del cantiere già dentro", () => {
  render(<OreDiverseMese mese="2026-11" />);
  expect(screen.getByText("1 giornata")).toBeTruthy();
  expect(screen.queryByText(/Anna Bianchi/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Ore diverse fra cantiere e presenza/ }));
  expect(screen.getByText("Cantiere 8 h · Presenza 7 h")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Correggi: Anna Bianchi/ }));
  expect(m.form.mock.calls[0][0]).toMatchObject({ profiloId: "p1", giorno: "2026-11-03", inizialmenteAperto: true, cella: { giornata: { ore_lavorate: 7 }, oreCantiere: [{ hours: 8 }] } });
});

it("niente da dire quando coincidono o a chi può solo guardare; se non si legge lo dice", () => {
  m.giornate = [giornata("p1", "2026-11-03", 8)];
  const { container } = render(<OreDiverseMese mese="2026-11" />);
  expect(container.innerHTML).toBe(""); cleanup();
  m.giornate = [giornata("p1", "2026-11-03", 7)]; m.p = { canEditPersone: true, solaLettura: true, isLoading: false };
  expect(render(<OreDiverseMese mese="2026-11" />).container.innerHTML).toBe(""); cleanup();
  m.p = { canEditPersone: true, solaLettura: false, isLoading: false }; m.errore = "rete";
  render(<OreDiverseMese mese="2026-11" />);
  expect(screen.getByRole("alert").textContent).toContain("non si legge");
});
