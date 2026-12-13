import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { CaricoRapidoSheet } from "@/components/warehouse/CaricoRapidoSheet";
import type { PromoteNoMatchResult } from "@/hooks/warehouse/useBatchScannerEntries";

const state = vi.hoisted(() => ({ costs: false, insert: vi.fn(), resolved: vi.fn(), save: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: true, isLoading: false, canViewCosts: state.costs }) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === "carico-rapido-warehouses"
      ? [{ id: "centrale", is_default: true, name: "Centrale" }, { id: "deposito", name: "Deposito" }] : [],
    isLoading: false,
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => ({
    insert: (row: unknown) => {
      state.insert(table, row);
      return { select: () => ({ single: async () => ({ data: { id: "item", name: "Cavo", tracking_mode: "fungible" }, error: null as null }) }) };
    },
  }) },
}));
vi.mock("@/hooks/warehouse/useBatchCarico", () => ({ useBatchCarico: () => ({ mutateAsync: state.save }) }));
vi.mock("@/components/warehouse/ManualArticleAdder", () => ({ ManualArticleAdder: (): null => null }));
vi.mock("@/components/warehouse/BatchBarcodeScanner", () => ({
  BatchBarcodeScanner: ({ onRequestCreateItem }: { onRequestCreateItem: (code: string) => Promise<PromoteNoMatchResult> }) =>
    <button onClick={() => void onRequestCreateItem("123").then(state.resolved)}>Nuovo codice</button>,
}));
vi.mock("@/components/warehouse/StockItemDialog", () => ({
  StockItemDialog: ({ open, onSave }: { open: boolean; onSave: (row: unknown) => void }) =>
    open ? <button onClick={() => onSave({ name: "Cavo", unita_misura: "m", unit_cost: 5, quantity: 14 })}>Salva scheda</button> : null,
}));

it.each([false, true])("salva solo la scheda nel deposito scelto, con accesso costi %s", async (costs) => {
  vi.clearAllMocks();
  state.costs = costs;
  render(<MemoryRouter><CaricoRapidoSheet initialWarehouseId="deposito" open onOpenChange={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Scannerizza" }));
  fireEvent.click(screen.getByRole("button", { name: /Inizia scansione/ }));
  fireEvent.click(await screen.findByText("Nuovo codice"));
  fireEvent.click(await screen.findByText("Salva scheda"));
  await waitFor(() => expect(state.resolved).toHaveBeenCalledOnce());
  expect(state.insert).toHaveBeenCalledWith("warehouse_stock", expect.objectContaining({
    warehouse_id: "deposito", company_id: "demo", unita_misura: "m", quantity: 0,
    unit_cost: costs ? 5 : 0, prezzo_da_definire: !costs,
  }));
  expect(state.resolved.mock.calls[0][0]).toMatchObject({ unitOfMeasure: "m", purchasePrice: costs ? 5 : undefined });
  expect(state.save).not.toHaveBeenCalled();
});
