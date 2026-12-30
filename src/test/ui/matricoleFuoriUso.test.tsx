import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/** 30/12/2026 — Matricole «Difettoso» e «Smaltito»: il comando c'è solo dove il pezzo si può togliere. */
const mutate = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: true, solaLettura: false }) }));
vi.mock("@/hooks/warehouse/useStockUnits", () => ({
  useStockUnitsMutations: () => ({ fuoriUso: { mutate, isPending: false } }),
  useStockUnitsList: () => ({
    data: [
      { id: "a", serial_number: "SN-A", status: "available" },
      { id: "d", serial_number: "SN-D", status: "defective" },
      { id: "s", serial_number: "SN-S", status: "scrapped" },
      { id: "r", serial_number: "SN-R", status: "reserved" },
    ],
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock("@/components/warehouse/WarrantyExportDialog", () => ({ WarrantyExportDialog: (): null => null }));
import { StockUnitsDrilldownSheet } from "@/components/warehouse/StockUnitsDrilldownSheet";

afterEach(cleanup);
describe("comandi sulle matricole", () => {
  it("offre solo i passaggi ammessi e chiede conferma", () => {
    render(<StockUnitsDrilldownSheet open onOpenChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Segna difettoso SN-A" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Segna smaltito SN-D" })).toBeInTheDocument();
    for (const nome of ["Segna difettoso SN-D", "Segna smaltito SN-S", "Segna difettoso SN-R", "Segna smaltito SN-R"]) {
      expect(screen.queryByRole("button", { name: nome })).toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: "Segna difettoso SN-A" }));
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
    expect(mutate).toHaveBeenCalledWith({ id: "a", stato: "defective" });
  });
});
