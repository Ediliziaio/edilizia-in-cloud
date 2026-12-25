import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TabUffici } from "@/pages/azienda/personale/tabs/TabUffici";

const stato = vi.hoisted(() => ({ salva: vi.fn(), admin: true }));
const UFFICIO = { id: "u1", nome: "Acquisti", descrizione: null as string | null, responsabile_id: "a", attivo: true, membri: ["a"] };
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: stato.admin, solaLettura: false, isLoading: false }) }));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: () => ({
    data: [["a", "Anna"], ["b", "Bruno"], ["c", "Carla"]].map(([id, first_name]) => ({ id, first_name, last_name: "Rossi" })),
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useUffici", () => ({
  useUffici: () => ({ data: [UFFICIO], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useSalvaUfficio: () => ({ mutate: stato.salva, isPending: false }),
  useEliminaUfficio: () => ({ mutate: vi.fn(), isPending: false }),
}));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() { /* finto */ } unobserve() { /* finto */ } disconnect() { /* finto */ } });
  stato.salva.mockReset();
  stato.admin = true;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("dice chi è fuori da ogni ufficio e ne aggiunge più d'uno con un salvataggio solo, senza togliere chi c'era", () => {
  render(<TabUffici />);
  fireEvent.click(screen.getByRole("button", { name: /Fuori da ogni ufficio\s*2/ }));
  const popup = screen.getByRole("dialog");
  expect(within(popup).queryByText("Anna Rossi")).toBeNull();
  expect(within(popup).getByRole("button", { name: "Aggiungi" })).toBeDisabled();
  fireEvent.click(within(popup).getByLabelText("Bruno Rossi"));
  fireEvent.click(within(popup).getByLabelText("Carla Rossi"));
  fireEvent.click(within(popup).getByRole("button", { name: "Aggiungi 2 persone" }));
  expect(stato.salva).toHaveBeenCalledTimes(1);
  expect(stato.salva.mock.calls[0][0]).toMatchObject({ id: "u1", nome: "Acquisti", responsabile_id: "a", membri: ["a", "b", "c"] });
});

it("chi non può modificare vede i nomi ma nessun comando", () => {
  stato.admin = false;
  render(<TabUffici />);
  expect(screen.queryByRole("button", { name: "Nuovo ufficio" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Fuori da ogni ufficio\s*2/ }));
  const popup = screen.getByRole("dialog");
  expect(within(popup).getByText("Bruno Rossi")).toBeInTheDocument();
  expect(within(popup).queryByRole("checkbox")).toBeNull();
  expect(within(popup).queryByRole("button", { name: "Aggiungi" })).toBeNull();
});
