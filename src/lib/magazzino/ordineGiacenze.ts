import type { StockItem } from "@/types/warehouse";
import { valoreGiacenza } from "@/lib/magazzino/valoreGiacenza";

/** Le colonne delle giacenze che si possono ordinare. */
export type ColonnaOrdinabile = "name" | "code" | "unit" | "warehouse" | "zone" | "quantity" | "reserved" | "available" | "incoming" | "threshold" | "unit_cost" | "total_value" | "supplier";
export interface OrdineGiacenze { colonna: ColonnaOrdinabile; verso: "asc" | "desc" }

const NUMERICHE: ReadonlySet<ColonnaOrdinabile> = new Set(["quantity", "reserved", "available", "incoming", "threshold", "unit_cost", "total_value"]);

/** Primo clic: i testi dalla A, i numeri dal più grande. Secondo: al contrario. Terzo: com'era. */
export function prossimoOrdine(attuale: OrdineGiacenze | null, colonna: ColonnaOrdinabile): OrdineGiacenze | null {
  const primo = NUMERICHE.has(colonna) ? "desc" : "asc";
  if (attuale?.colonna !== colonna) return { colonna, verso: primo };
  return attuale.verso === primo ? { colonna, verso: primo === "asc" ? "desc" : "asc" } : null;
}

/** I nomi e i numeri che non stanno sull'articolo li dà chi chiama. Ciò che manca va sempre in fondo. */
export function ordinaGiacenze(articoli: StockItem[], ordine: OrdineGiacenze | null, altri: {
  magazzino: (a: StockItem) => string | undefined; zona: (a: StockItem) => string | undefined;
  fornitore: (a: StockItem) => string | undefined; inArrivo: (a: StockItem) => number;
}): StockItem[] {
  if (!ordine) return articoli;
  const valore = (a: StockItem): string | number | null | undefined => {
    switch (ordine.colonna) {
      case "name": return a.name;
      case "code": return a.internal_code || a.barcode;
      case "unit": return a.unita_misura;
      case "warehouse": return altri.magazzino(a);
      case "zone": return altri.zona(a);
      case "supplier": return altri.fornitore(a);
      case "quantity": return Number(a.quantity);
      case "reserved": return Number(a.quantity_reserved ?? 0);
      case "available": return Number(a.quantity_available ?? a.quantity);
      case "incoming": return altri.inArrivo(a);
      case "threshold": return Number(a.min_stock_level ?? 0);
      case "unit_cost": return valoreGiacenza(a).costo;
      case "total_value": return valoreGiacenza(a).valore;
    }
  };
  const segno = ordine.verso === "asc" ? 1 : -1;
  return articoli.map((a) => ({ a, v: valore(a) })).sort((x, y) => {
    const xManca = x.v == null || x.v === "", yManca = y.v == null || y.v === "";
    if (xManca || yManca) return Number(xManca) - Number(yManca);
    if (typeof x.v === "number" && typeof y.v === "number") return (x.v - y.v) * segno;
    return String(x.v).localeCompare(String(y.v), "it", { numeric: true, sensitivity: "base" }) * segno;
  }).map(({ a }) => a);
}
