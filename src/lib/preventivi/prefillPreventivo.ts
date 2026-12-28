import { separaVoci, contrattoPreventivo } from "../../../supabase/functions/_shared/destinazioneVocePreventivo";
import { normalizzaStatoPreventivo } from "../../../supabase/functions/_shared/statoPreventivo";
import { mapClassicoStato } from "@/lib/preventivi/statoUnificato";
import type { OrderItem } from "@/components/orders/OrderItemsList";
import type { Installment } from "@/lib/orderUtils";
import { parseQuotePaymentPhases } from "@/lib/preventivi/paymentTerms";
import { type BonusLine, parseBonusLines } from "@/lib/orders/bonusFiscali";
import { righeCommessaDaPreventivo } from "../../../supabase/functions/_shared/righeCommessaDaPreventivo";

/**
 * Dal preventivo ai dati della commessa nuova, senza database: lo usano la creazione
 * della commessa (`useQuotePrefill`, /azienda/ordini/nuovo) e il lettore del preventivo
 * di Silvio (src/lib/silvio-commessa/lettori). Spostato qui dall'hook il 31/10/2026.
 *
 * Porta con sé:
 *  - righe (articoli/prezzi/costi/IVA) + "spina misure" dei prodotti su misura;
 *  - FASI DI PAGAMENTO strutturate → rate della commessa (order_installments),
 *    stesso schema `type` (deposit/balance/financing);
 *  - MODALITÀ di pagamento;
 *  - dati CLIENTE del preventivo (per creare/collegare l'anagrafica in commessa).
 */

/**
 * Le righe del preventivo come righe di commessa: lo stesso conto della
 * conversione automatica (converti-preventivo-cantiere), che usa la stessa
 * funzione. Senza opzionali, con lo sconto di riga, e con le quantità vere e la
 * loro unità (85,5 m² resta 85,5 m²).
 */
export function righePreventivoPerCommessa(rows: Array<Record<string, unknown>>): OrderItem[] {
  return righeCommessaDaPreventivo(rows).map((r, idx): OrderItem => ({
    name: r.name,
    description: r.description ?? undefined,
    quantity: r.quantity,
    unita_misura: r.unita_misura,
    status: "da_ordinare",
    position: idx,
    unit_price: r.unit_price ?? undefined,
    purchase_price: r.purchase_price,
    ...(r.origine_preventivo_id ? { origine_preventivo_id: r.origine_preventivo_id } : {}),
    vat_rate: r.vat_rate ?? undefined,
    discount_percent: r.discount_percent ?? undefined,
    // ── spina misure (solo prodotti su misura) ──
    family_id: r.family_id,
    axis_selections: r.axis_selections,
    misure_preventivo: r.misure_preventivo,
    measure_status: r.measure_status,
  }));
}

/** Bozza, inviato o validità passata: «scaduto» non è un esito, il preventivo resta aperto. */
export function preventivoAperto(stato: string): boolean {
  return ["bozza", "in_corso"].includes(mapClassicoStato(stato)) || normalizzaStatoPreventivo(stato) === "scaduta";
}

/** La frase per chi prova da una bozza, da un inviato o da un perso: la stessa nel computo e in «Nuova commessa». */
export const SOLO_DA_UN_VINTO = "Segnalo prima come vinto, dallo stato o dall'elenco dei preventivi: la commessa nasce solo da un preventivo vinto.";

/** Bozza, inviato, scaduto, perso o annullato: da qui la commessa non nasce (28/12/2026). */
export function preventivoNonVinto(stato: unknown): boolean {
  return !["accettata", "convertita"].includes(normalizzaStatoPreventivo(String(stato ?? "bozza")));
}

/**
 * Vinto, ma scritto nella forma vecchia «accettato»: il database vuole «accettata», e riscriverlo lo sistema.
 * Gli altri preventivatori hanno la loro strada.
 */
export function diventaVintoConLaCommessa(stato: unknown, source: unknown): boolean {
  const origine = String(source ?? "");
  if (origine.startsWith("modulo:") && !origine.startsWith("modulo:computo:")) return false;
  const s = String(stato ?? "");
  return normalizzaStatoPreventivo(s) === "accettata" && s !== "accettata";
}

