import { differenceInDays } from "date-fns";
import { Package, ShoppingCart, Truck, CheckCircle2 } from "lucide-react";

export type OrderItemStatus = "da_ordinare" | "ordinato" | "in_arrivo" | "in_magazzino" | "in_cantiere" | "prenotato" | "installato";

/** La merce c'è: in magazzino, già in cantiere, messa da parte per la commessa o posata. */
export const MERCE_PRONTA: readonly string[] = ["in_magazzino", "in_cantiere", "prenotato", "installato"] satisfies OrderItemStatus[];

export interface WarehouseItem {
  stock_item_id?: string | null;
  unita_misura?: string | null;
  warehouse_reserved_quantity?: number | null;
  /** Quanto ne manca da comprare, tolto quello già ordinato, arrivato o preso dalla scorta. */
  da_comprare?: number | null;
  id: string;
  name: string;
  description: string | null;
  quantity: number | null;
  status: OrderItemStatus;
  supplier_id: string | null;
  purchase_price: number | null;
  notes: string | null;
  updated_at?: string | null;
  section_id?: string | null;
  destination_warehouse_id?: string | null;
  fulfillment_status?: 'not_started' | 'received' | 'shipped' | 'delivered' | 'installed' | null;
  order: {
    id: string;
    order_code: string | null;
    expected_date: string | null;
    work_start_date: string | null;
    work_end_date?: string | null;
    warehouse_arrival_date?: string | null;
    company_id: string;
    current_status_id: string | null;
    customer: {
      first_name: string | null;
      last_name: string | null;
      business_name?: string | null;
    } | null;
    /** Il nome scritto sulla commessa, quando il cliente non ha una scheda collegata. */
    client_name?: string | null;
  };
}

/** Il cliente della commessa: la sua scheda o, se manca, il nome scritto sulla commessa. Vuoto se non c'è nessuno. */
export function clienteDellaMerce(ordine: Partial<Pick<WarehouseItem["order"], "customer" | "client_name">> | null | undefined): string {
  const c = ordine?.customer;
  return c?.business_name?.trim() || `${c?.first_name ?? ""} ${c?.last_name ?? ""}`.trim() || ordine?.client_name?.trim() || "";
}

export interface OrderWithItems {
  orderId: string;
  orderCode: string | null;
  customerName: string;
  expectedDate: string | null;
  items: WarehouseItem[];
}

/** Arancione da fare, blu in corso, verde merce che c'è, grigio finito. `accento` è la barretta in testa alla colonna della Pipeline. */
const DA_FARE = { color: "text-orange-700", bgColor: "bg-orange-50/50 dark:bg-orange-950/20", accento: "bg-orange-400" };
const IN_CORSO = { color: "text-blue-700", bgColor: "bg-blue-50/50 dark:bg-blue-950/20", accento: "bg-blue-400" };
const PRONTA = { color: "text-emerald-700", bgColor: "bg-emerald-50/50 dark:bg-emerald-950/20", accento: "bg-emerald-500" };
const FINITA = { color: "text-muted-foreground", bgColor: "bg-muted/30", accento: "bg-slate-300" };

export const STATUS_CONFIG: Record<OrderItemStatus, {
  label: string;
  color: string;
  bgColor: string;
  accento: string;
  icon: typeof Package;
}> = {
  da_ordinare: { label: "Da ordinare", ...DA_FARE, icon: ShoppingCart },
  ordinato: { label: "Ordinato", ...IN_CORSO, icon: Truck },
  in_arrivo: { label: "In arrivo", ...IN_CORSO, icon: Truck },
  in_magazzino: { label: "In magazzino", ...PRONTA, icon: Package },
  in_cantiere: { label: "In cantiere", ...PRONTA, icon: CheckCircle2 },
  prenotato: { label: "Prenotato", ...PRONTA, icon: Package },
  installato: { label: "Installato", ...FINITA, icon: CheckCircle2 },
};

export const COST_CATEGORIES = ["Materiali", "Magazzino", "Attrezzature", "Consumabili", "Altro"];

