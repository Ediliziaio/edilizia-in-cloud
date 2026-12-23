import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const stato = vi.hoisted(() => ({ salva: vi.fn(), elimina: vi.fn(), errore: vi.fn(), tariffe: [] as unknown[] }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({ useSuperAdminPermissions: () => ({ permissions: { can_manage_companies: true } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: stato.errore } }));
vi.mock("@/lib/prezzario/manodopera", () => ({
  useManodoperaTariffe: () => ({ data: stato.tariffe, isLoading: false, error: null as Error | null }),
  useSalvaManodopera: () => ({ mutate: stato.salva, isPending: false }),
  useEliminaManodopera: () => ({ mutate: stato.elimina, isPending: false }),
}));

import ManodoperaTariffe from "@/pages/admin/ManodoperaTariffe";

beforeEach(() => {
  vi.clearAllMocks();
  stato.tariffe = ["comune", "qualificato", "specializzato", "quarto_livello"].map((qualifica, i) => (
    { id: `mi-${i}`, regione: "Lombardia", provincia: "MI", anno: 2026, qualifica, costo_orario: 28 + i, fonte: "Ministero" }));
});
afterEach(cleanup);

it("una riga per provincia: si correggono i costi insieme, sulle stesse tariffe", () => {
  render(<ManodoperaTariffe />);
  expect(screen.getByText("1 su 107")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Milano/ }));
  const popup = screen.getByRole("dialog", { name: "Milano" });
  fireEvent.change(within(popup).getByLabelText("Comune"), { target: { value: "29,50" } });
  fireEvent.click(within(popup).getByRole("button", { name: "Salva" }));
  const righe = stato.salva.mock.calls[0][0];
  expect(righe.map((r: { id: string; costo_orario: number }) => [r.id, r.costo_orario])).toEqual([["mi-0", 29.5], ["mi-1", 29], ["mi-2", 30], ["mi-3", 31]]);
});

it("una provincia mancante si trova col filtro e non si salva a metà", () => {
  render(<ManodoperaTariffe />);
  fireEvent.click(screen.getByRole("button", { name: /Da completare/ }));
  expect(screen.queryByRole("button", { name: /^Milano/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Sud Sardegna/ }));
  const popup = screen.getByRole("dialog", { name: "Sud Sardegna" });
  fireEvent.change(within(popup).getByLabelText("Fonte"), { target: { value: "Ministero" } });
  fireEvent.change(within(popup).getByLabelText("Comune"), { target: { value: "27" } });
  fireEvent.click(within(popup).getByRole("button", { name: "Salva" }));
  expect(stato.salva).not.toHaveBeenCalled();
  expect(stato.errore).toHaveBeenCalledWith(expect.stringContaining("Operaio qualificato"));
});
