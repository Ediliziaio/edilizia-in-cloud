import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OrdineRapportiniCampo } from "@/components/orders/OrdineRapportiniCampo";

const state = vi.hoisted(() => ({ esporta: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" }, role: "company_staff" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: false, canViewCosts: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "order-campo-rapportini" ? [
      { id: "ottobre", stato: "approvato", data_lavoro: "2026-10-12", ore_lavorate: 7 },
      { id: "settembre", stato: "inviato", data_lavoro: "2026-09-10", ore_lavorate: 8 },
    ] : [], isLoading: false, isError: false,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/orders/TotaliCampiCommessa", () => ({ TotaliCampiCommessa: (): null => null }));
vi.mock("@/components/orders/EsportaRapportiniExcel", () => ({
  EsportaRapportiniExcel: ({ rapportini }: { rapportini: { id: string }[] }) =>
    <button onClick={() => state.esporta(rapportini.map(r => r.id))}>Esporta Excel</button>,
}));

afterEach(cleanup);

it("il pulsante Excel della commessa riceve tutte le righe del mese filtrato", () => {
  render(<OrdineRapportiniCampo orderId="commessa" />);
  fireEvent.change(screen.getByRole("combobox", { name: "Mese dei rapportini" }), { target: { value: "2026-10" } });
  fireEvent.click(screen.getByRole("button", { name: "Esporta Excel" }));
  expect(state.esporta).toHaveBeenLastCalledWith(["ottobre"]);
});
