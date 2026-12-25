import { errorePrecisioneOda } from "./preparazioneForniture";
import { ODA_STATI_EMESSI } from "@/lib/odaStatus";
import { valoreAsse } from "@/lib/surveys/misureRilievo";
import { normalizzaUnitaConfronto } from "@/lib/ddt/unitaConfronto";
import { copertoSenzaOrdine } from "./copertoSenzaOrdine";

// La selezione dal fabbisogno e la verifica prima del salvataggio devono usare gli stessi dati.
export const CAMPI_MATERIALE_ODA = "id, name, quantity, quantity_received, purchase_price, prezzo_da_definire, prezzo_fonte, vat_rate, supplier_id, stock_item_id, warehouse_supply_quantity, status, posizioni, unita_misura, origini, product_code, riferimento, specifiche, measure_status, misure_preventivo, misure_da_ordinare, axis_selections, orders!inner(company_id)";

export const STATI_DDT: Record<string, string> = {
  atteso: "Attesa", attesa: "Attesa", parziale: "Arrivata in parte", ricevuto: "Arrivata, da controllare",
  verificato: "Controllata", non_conforme: "Non conforme",
  da_verificare: "Da verificare in ufficio", registrato: "Registrata", rifiutato: "Rifiutata",
  bozza: "Bozza", emesso: "Emesso", emessa: "Emesso", inviato: "Inviato",
};

/** Quantities, never inferred from the article name. A purchased service can
 * legitimately be on an OdA; labour classification needs explicit user intent. */
export interface ProcurementItem {
  id?: string;
  name: string;
  quantity: number;
  purchase_price?: number | null;
  prezzo_da_definire?: boolean;
  prezzo_fonte?: string | null;
  supplier_id?: string | null;
  vat_rate?: number | null;
  stock_item_id?: string | null;
  warehouse_supply_quantity?: number | null;
  /** Arrivato, scritto sulla riga: con o senza un ordine. */
  quantity_received?: number | null;
  product_code?: string | null;
  riferimento?: string | null;
  specifiche?: string | null;
  measure_status?: string | null;
  misure_preventivo?: Record<string, number> | null;
  misure_da_ordinare?: Record<string, number> | null;
  axis_selections?: Record<string, unknown> | null;
  status?: string | null;
  /** Unità di misura del materiale (vuota = pezzi). */
  unita_misura?: string | null;
  posizioni?: Array<{ descrizione: string; misure?: string | null; quantita: number }> | null;
}

export const daListinoFornitoreSuMisura = (item: Pick<ProcurementItem, "axis_selections">) =>
  item.axis_selections?._fornitura_su_misura === "listino_fornitore";

export function chiaveMisureAcquisto(misure: ProcurementItem["misure_da_ordinare"]): string | null {
  const l = valoreAsse(misure, "larghezza_mm");
  const h = valoreAsse(misure, "altezza_mm");
  return l != null && h != null && positive(l) && positive(h) ? `${l}×${h}` : null;
}

export function fornituraDaVerificare(item: Pick<ProcurementItem, "axis_selections" | "measure_status" | "misure_da_ordinare" | "misure_preventivo">): boolean {
  if (!daListinoFornitoreSuMisura(item) || item.measure_status !== "confermato") return false;
  const chiave = chiaveMisureAcquisto(item.misure_da_ordinare);
  const verificata = item.axis_selections?._misure_listino_verificate ?? chiaveMisureAcquisto(item.misure_preventivo);
  return chiave != null && chiave !== verificata;
}

export function dettaglioFornituraPerOda(item: ProcurementItem): string | null {
  if (!daListinoFornitoreSuMisura(item)) return null;
  const l = valoreAsse(item.misure_da_ordinare, "larghezza_mm");
  const h = valoreAsse(item.misure_da_ordinare, "altezza_mm");
  return [item.riferimento, item.product_code,
    l && h ? `${l} × ${h} mm` : null,
    item.specifiche].filter(Boolean).join(" · ");
}

export function ivaAcquistoMateriale(item: ProcurementItem): number {
  const listino = item.axis_selections?._iva_acquisto_listino;
  return Number(daListinoFornitoreSuMisura(item) && listino != null ? listino : item.vat_rate ?? 22);
}

export interface ProcurementCoverage {
  id: string;
  order_item_id: string | null;
  /** L'articolo di magazzino in cui è entrata la merce di questa riga. */
  stock_item_id?: string | null;
  quantity: number;
  quantity_received: number;
  unit_of_measure?: string | null;
  purchase_orders: { id: string; oda_number: string; status: string; supplier_id?: string | null; issue_date?: string | null; expected_delivery_date?: string | null; actual_delivery_date?: string | null };
}

/** Unità del materiale: quella scritta sulla riga, altrimenti pezzi come prima. */
export function unitaMateriale(item: { unita_misura?: string | null }): string {
  return (item.unita_misura ?? "").trim().toLowerCase() || "pz";
}

