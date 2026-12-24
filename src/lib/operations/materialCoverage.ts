/** Read-only projection of the native procurement plan. Never reserves stock,
 * creates purchases, converts units or certifies job readiness. */
import { planMaterial, type ProcurementCoverage, type ProcurementItem } from "@/lib/orders/materialProcurement";
import { ODA_STATI_EMESSI, ODA_STATUSES } from "@/lib/odaStatus";

export type MaterialSource<T> = { state: "ready"; data: T } | { state: "loading" | "unknown" | "denied" | "error" };
export type OperationalMaterial = ProcurementItem & {
  warehouse_reserved_quantity?: number | null;
  fulfillment_status?: string | null;
};
export type MaterialCoverageReason = "source_loading" | "source_unknown" | "source_denied" | "source_error"
  | "invalid_quantity" | "unknown_unit" | "unit_mismatch" | "duplicate_purchase_row" | "native_review"
  | "stock_allocation_to_verify" | "reservation_expired" | "reservation_time_unknown" | "purchase_missing" | "draft_not_issued"
  | "delivery_late" | "delivery_date_unknown" | "supplier_receipt_not_site_delivery";
export interface OperationalMaterialCoverage {
  ruleVersion: "native-materials-v1";
  /** verified refers to the projection's inputs, never to readiness of the job. */
  state: "verified" | "loading" | "unknown" | "denied" | "error" | "review";
  reasons: MaterialCoverageReason[];
  quantities: null | {
    required: number;
    /** Native allocated stock, reserved or already issued; never merely free stock. */
    plannedFromStock: number;
    reserved: number;
    stockOutsideReservation: number;
    purchaseDrafted: number;
    purchaseIssued: number;
    supplierReceived: number;
    /** Same semantics as planMaterial.remaining: also excludes drafts already prepared. */
    procurementRemaining: number;
  };
  dueDay: string | null;
}
const unit = (value: string | null | undefined) => value?.trim().toLowerCase() ?? "";
const validQuantity = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const round = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
const day = (value: string | null | undefined) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
};

export function operationalMaterialCoverage(
  item: OperationalMaterial,
  purchases: MaterialSource<readonly ProcurementCoverage[]>,
  options: { dueDay?: string | null; today: string; reservationExpiresAt?: string | null; evaluatedAt?: string } ,
): OperationalMaterialCoverage {
  const result: OperationalMaterialCoverage = { ruleVersion: "native-materials-v1", state: "review", reasons: [], quantities: null, dueDay: day(options.dueDay) };
  if (purchases.state !== "ready") return { ...result, state: purchases.state, reasons: [`source_${purchases.state}`] };
  if (!item.id || !validQuantity(item.quantity) || item.quantity <= 0 || !day(options.today)) return { ...result, reasons: ["invalid_quantity"] };
  const rows = purchases.data.filter(row => row.order_item_id === item.id && row.purchase_orders?.status !== "annullato");
  if (new Set(rows.map(row => row.id)).size !== rows.length) return { ...result, reasons: ["duplicate_purchase_row"] };
  if (!unit(item.unita_misura) || rows.some(row => !unit(row.unit_of_measure))) return { ...result, reasons: ["unknown_unit"] };
  if (rows.some(row => unit(row.unit_of_measure) !== unit(item.unita_misura))) return { ...result, reasons: ["unit_mismatch"] };
  if (rows.some(row => !row.purchase_orders || !(ODA_STATUSES as readonly string[]).includes(row.purchase_orders.status) || !validQuantity(row.quantity) || !validQuantity(row.quantity_received) || row.quantity_received > row.quantity)
    || (item.warehouse_supply_quantity != null && !validQuantity(item.warehouse_supply_quantity))
    || (item.warehouse_reserved_quantity != null && !validQuantity(item.warehouse_reserved_quantity))) return { ...result, reasons: ["invalid_quantity"] };
  const plan = planMaterial(item, [...rows]);
  const supplierReceived = round(plan.received + plan.senzaOrdine);
  if (![plan.daScorta, plan.remaining, plan.drafted, plan.issued, supplierReceived].every(validQuantity) || plan.daScorta > item.quantity) return { ...result, reasons: ["invalid_quantity"] };
  if (plan.review) return { ...result, reasons: ["native_review"] };
  // Native reservations are effective only while fulfillment_status='received'.
  // warehouse_supply_quantity includes reserved OR already issued stock. A reduced
  // reservation may be an issue/return: only native movements can explain the difference.
  const expiry = options.reservationExpiresAt == null ? null : Date.parse(options.reservationExpiresAt);
  const evaluated = Date.parse(options.evaluatedAt ?? "");
  if (expiry !== null && !Number.isFinite(evaluated)) return { ...result, reasons: ["reservation_time_unknown"] };
  const expired = expiry !== null && (!Number.isFinite(expiry) || !Number.isFinite(evaluated) || expiry <= evaluated);
  const reserved = !expired && item.fulfillment_status === "received" && item.stock_item_id
    ? Math.min(plan.daScorta, item.warehouse_reserved_quantity ?? 0) : 0;
  const stockOutsideReservation = round(Math.max(0, plan.daScorta - reserved));
  if (!validQuantity(stockOutsideReservation)) return { ...result, reasons: ["invalid_quantity"] };
  const reasons: MaterialCoverageReason[] = [];
  if (expired) reasons.push("reservation_expired");
  if (stockOutsideReservation > 0) reasons.push("stock_allocation_to_verify");
  if (plan.remaining > 0) reasons.push("purchase_missing");
  if (plan.drafted > 0) reasons.push("draft_not_issued");
  for (const row of rows) {
    if (!(ODA_STATI_EMESSI as readonly string[]).includes(row.purchase_orders.status) || row.quantity_received >= row.quantity) continue;
    const expected = day(row.purchase_orders.expected_delivery_date);
    if (!expected) { if (!reasons.includes("delivery_date_unknown")) reasons.push("delivery_date_unknown"); }
    else if (expected < options.today || (result.dueDay && expected > result.dueDay)) {
      if (!reasons.includes("delivery_late")) reasons.push("delivery_late");
    }
  }
  if (supplierReceived > 0) reasons.push("supplier_receipt_not_site_delivery");
  return { ...result, state: "verified", reasons, quantities: {
    required: item.quantity, plannedFromStock: plan.daScorta, reserved, stockOutsideReservation,
    purchaseDrafted: plan.drafted, purchaseIssued: plan.issued, supplierReceived,
    procurementRemaining: plan.remaining,
  } };
}

export interface NativeStockPool { id: string; unit: string | null; quantityAvailable: number }
/** One shared pool per stock ID, never repeated as available on every demand.
 * quantity_available is already net of reservations in the native database. */
export function materialStockPools(source: MaterialSource<readonly NativeStockPool[]>): MaterialSource<readonly NativeStockPool[]> {
  if (source.state !== "ready") return { state: source.state };
  const unique = new Map<string, NativeStockPool>();
  for (const row of source.data) {
    if (!row.id || !unit(row.unit) || !validQuantity(row.quantityAvailable)) return { state: "unknown" };
    const previous = unique.get(row.id);
    if (previous && (previous.quantityAvailable !== row.quantityAvailable || unit(previous.unit) !== unit(row.unit))) return { state: "unknown" };
    unique.set(row.id, { id: row.id, unit: unit(row.unit), quantityAvailable: row.quantityAvailable });
  }
  return { state: "ready", data: [...unique.values()] };
}