// --- Urgency utilities ---

/** Returns days until posa (expected_date or work_start_date), or null if no date */
export function getDaysUntilPosa(item: WarehouseItem): number | null {
  const expectedDate = item.order.expected_date || item.order.work_start_date;
  if (!expectedDate) return null;
  return differenceInDays(new Date(expectedDate), new Date());
}

/** True if item is urgent: posa <= 7 days away and status is not ready */
export function isItemUrgent(item: WarehouseItem): boolean {
  if (item.status === "in_magazzino" || item.status === "in_cantiere" || item.status === "installato") return false;
  const daysUntil = getDaysUntilPosa(item);
  if (daysUntil === null) return false;
  return daysUntil <= 7 && daysUntil >= 0;
}

/** True if item is critical: posa <= 3 days away and status is not ready */
export function isItemCritical(item: WarehouseItem): boolean {
  if (item.status === "in_magazzino" || item.status === "in_cantiere" || item.status === "installato") return false;
  const daysUntil = getDaysUntilPosa(item);
  if (daysUntil === null) return false;
  return daysUntil <= 3 && daysUntil >= 0;
}

/** Returns urgency label: "OGGI", "Domani", or "{n}g" */
export function getUrgencyLabel(daysUntil: number): string {
  if (daysUntil === 0) return "OGGI";
  if (daysUntil === 1) return "Domani";
  return `${daysUntil}g`;
}

/** True if item is overdue: posa date is in the past and status is not ready */
export function isItemOverdue(item: WarehouseItem): boolean {
  if (item.status === "in_magazzino" || item.status === "in_cantiere" || item.status === "installato") return false;
  const daysUntil = getDaysUntilPosa(item);
  if (daysUntil === null) return false;
  return daysUntil < 0;
}

/**
 * Sotto scorta: il disponibile (giacenza meno impegnato) sotto il minimo.
 * Una sola regola — la stessa del riordino e dei riquadri (magazzino_riepilogo,
 * get_low_stock_alerts). Prima ce n'erano tre: «<» in un punto, «<=» in un
 * altro, e la giacenza invece del disponibile in un terzo.
 */
export function isSottoScorta(item: { quantity: number; quantity_available?: number | null; min_stock_level: number | null }): boolean {
  const minimo = Number(item.min_stock_level ?? 0);
  if (minimo <= 0) return false;
  return Number(item.quantity_available ?? item.quantity ?? 0) < minimo;
}

// Stock types
export interface StockItem {
  id: string;
  company_id: string;
  warehouse_id?: string | null;
  name: string;
  description: string | null;
  quantity: number;
  unit_cost: number;
  prezzo_da_definire?: boolean;
  unita_misura?: string | null;
  vat_rate: number | null;
  supplier_id: string | null;
  section_id: string | null;
  min_stock_level: number;
  /** impegnato per le commesse */
  quantity_reserved?: number | null;
  /** giacenza meno impegnato (colonna calcolata dal database, mai negativa) */
  quantity_available?: number | null;
  // ── QR system (MP1 P0) ──────────────────────────────
  /** Codice barcode/QR del fornitore (EAN-13, GTIN, codice produttore). */
  barcode?: string | null;
  /** Codice interno auto-generato dal gestionale (EIC-…). */
  internal_code?: string | null;
  /** fungible = articolo identico, serialized = ogni pezzo ha seriale univoco. */
  tracking_mode?: "fungible" | "serialized";
  /** Articolo che ha garanzia obbligatoria (impone serializzazione). */
  requires_warranty?: boolean;
  /** Mesi garanzia di default da applicare alle stock_units di questo articolo. */
  default_warranty_months?: number | null;
  /** Timestamp ultima generazione QR/etichetta. */
  qr_generated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface StockMovement {
  id: string;
  stock_item_id: string;
  order_item_id: string | null;
  movement_type: "carico" | "scarico";
  quantity: number;
  notes: string | null;
  performed_by: string;
  created_at: string;
}