const roundQty = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
const positive = (value: unknown) => Number.isFinite(Number(value)) && Number(value) > 0;

/** A draft or cancelled purchase is not a supplier commitment. Shared with
 * the phase board, so its badge follows the same rules as procurement. */
export function issuedPurchaseOrderNumber(order: { oda_number: string; status: string } | null | undefined): string | null {
  return order && (ODA_STATI_EMESSI as string[]).includes(order.status) ? order.oda_number : null;
}

function distintaIncoerente(item: ProcurementItem) {
  return item.posizioni?.length && (item.posizioni.some(p => !positive(p.quantita)) || Math.abs(item.posizioni.reduce((n, p) => n + Number(p.quantita), 0) - Number(item.quantity)) > 0.000001);
}

/**
 * Chi fornisce la riga, da mostrare. Finché resta da ordinare vale il fornitore scelto sulla riga, perché è a
 * lui che va il prossimo ordine; a riga tutta ordinata vale quello dell'ordine, che può essere un altro (la
 * richiesta d'offerta l'ha vinta qualcun altro). Con ordini a più fornitori resta quello della riga.
 */
export function fornitoreDellaRiga(supplierId: string | null | undefined, rows: ProcurementCoverage[], residua: number): string | null {
  const scelto = supplierId ?? null;
  if (residua > 0) return scelto;
  const ordini = new Set(rows.flatMap(r => r.purchase_orders.status !== "annullato" && r.purchase_orders.supplier_id ? [r.purchase_orders.supplier_id] : []));
  return ordini.size === 1 ? [...ordini][0] : scelto;
}

export function planMaterial(item: ProcurementItem, rows: ProcurementCoverage[]) {
  const active = rows.filter(r => r.order_item_id === item.id && r.purchase_orders.status !== "annullato");
  const drafted = roundQty(active.filter(r => r.purchase_orders.status === "bozza").reduce((n, r) => n + Number(r.quantity), 0));
  const issued = roundQty(active.filter(r => (ODA_STATI_EMESSI as string[]).includes(r.purchase_orders.status)).reduce((n, r) => n + Number(r.quantity), 0));
  const received = roundQty(active.filter(r => (ODA_STATI_EMESSI as string[]).includes(r.purchase_orders.status)).reduce((n, r) => n + Number(r.quantity_received), 0));
  const covered = roundQty(active.reduce((n, r) => n + Number(r.quantity), 0));
  const required = Number(item.quantity);
  const unitaScritta = (item.unita_misura ?? "").trim().toLowerCase();
  const unitaOrdine = active.map(r => (r.unit_of_measure ?? "").trim().toLowerCase()).find(u => u && u !== unitaMateriale(item));
  const { arrivato: senzaOrdine, daScorta } = copertoSenzaOrdine(item, received, !!unitaOrdine);
  const remaining = positive(required) ? roundQty(Math.max(0, required - covered - daScorta - senzaOrdine)) : 0;
  const arrivata = roundQty(received + senzaOrdine + daScorta);
  const ordini = [...new Map(active.map(r => [r.purchase_orders.id, { id: r.purchase_orders.id, oda_number: r.purchase_orders.oda_number }])).values()];
  let review: string | null = null;
  if (!positive(required)) review = "Quantità prevista non valida";
  else if (daListinoFornitoreSuMisura(item) && (item.measure_status !== "confermato"
    || !chiaveMisureAcquisto(item.misure_da_ordinare))) {
    review = "Conferma le misure del serramento prima di ordinare";
  } else if (fornituraDaVerificare(item)) {
    review = "Misure cambiate: verifica il prezzo e il codice con il fornitore";
  }
  else if (unitaOrdine && (unitaScritta || remaining > 0)) {
    // Never compare boxes/kg/m² with a quantity in another unit, or generate
    // a residual by guessing a ratio. Un articolo senza unità già tutto coperto non ha residuo
    // da calcolare: «1 a corpo» su «1» non è una differenza, è un'unità mai scritta.
    review = `Unità di misura diversa: ordine in «${unitaOrdine}», articolo in «${unitaScritta || "pz"}»`;
  }
  else if (distintaIncoerente(item)) {
    review = "La distinta non coincide con la quantità prevista";
  } else if (item.posizioni?.length && (covered > 0 || daScorta > 0 || senzaOrdine > 0) && remaining > 0) {
    // No position ID in purchase_order_items: never guess which openings remain.
    review = "Distinta parzialmente coperta: verifica le posizioni nell’OdA";
  } else if ((!item.stock_item_id || daScorta > 0) && remaining > 0 && item.status && item.status !== "da_ordinare" && covered === 0) {
    review = "Stato avanzato senza OdA collegato: verifica prima di riordinare";
  }
  return { item, drafted, issued, received, covered, daScorta, remaining, review, ordini,
    /** Arrivato senza un ordine, e in tutto quanto ce n'è (ordini, bolle senza ordine, scorta). */
    senzaOrdine, arrivata,
    ricevuto: positive(required) && arrivata >= required,
    overOrdered: positive(required) && roundQty(covered + daScorta) > roundQty(required),
    canOrder: !!item.id && (!item.stock_item_id || daScorta > 0) && remaining > 0 && !review,
  };
}

