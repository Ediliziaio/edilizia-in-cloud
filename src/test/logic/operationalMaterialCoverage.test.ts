import { describe, expect, it } from "vitest";
import { materialStockPools, operationalMaterialCoverage, type OperationalMaterial } from "@/lib/operations/materialCoverage";
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";
const base: OperationalMaterial = { id: "material-1", name: "Materiale", quantity: 20, unita_misura: "pz", stock_item_id: "stock-1", warehouse_supply_quantity: 12, warehouse_reserved_quantity: 12, fulfillment_status: "received" };
const opts = { today: "2026-12-04", dueDay: "2026-12-08" };
const purchase = (extra: Partial<ProcurementCoverage> = {}): ProcurementCoverage => ({ id: "purchase-row", order_item_id: "material-1", quantity: 8, quantity_received: 0, unit_of_measure: "pz", purchase_orders: { id: "purchase", oda_number: "DEMO", status: "inviato", expected_delivery_date: "2026-12-07" }, ...extra });
const check = (item = base, rows: ProcurementCoverage[] = []) => operationalMaterialCoverage(item, { state: "ready", data: rows }, opts);
describe("native operational material coverage", () => {
  it("20 required,12 actually reserved,8 remain without changing the native plan", () => {
    expect(check()).toMatchObject({ state: "verified", quantities: { required: 20, reserved: 12, procurementRemaining: 8, stockOutsideReservation: 0 }, reasons: ["purchase_missing"] });
  });
  it("an allocated stock quota is not a current reservation or proof of consumption", () => {
    expect(check({ ...base, warehouse_reserved_quantity: 0 })).toMatchObject({ quantities: { procurementRemaining: 8, reserved: 0, stockOutsideReservation: 12 }, reasons: ["stock_allocation_to_verify", "purchase_missing"] });
  });
  it.each(["denied", "error", "unknown", "loading"] as const)("%s source has no quantities, including cached payloads", state => {
    expect(operationalMaterialCoverage(base, { state, data: [purchase()] } as never, opts)).toMatchObject({ state, quantities: null, reasons: [`source_${state}`] });
  });
  it("zero purchases is a verified zero rather than an unavailable source", () => { expect(check().quantities?.purchaseIssued).toBe(0); });
  it("drafts reduce the native preparation residual but do not become issued orders", () => {
    expect(check(base, [purchase({ purchase_orders: { id: "purchase", oda_number: "DEMO", status: "bozza" } })])).toMatchObject({ quantities: { procurementRemaining: 0, purchaseDrafted: 8, purchaseIssued: 0 }, reasons: ["draft_not_issued"] });
  });
  it("late arrival remains distinct from an outstanding purchase", () => {
    expect(check(base, [purchase({ purchase_orders: { id: "purchase", oda_number: "DEMO", status: "parziale", expected_delivery_date: "2026-12-09" }, quantity_received: 3 })])).toMatchObject({ quantities: { procurementRemaining: 0, purchaseIssued: 8, supplierReceived: 3 }, reasons: ["delivery_late", "supplier_receipt_not_site_delivery"] });
  });
  it("a supplier receipt cannot certify site delivery or consumption", () => {
    expect(check(base, [purchase({ quantity_received: 8 })]).reasons).toContain("supplier_receipt_not_site_delivery");
  });
  it("canceled orders never cover the residual", () => {
    expect(check(base, [purchase({ purchase_orders: { id: "purchase", oda_number: "DEMO", status: "annullato" } })]).quantities?.procurementRemaining).toBe(8);
  });
  it("unknown and mismatched units expose no comparable quantities", () => {
    expect(check({ ...base, unita_misura: null }).quantities).toBeNull();
    expect(check(base, [purchase({ unit_of_measure: "kg" })])).toMatchObject({ state: "review", quantities: null, reasons: ["unit_mismatch"] });
  });
  it("a stale reservation requires reconciliation, without purchasing or reserving again", () => {
    expect(operationalMaterialCoverage(base, { state: "ready", data: [] }, { ...opts, reservationExpiresAt: "2026-12-03T00:00:00Z", evaluatedAt: "2026-12-04T12:00:00Z" })).toMatchObject({ quantities: { reserved: 0, stockOutsideReservation: 12, procurementRemaining: 8 }, reasons: ["reservation_expired", "stock_allocation_to_verify", "purchase_missing"] });
  });
  it("an expiry with no evaluation instant does not invent an expiration time", () => {
    expect(operationalMaterialCoverage(base, { state: "ready", data: [] }, { ...opts, reservationExpiresAt: "2026-12-04T18:00:00Z" })).toMatchObject({ state: "review", quantities: null, reasons: ["reservation_time_unknown"] });
  });
  it("a return updates native stock availability only, never subtracts supplier receipt twice", () => {
    const rows = [purchase({ quantity_received: 3 })];
    expect(check(base, rows).quantities?.supplierReceived).toBe(3);
    expect(materialStockPools({ state: "ready", data: [{ id: "stock-1", unit: "pz", quantityAvailable: 4 }] })).toEqual({ state: "ready", data: [{ id: "stock-1", unit: "pz", quantityAvailable: 4 }] });
  });
  it("shared stock is one pool, not twelve available for each concurrent demand", () => {
    const stock = { id: "stock-1", unit: "pz", quantityAvailable: 12 };
    const result = materialStockPools({ state: "ready", data: [stock, stock] });
    expect(result).toEqual({ state: "ready", data: [stock] });
    expect(check({ ...base, id: "material-2", warehouse_reserved_quantity: 0 }).quantities?.reserved).toBe(0);
  });
  it("inconsistent repeated pool snapshots require a fresh read", () => {
    expect(materialStockPools({ state: "ready", data: [{ id: "s", unit: "pz", quantityAvailable: 12 }, { id: "s", unit: "pz", quantityAvailable: 8 }] })).toEqual({ state: "unknown" });
  });
  it("duplicate purchase rows are not counted twice", () => { expect(check(base, [purchase(), purchase()])).toMatchObject({ state: "review", quantities: null, reasons: ["duplicate_purchase_row"] }); });
  it("rejects numeric overflow and unknown native purchase states", () => {
    expect(check({ ...base, quantity: 1e308, stock_item_id: null, warehouse_supply_quantity: 0 }).quantities).toBeNull();
    expect(check({ ...base, quantity: 1e308, warehouse_supply_quantity: 1e308, warehouse_reserved_quantity: 0 }).quantities).toBeNull();
    expect(check(base, [purchase({ purchase_orders: { id: "purchase", oda_number: "DEMO", status: "unknown" } })]).quantities).toBeNull();
  });
  it.each([NaN, Infinity, -1])("rejects invalid quantities %s", quantity => { expect(check({ ...base, quantity }).quantities).toBeNull(); });
  it("a received quantity above its purchase quantity is not normalized into coverage", () => { expect(check(base, [purchase({ quantity_received: 9 })]).quantities).toBeNull(); });
});
