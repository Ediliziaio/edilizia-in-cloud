/** «Trattenuta bancaria» sta nel conto economico, sotto i margini, e li lascia uguali alla fascia. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: true, canEditOrders: false }) }));
vi.mock("@/hooks/useStimeAFinire", () => ({
  useStimeAFinire: () => ({ data: undefined, isSuccess: false, isLoading: false, isError: false }),
  useSalvaStimeAFinire: () => ({ mutate: vi.fn(), isPending: false }),
}));
import { PrevisioneFineLavori, type PrevisioneFineLavoriProps } from "@/components/orders/PrevisioneFineLavori";

const trattenuta = { colonne: { budget: 902, consuntivo: 451, aFinire: 451, finale: 902, delta: 0 }, stimata: true, daVerificare: false };
const monta = (x: Partial<PrevisioneFineLavoriProps> = {}) => render(<PrevisioneFineLavori righe={[]} impegniOda={{}} subappaltiDaMaturare={0}
  ricavi={{ budget: 10000, maturati: 5000, finali: 10000 }} struttura={{ budget: 1000, maturata: 500, futura: 500 }}
  maturatoStimato={false} mostraMargini trattenuta={trattenuta} {...x} />);
const riga = (nome: string) => screen.getByRole("button", { name: nome }).closest("tr")!.textContent!;
afterEach(cleanup);

it("la voce si toglie dopo la struttura, e il margine di prima non cambia", () => {
  monta();
  expect(riga("Trattenuta bancaria")).toContain("costo senza fattura · stima");
  expect(riga("Trattenuta bancaria")).toContain("451,00");
  expect(riga("Margine dopo struttura")).toContain("4.500,00");
  expect(riga("Margine dopo trattenuta")).toContain("4.049,00");
  fireEvent.click(screen.getByRole("button", { name: "Trattenuta bancaria" }));
  expect(screen.getByText(/si recupera nella dichiarazione dei redditi/)).toBeTruthy();
});
it("senza bonus la voce non c'è; senza «Margini» resta il costo, non il margine", () => {
  monta({ trattenuta: null });
  expect(screen.queryByText("Trattenuta bancaria")).toBeNull();
  cleanup();
  monta({ mostraMargini: false });
  expect(screen.getByText("Trattenuta bancaria")).toBeTruthy();
  expect(screen.queryByText("Margine dopo trattenuta")).toBeNull();
});