export interface QuotePrefillClient {
  name: string;
  email: string;
  phone: string;
  company: string;
  address: string;
  fiscalCode: string;
  vatNumber: string;
  contactId: string | null;
  /** Il cliente in anagrafica, quando il preventivo ce l'ha: va verificato fra i clienti dell'azienda. */
  customerId: string | null;
  /** «privato», «azienda» o «pa», come scelto nel preventivo (17/11/2026); vuoto se non detto. */
  tipo: "privato" | "azienda" | "pa" | null;
}

export interface QuotePrefill {
  description: string;
  totalAmount: number;
  vatRate: number;
  version: number;
  /** Vinto nella forma vecchia: salvando la commessa si riscrive «accettata» (`segnaVintoConLaCommessa`). */
  diventaVinto: boolean;
  /** Nel cestino: non può più diventare una commessa. */
  eliminato?: boolean;
  /** Lo stato letto: si rimette se la commessa non nasce. */
  stato: string;
  workLines: Array<{ name: string; quantity: number; unit_of_measure?: string | null }>;
  /**
   * Il server (crea_commessa_preventivo_atomic) crea le fasi da solo: dai capitoli di un
   * computo, o dalle voci di lavoro (posa, trasporto, ...). Se è false, un preventivo di
   * soli materiali, la commessa nascerebbe senza fasi: le mette il modello scelto (07/11/2026).
   */
  fasiDalServer: boolean;
  /** Preventivo con computo: la bozza da cui «Genera dal computo» prende le voci (17/11/2026). */
  computoDraftId: string | null;
  quoteNumber: string | null;
  orderItems: OrderItem[];
  paymentMethod: string | null;
  installments: Installment[];
  /** Il preventivo ha un finanziamento (financing_table_id o importo finanziato). */
  hasFinancing: boolean;
  /** Ripartizione tra bonus edilizi decisa in preventivo (vuota se non usata). */
  bonusLines: BonusLine[];
  client: QuotePrefillClient;
}

/** Il preventivo (riga di `quotes`) e le sue righe (`quote_items`, in ordine) come dati della commessa. */
export function prefillDaPreventivo(quote: Record<string, unknown>, rows: Array<Record<string, unknown>>): QuotePrefill {
  const orderItems: OrderItem[] = righePreventivoPerCommessa(rows);

  const q = quote;
  const contratto = contrattoPreventivo(q);

  // Il prezzo a corpo resta sul contratto: non genera un materiale fittizio.
  // ── Fasi di pagamento del preventivo → rate della commessa ──
  // Quello che il preventivo sa lo sa anche la commessa (04/11/2026): il momento
  // d'incasso, quale SAL, e la percentuale. Prima restavano indietro: le rate nascevano
  // a data fissa con scadenze inventate, e «al SAL 2» non era più riconoscibile, così la
  // card «SAL da emettere» della commessa restava vuota.
  const installments: Installment[] = parseQuotePaymentPhases(q.payment_phases).map((p, idx) => ({
    position: idx,
    label: p.label,
    type: p.type,
    amount: p.amount,
    is_paid: false,
    percent: p.percent || undefined,
    trigger_evento: p.evento ?? "data_fissa",
    trigger_numero: p.evento === "sal_numero" ? p.numero ?? null : null,
    // La condizione scritta nel contratto arriva intera (12/11/2026): la soglia di avanzamento,
    // il nome della fase, il termine di pagamento.
    trigger_soglia: p.evento === "sal_percentuale" ? p.soglia ?? null : null,
    trigger_fase: p.evento === "fase_completata" ? p.fase ?? null : null,
    termine_giorni: p.termineGiorni ?? 0,
    termine_fine_mese: p.termineFineMese === true,
    // Una rata a misura arriva in commessa con la stima, ma lo dice (11/11/2026).
    importo_da_misurare: p.aMisura === true,
  }));
  const paymentMethod = typeof q.payment_method === "string" ? q.payment_method : null;
  const hasFinancing = (Number(q.financing_amount) || 0) > 0 || q.financing_table_id != null;
  const bonusLines = parseBonusLines(q.bonus_lines);

  const quoteTyped = quote as {
    title?: string | null;
    description?: string | null;
    quote_number?: string | null;
    client_name?: string | null;
    client_email?: string | null;
    client_phone?: string | null;
    client_company?: string | null;
    client_address?: string | null;
    client_fiscal_code?: string | null;
    client_vat_number?: string | null;
    contact_id?: string | null;
    customer_id?: string | null;
  };

  return {
    description: quoteTyped.title || quoteTyped.description || quoteTyped.quote_number || "",
    eliminato: !!q.deleted_at,
    totalAmount: contratto.imponibile,
    vatRate: contratto.aliquotaMedia,
    version: Number(q.version ?? 1),
    diventaVinto: diventaVintoConLaCommessa(q.status, q.source),
    stato: String(q.status ?? "bozza"),
    // Le righe di quote_items hanno almeno nome e quantità: le stesse che leggeva l'hook.
    workLines: separaVoci(rows).lavorazioni as unknown as QuotePrefill["workLines"],
    fasiDalServer: String(q.source ?? "").startsWith("modulo:computo:") || separaVoci(rows).lavorazioni.length > 0,
    computoDraftId: /^modulo:computo:([0-9a-f-]{36})$/i.exec(String(q.source ?? ""))?.[1] ?? null,
    quoteNumber: quoteTyped.quote_number ?? null,
    orderItems,
    paymentMethod,
    installments,
    hasFinancing,
    bonusLines,
    client: {
      name: quoteTyped.client_name ?? "",
      email: quoteTyped.client_email ?? "",
      phone: quoteTyped.client_phone ?? "",
      company: quoteTyped.client_company ?? "",
      address: quoteTyped.client_address ?? "",
      fiscalCode: quoteTyped.client_fiscal_code ?? "",
      vatNumber: quoteTyped.client_vat_number ?? "",
      contactId: quoteTyped.contact_id ?? null,
      customerId: quoteTyped.customer_id ?? null,
      tipo: (["privato", "azienda", "pa"] as const).find((t) => t === (quoteTyped as { client_tipo?: string | null }).client_tipo) ?? null,
    },
  };
}

