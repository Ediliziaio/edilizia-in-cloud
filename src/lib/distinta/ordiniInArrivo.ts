/**
 * Cosa deve ancora arrivare in una commessa, letto dagli ordini d'acquisto: serve a segnare l'arrivo dalla
 * scheda dei materiali, senza andare a cercare l'ordine. Qui si legge soltanto: l'arrivo lo registra la finestra
 * dell'ordine (`OdaArrivoMerceSheet`), con le sue regole.
 */
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";
import type { InfoStatoMateriale } from "@/lib/distinta/statoMateriale";

/** Gli stati in cui un ordine può ricevere merce: gli stessi della pagina dell'ordine. */
const RICEVIBILI = ["inviato", "confermato", "parziale"];

export interface OrdineInArrivo {
  id: string;
  numero: string;
  fornitoreId: string | null;
  /** Consegna prevista. */
  arrivo: string | null;
  /** Le righe della commessa che aspettano ancora merce da quest'ordine. */
  articoli: string[];
}

export function ordiniInArrivo(copertura: readonly ProcurementCoverage[] | undefined): OrdineInArrivo[] {
  const ordini = new Map<string, OrdineInArrivo>();
  for (const riga of copertura ?? []) {
    const po = riga.purchase_orders;
    if (!po?.id || !riga.order_item_id || !RICEVIBILI.includes(po.status)) continue;
    if (Number(riga.quantity_received ?? 0) >= Number(riga.quantity)) continue;
    const ordine = ordini.get(po.id) ?? { id: po.id, numero: po.oda_number, fornitoreId: po.supplier_id ?? null, arrivo: po.expected_delivery_date ?? null, articoli: [] };
    if (!ordine.articoli.includes(riga.order_item_id)) ordine.articoli.push(riga.order_item_id);
    ordini.set(po.id, ordine);
  }
  // Prima chi doveva arrivare prima; senza data, in fondo.
  return [...ordini.values()].sort((a, b) => (a.arrivo ?? "9999").localeCompare(b.arrivo ?? "9999") || a.numero.localeCompare(b.numero));
}

/** Ordinato, non arrivato e la data prevista è già passata. `oggi` è «2026-12-25». */
export function arrivoInRitardo(info: Pick<InfoStatoMateriale, "stato" | "ordini">, consegnaRiga: string | null | undefined, oggi: string): boolean {
  if (info.stato !== "ordinato") return false;
  const attese = info.ordini.length ? info.ordini.filter((o) => !o.arrivato).map((o) => o.arrivo) : [consegnaRiga];
  return attese.some((d) => !!d && d.slice(0, 10) < oggi);
}
