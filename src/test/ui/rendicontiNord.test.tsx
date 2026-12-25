import { it, expect, vi } from "vitest";
import { fireEvent, render, screen, within, cleanup } from "@testing-library/react";
import Rendiconti from "@/components/orders/RendicontiPeriodoAzienda";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "test" } }) }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewOrders:true, canViewCustomers:true, canViewOrderAmounts: true, canEditOrders: true }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/orders/OfficeSelect", () => ({ OfficeSelect: (): null => null }));
vi.mock("@/components/orders/RendicontoGiornalieroEditor", () => ({
  RendicontoGiornalieroEditor: (): null => null,
}));
vi.mock("@/components/orders/SalAppalto", () => ({
  default: ({ orderId }: { orderId: string | null }) => <span>scope-{orderId ?? "all"}</span>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: () => {} }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "appalto-sal"
        ? { perCommittente: new Map(), perCommessa: new Map() }
        : [100.1, 50.2, 200.4, 900].map((totale, i) => ({
            id: String(i),
            totale,
            data: "2026-12-01",
            stato: "confermato",
            order_id: "AABC"[i],
            commessa_nome: ["Lotto Nord 1", "Lotto Nord 1", "Lotto Nord 2", "Deposito Sud"][i],
            committente_id: "x",
            committente_nome: "Alfa",
            senza_prezzo: 0,
            sciolte: i === 1 || i === 2,
            righe: 1,
          })),
  }),
}));
it("mostra le commesse fuori ricerca prima di includerle e conserva Prepara sulla singola", () => {
  render(<Rendiconti />);
  fireEvent.change(screen.getByLabelText("Cerca committente o commessa"), { target: { value: "Nord" } });
  expect(screen.getByRole("table").textContent).toContain("350,70");
  fireEvent.click(screen.getByRole("button", { name: /Tutte.*3.*250,70/ }));
  expect(screen.getByRole("dialog").textContent).toContain("Deposito Sud");
  fireEvent.click(screen.getByText("Includi tutte le commesse"));
  expect(screen.getByRole("dialog").textContent).toContain("scope-all");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(within(screen.getByText("Lotto Nord 1").closest("tr")!).getByText("Prepara"));
  expect(screen.getByRole("dialog").textContent).toContain("scope-A");
  cleanup();
});
vi.mock("react-router-dom", () => ({ Link: "a" }));