/**
 * L'impronta di quello che il preventivo porta nella commessa. Ripresa la bozza, se è la stessa di quando era stato
 * riportato le righe corrette a mano restano; se il preventivo nel frattempo è cambiato, si riporta di nuovo.
 */
export function improntaPreventivo(p: QuotePrefill): string {
  // Risalvare un preventivo identico ricrea le righe con id nuovi: non è un cambiamento.
  const righe = p.orderItems.map((r) => ({ ...r, origine_preventivo_id: undefined as undefined }));
  const testo = JSON.stringify([p.description, p.totalAmount, p.vatRate, righe, p.installments, p.hasFinancing, p.bonusLines]);
  let h = 5381;
  for (let i = 0; i < testo.length; i++) h = (Math.imul(h, 33) ^ testo.charCodeAt(i)) >>> 0;
  return `${testo.length}-${h.toString(36)}`;
}

/** Le righe della bozza puntano ancora alle righe del preventivo di prima del salvataggio: si riagganciano per nome,
 * quantità e prezzo. Se le righe possibili sono più d'una non si sceglie a caso: prenderebbe il costo di un'altra. */
export function riagganciaRighe(bozza: OrderItem[], preventivo: OrderItem[]): OrderItem[] {
  const validi = new Set(preventivo.map((r) => r.origine_preventivo_id).filter(Boolean));
  if (bozza.every((r) => !r.origine_preventivo_id || validi.has(r.origine_preventivo_id))) return bozza;
  const usati = new Set(bozza.map((r) => r.origine_preventivo_id).filter((id) => validi.has(id)));
  return bozza.map((r) => {
    if (!r.origine_preventivo_id || validi.has(r.origine_preventivo_id)) return r;
    const stessoNome = preventivo.filter((v) => v.origine_preventivo_id && v.name === r.name && !usati.has(v.origine_preventivo_id));
    const uguali = stessoNome.filter((v) => v.quantity === r.quantity && v.unit_price === r.unit_price);
    const possibili = uguali.length ? uguali : stessoNome;
    const nuovo = possibili.length === 1 ? possibili[0].origine_preventivo_id : undefined;
    if (nuovo) usati.add(nuovo);
    return { ...r, origine_preventivo_id: nuovo };
  });
}
