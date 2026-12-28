import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { diventaPrincipale } from "@/lib/permessi/ruoliUtente";
import { UserRolesPermissionsTab } from "@/components/users/UserRolesPermissionsTab";
import { DEFAULT_PERMISSIONS } from "@/components/users/permissionsDefaults";

vi.mock("@/hooks/useOpportunitiesData", () => ({ usePipelines: () => ({ data: [] as { id: string; name: string }[] }) }));
Object.assign(Element.prototype, { hasPointerCapture: () => false, releasePointerCapture: () => {}, setPointerCapture: () => {}, scrollIntoView: () => {} });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function scheda(permessi = DEFAULT_PERMISSIONS) {
  const cambia = vi.fn();
  render(<UserRolesPermissionsTab user={{ id: "u", first_name: "Luca", last_name: "Prova", role: "company_staff", permissions: permessi }}
    onSave={() => {}} onToggleAdditionalRole={cambia} />);
  return cambia;
}

// Difetti 77 e 79.
it("solo chi sta più in alto del principale lo sostituisce", () => {
  expect(diventaPrincipale("company_staff", "call_center")).toBe(true);
  expect(diventaPrincipale("company_staff", "salesperson")).toBe(true);
  expect(diventaPrincipale("company_staff", "employee")).toBe(false);
  expect(diventaPrincipale("company_admin", "salesperson")).toBe(false);
});

it.each([false, true])("a un Operatore «Diventa Call Center» chiede conferma (risposta %s)", async (risposta) => {
  const domanda = vi.spyOn(window, "confirm").mockReturnValue(risposta);
  const cambia = scheda();
  expect(screen.queryByText("Anche Call Center")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: /Diventa Call Center/ }));
  await vi.waitFor(() => expect(domanda).toHaveBeenCalledTimes(1));
  expect(domanda.mock.calls[0][0]).toContain("Ruolo principale");
  await Promise.resolve();
  expect(cambia).toHaveBeenCalledTimes(risposta ? 1 : 0);
});

it("cambiando ruolo, la pagina dice che la Sola lettura resta", async () => {
  scheda({ ...DEFAULT_PERMISSIONS, sola_lettura: true });
  fireEvent.pointerDown(screen.getByRole("combobox", { name: "Ruolo principale" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: /Venditore/ }));
  expect(screen.getByText(/Resta in «Sola lettura»/)).toBeTruthy();
});
