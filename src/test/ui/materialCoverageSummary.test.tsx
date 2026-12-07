import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MaterialCoverageSummary } from "@/components/orders/generali/moduli/MaterialCoverageSummary";
import { operationalMaterialCoverage } from "@/lib/operations/materialCoverage";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string, vars?: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key) => vars?.[key] ?? key) }));
afterEach(cleanup);
const item = { id: "material-1", name: "Materiale", quantity: 20, unita_misura: "pz", stock_item_id: "stock", warehouse_supply_quantity: 12, warehouse_reserved_quantity: 12, fulfillment_status: "received" };
const options = { today: "2026-12-04" };
describe("operational material summary", () => {
  it("shows native reserved and purchase residual without a readiness badge", () => {
    render(<MaterialCoverageSummary unit="pz" coverage={operationalMaterialCoverage(item, { state: "ready", data: [] }, options)} />);
    expect(screen.getByText("12 pz riservati · 8 pz da ordinare")).toBeInTheDocument();
    expect(screen.queryByText(/pronto/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("preserves the six-decimal native residual instead of showing zero", () => {
    render(<MaterialCoverageSummary unit="kg" coverage={operationalMaterialCoverage({ ...item, quantity: 0.000001, unita_misura: "kg", stock_item_id: null, warehouse_supply_quantity: null }, { state: "ready", data: [] }, options)} />);
    expect(screen.getByText("0,000001 kg da ordinare")).toBeInTheDocument();
  });
  it("denied source never exposes quantities", () => {
    render(<MaterialCoverageSummary unit="pz" coverage={operationalMaterialCoverage(item, { state: "denied" }, options)} />);
    expect(screen.getByText("Copertura da verificare")).toBeInTheDocument();
    expect(screen.queryByText(/12|20|8/)).not.toBeInTheDocument();
  });
  it("a released reservation does not suggest another reservation or prove consumption", () => {
    render(<MaterialCoverageSummary unit="pz" coverage={operationalMaterialCoverage({ ...item, warehouse_reserved_quantity: 0 }, { state: "ready", data: [] }, options)} />);
    expect(screen.getByText("Quota da scorta: verifica prelievi e riserve")).toBeInTheDocument();
    expect(screen.queryByText(/12 pz riservati/)).not.toBeInTheDocument();
    expect(screen.queryByText(/consumati|prenota/i)).not.toBeInTheDocument();
  });
});
