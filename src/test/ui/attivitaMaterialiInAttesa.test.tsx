import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, afterEach } from "vitest";
import { MaterialiInAttesa } from "@/components/attivita/MaterialiInAttesa";

const stato = vi.hoisted(() => ({ abilitato: true, leggi: vi.fn(), filtra: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "m" } }) }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewOrders: true, canViewWarehouse: stato.abilitato }),
}));
vi.mock("@/lib/magazzino/righeMagazzino", () => ({ righeMagazzino: stato.leggi }));
function monta() {
  const verifica = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <MaterialiInAttesa company="ditta" order="c1" stock="s1" due="2026-03-01" verifica={verifica} />
  </QueryClientProvider>);
  return verifica;
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it("non legge le forniture senza il permesso magazzino", () => {
  stato.abilitato = false;
  monta();
  expect(stato.leggi).not.toHaveBeenCalled();
});
it("filtra per commessa e richiede conferma solo su comando", async () => {
  stato.abilitato = true;
  stato.leggi.mockReturnValue({
    eq: stato.filtra.mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: async () => ({ data: [{ id: "r", name: "Portoncino", stock_item_id: "s1", status: "ordinato" }], error: null as null }),
  });
  const verifica = monta();
  expect(await screen.findByText(/Portoncino/)).toBeTruthy();
  expect(stato.filtra).toHaveBeenCalledWith("order_id", "c1");
  expect(verifica).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Richiedi conferma/ }));
  expect(verifica).toHaveBeenCalledOnce();
});
