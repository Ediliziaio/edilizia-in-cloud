import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InventoryPresets } from "@/components/warehouse/InventoryPresets";
import type { WarehouseInventoryMetricKey } from "@/components/warehouse/WarehouseInventoryStats";

it("propone solo indicatori autorizzati e permette di tornare alle sole quantità", () => {
  const onChange = vi.fn();
  const physical: WarehouseInventoryMetricKey[] = ["stock_items", "low_stock", "incoming_7d"];
  const permitted: WarehouseInventoryMetricKey[] = [...physical, "missing_cost", "inventory_value"];
  const { rerender } = render(<InventoryPresets permitted={physical} selected={permitted} onChange={onChange} />);
  expect(screen.queryByText("Ufficio")).toBeNull();
  rerender(<InventoryPresets permitted={permitted} selected={physical} onChange={onChange} />);
  expect(screen.getByRole("button", { name: /Magazzino/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText(/fatturat/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Ufficio/ }));
  expect(onChange).toHaveBeenLastCalledWith(permitted);
  rerender(<InventoryPresets permitted={permitted} selected={permitted} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: /Magazzino/ }));
  expect(onChange).toHaveBeenLastCalledWith(physical);
});
