// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WarehouseManager from "@/pages/azienda/WarehouseManager";

const prova = vi.hoisted(() => ({
  aggiorna: vi.fn(), sincronizza: vi.fn(), leggi: vi.fn(),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: (): null => null }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/components/warehouse/WarehouseSectionsManager", () => ({ WarehouseSectionsManager: (): null => null }));
vi.mock("@/components/warehouse/WarehouseAssignmentsDialog", () => ({ WarehouseAssignmentsDialog: (): null => null }));
vi.mock("@/hooks/useWarehouses", () => ({ useWarehouses: () => ({
  warehouses: [{ id: "deposito", type: "secondary", name: "Prova", is_active: true, position: 0 }],
  updateWarehouse: prova.aggiorna,
}) }));
vi.mock("@/hooks/useWarehouseReferenti", () => ({
  useWarehouseReferenti: prova.leggi,
  useReferenteCandidates: () => ({ employees: [] as never[], subcontractors: [] as never[] }),
  useAllWarehouseReferentiMap: () => ({}),
  referenteToPerson: (r: { persona: unknown }) => r.persona,
}));

const referente = { id: "r", is_primary: true, role_label: "Responsabile",
  persona: { id: "e", kind: "employee", displayName: "Persona di prova" } };
const base = { referenti: [referente], isLoading: false, error: null as Error | null, saveReferenti: prova.sincronizza };
beforeEach(() => { prova.leggi.mockReturnValue(base); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const modifica = () => fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
const salva = () => screen.getByRole("button", { name: "Salva" });
function apri() {
  render(<MemoryRouter><WarehouseManager /></MemoryRouter>);
  modifica();
}

it("salva solo le note senza riscrivere né eliminare i referenti", async () => {
  apri();
  expect(screen.getByText("Persona di prova")).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("Note interne…"), { target: { value: "Esempio" } });
  fireEvent.click(salva());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(prova.aggiorna).toHaveBeenCalledWith(expect.objectContaining({ id: "deposito", notes: "Esempio" }));
  expect(prova.sincronizza).not.toHaveBeenCalled();
});

it.each([
  { referenti: [], error: new Error("errore di lettura") },
  { referenti: [referente, { ...referente, id: "r2", persona: null }] },
])("blocca il salvataggio con referenti assenti per errore o incompleti", (dati) => {
  prova.leggi.mockReturnValue({ ...base, ...dati });
  apri();
  expect(salva()).toBeDisabled();
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.click(salva());
  expect(prova.aggiorna).not.toHaveBeenCalled();
  expect(prova.sincronizza).not.toHaveBeenCalled();
});

it("scarta la rimozione annullata ma consente di togliere esplicitamente l’ultimo referente", async () => {
  apri();
  fireEvent.click(screen.getByTitle("Rimuovi referente"));
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  modifica();
  expect(screen.getByText("Persona di prova")).toBeInTheDocument();
  fireEvent.click(screen.getByTitle("Rimuovi referente"));
  fireEvent.click(salva());
  await waitFor(() => expect(prova.sincronizza).toHaveBeenCalledWith({ warehouse_id: "deposito", referenti: [] }));
  expect(prova.sincronizza).toHaveBeenCalledTimes(1);
});

it("attende il caricamento e distingue un elenco davvero vuoto da un errore", async () => {
  prova.leggi.mockReturnValue({ ...base, referenti: [], isLoading: true });
  const vista = render(<MemoryRouter><WarehouseManager /></MemoryRouter>);
  modifica();
  expect(salva()).toBeDisabled();
  expect(screen.queryByRole("alert")).toBeNull();
  prova.leggi.mockReturnValue({ ...base, referenti: [] });
  vista.rerender(<MemoryRouter><WarehouseManager /></MemoryRouter>);
  fireEvent.change(screen.getByPlaceholderText("Note interne…"), { target: { value: "Esempio" } });
  expect(salva()).toBeEnabled();
  fireEvent.click(salva());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(prova.aggiorna).toHaveBeenCalledTimes(1);
  expect(prova.sincronizza).not.toHaveBeenCalled();
});