/** La riga di un ordine nella commessa: quante righe sono arrivate e se la consegna è in ritardo. */
export function avanzamentoOrdine(
  ordine: { status: string; expected_delivery_date?: string | null; righe?: Array<{ quantity: number; quantity_received: number }> | null },
  oggi: string,
) {
  const righe = ordine.righe ?? [];
  const aperto = ["inviato", "confermato", "parziale"].includes(ordine.status);
  return {
    righeTotali: righe.length,
    righeArrivate: righe.filter(r => positive(r.quantity) && Number(r.quantity_received) >= Number(r.quantity)).length,
    aperto,
    inRitardo: aperto && !!ordine.expected_delivery_date && ordine.expected_delivery_date.slice(0, 10) < oggi,
  };
}

/**
 * Quanto è arrivato di un ordine, in una frase sola. Con la stessa unità su tutte le righe si dice la merce
 * («40 di 62,5 mq»); con unità diverse una somma non vorrebbe dire niente e si contano le righe complete.
 * Di ogni riga conta al massimo l'ordinato: i pezzi in più di un articolo non coprono quello che manca.
 */
export function arrivatoOrdine(righe: Array<{ quantity: number; quantity_received: number | null; unit_of_measure?: string | null }> | null | undefined) {
  const valide = (righe ?? []).filter(r => positive(r.quantity));
  if (!valide.length) return null;
  const unita = new Set(valide.map(r => normalizzaUnitaConfronto(r.unit_of_measure)));
  const somma = (di: (r: (typeof valide)[number]) => number) => Math.round(valide.reduce((s, r) => s + di(r), 0) * 1e6) / 1e6;
  if (unita.size === 1 && [...unita][0]) {
    return { modo: "quantita" as const, arrivato: somma(r => Math.min(Number(r.quantity_received ?? 0), Number(r.quantity))), ordinato: somma(r => Number(r.quantity)), unita: valide[0].unit_of_measure ?? "" };
  }
  return { modo: "righe" as const, arrivato: valide.filter(r => Number(r.quantity_received ?? 0) >= Number(r.quantity)).length, ordinato: valide.length, unita: "" };
}

export function coperturaPerArticolo(rows: ProcurementCoverage[]) {
  const perArticolo = new Map<string, ProcurementCoverage[]>();
  for (const row of rows) {
    if (!row.order_item_id) continue;
    const gruppo = perArticolo.get(row.order_item_id);
    if (gruppo) gruppo.push(row);
    else perArticolo.set(row.order_item_id, [row]);
  }
  return perArticolo;
}

export function pendingMaterials<T extends ProcurementItem>(items: T[], rows: ProcurementCoverage[]): T[] {
  const perArticolo = coperturaPerArticolo(rows);
  return items.flatMap(item => {
    const plan = planMaterial(item, perArticolo.get(item.id ?? "") ?? []);
    return plan.canOrder ? [{ ...item, quantity: plan.remaining }] : [];
  });
}

export function prezzoAcquistoDaDefinire(item: Pick<ProcurementItem,"purchase_price"|"prezzo_da_definire"|"prezzo_fonte">): boolean {
  return item.prezzo_da_definire === true || (!(Number(item.purchase_price) > 0) && !item.prezzo_fonte);
}

export function procurementLines(items: ProcurementItem[]) {
  return items.flatMap(item => {
    if (!item.id || !positive(item.quantity)) throw new Error("Articolo non salvato o quantità non valida");
    if (distintaIncoerente(item)) throw new Error("La distinta non coincide con la quantità da ordinare");
    const price = Number(item.purchase_price ?? 0);
    // La RPC esistente confronta l'IVA della riga di commessa. Il trigger
    // dell'OdA applica l'aliquota d'acquisto al salvataggio dei serramenti.
    const vat = Number(item.vat_rate ?? 22);
    const vatAcquisto = ivaAcquistoMateriale(item);
    const precisione = errorePrecisioneOda(price, item.quantity, vat);
    if (precisione) throw new Error(`${item.name}: ${precisione}`);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(vat) || vat < 0 || vat > 100) throw new Error("Costo o IVA non validi");
    return (item.posizioni?.length ? item.posizioni.map(p => ({
      description: `${item.name} — ${p.descrizione}${p.misure ? ` ${p.misure}` : ""}`, quantity: p.quantita,
    })) : [{ description: item.name, quantity: item.quantity }]).map(row => {
      const errore = errorePrecisioneOda(price,row.quantity,vatAcquisto);
      if (errore) throw new Error(`${row.description}: ${errore}`);
      return { ...row, order_item_id: item.id!, unit_price: price, vat_rate: vat,
        price_pending: prezzoAcquistoDaDefinire(item), discount_percent: 0, unit_of_measure: unitaMateriale(item) };
    });
  });
}
