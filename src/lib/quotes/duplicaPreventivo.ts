/** Copie e revisioni indipendenti. La transazione e la numerazione sono server-side;
 * il client conserva il nonce dell'intenzione quando una risposta è incerta.
 * I builder puri restano disponibili per importazioni locali e test dei payload. */
import { copiaPreventivoAtomica } from "./copiaPreventivoAtomica";
import type { Json, Tables } from "@/integrations/supabase/types";
import { type SchedaNonAllegata } from "@/lib/quotes/allegatiPreventivo";

/** Campi che una copia NON deve mai ereditare. */
const CAMPI_DA_AZZERARE = [
  "id",
  "created_at",
  "updated_at",
  "created_by",
  "quote_number",
  "sent_at",
  "viewed_at",
  "signed_at",
  "signed_by_ip",
  "signed_by_name",
  "signature_token",
  "refused_at",
  "refused_reason",
  // Il motivo del rifiuto e il lavoro extra nato dal preventivo restano all'originale (10/11/2026).
  // Il committente (customer_id) invece passa alla copia e alla revisione: è lo stesso cliente.
  "refused_motivo",
  "variante_id",
  "expires_at",
  "deleted_at",
  "deleted_by",
  "pdf_generated_at",
  "pdf_storage_path",
  "ai_pdf_run_id",
  "ai_cost_billed_eur",
  "ai_last_predicted_at",
  "ai_predicted_close_date",
  "ai_close_probability_pct",
  "ai_close_factors",
  "approval_status",
  // L'approvazione dello sconto non passa alla copia (approval_status riparte da zero):
  // lo sconto autorizzato e quello richiesto restavano scritti nella bozza nuova.
  "sconto_richiesto_pct",
  "sconto_autorizzato_pct",
  "parent_quote_id",
  "revision_number",
] as const;

export interface OpzioniCopia {
  /** true = Nuova revisione (legame col padre); false = copia libera. */
  comeRevisione: boolean;
  /** Numero revisione da assegnare (calcolato dal chiamante sui fratelli). */
  numeroRevisione?: number;
  conAnalisiCosti?: boolean;
  requestId?: string;
  mantieniCliente?: boolean;
  conAllegati?: boolean;
}

/**
 * Costruisce il payload del NUOVO quote a partire dalla riga originale.
 * Pura: nessun accesso a rete, testabile a tavolino.
 */
export function costruisciCopiaQuote(
  originale: Record<string, unknown>,
  opts: OpzioniCopia,
): Record<string, unknown> {
  const copia: Record<string, unknown> = structuredClone(originale);
  for (const campo of CAMPI_DA_AZZERARE) delete copia[campo];
  // La firma dal link legacy lascia la sua prova (nome, IP, impronta del documento,
  // consensi) in custom_field_values.prova_firma: una copia in bozza non è firmata.
  // Gli altri campi personalizzati restano; l'originale non si tocca.
  const campi = copia.custom_field_values;
  if (campi && typeof campi === "object" && !Array.isArray(campi) && "prova_firma" in campi) {
    const { prova_firma: _provaFirmaOriginale, ...restanti } = campi as Record<string, unknown>;
    copia.custom_field_values = restanti;
  }
  copia.status = "bozza";
  if (opts.comeRevisione) {
    copia.parent_quote_id = originale.id;
    copia.revision_number = opts.numeroRevisione ?? 1;
    // La revisione mantiene il titolo: e' la stessa offerta che cambia.
  } else {
    const titolo = String(originale.title ?? "").trim();
    copia.title = titolo ? `${titolo} (copia)` : "Preventivo (copia)";
  }
  return copia;
}

/**
 * Trasforma le righe DB del preventivo originale nel payload della RPC
 * save_quote_items_atomic, ricostruendo la gerarchia con i temp id.
 * Pura: testabile a tavolino.
 */
export function costruisciPayloadRighe(
  righe: Array<Pick<Tables<"quote_items">, "id" | "name" | "item_type"> & Partial<Tables<"quote_items">> & { analisi_riga_id?: string | null }>,
  conservaAnalisi = false,
) {
  return righe.map((r, idx) => ({
    sort_order: idx,
    client_temp_id: String(r.id),
    parent_temp_id: r.parent_item_id ? String(r.parent_item_id) : null,
    item_type: r.item_type,
    name: r.name,
    description: r.description ?? null,
    quantity: r.quantity,
    unit_price: r.unit_price,
    discount_percent: r.discount_percent ?? 0,
    vat_rate: r.vat_rate ?? 22,
    unit_of_measure: r.unit_of_measure,
    article_template_id: r.article_template_id ?? null,
    item_category: r.item_category ?? "prodotto",
    tariffa_id: r.tariffa_id ?? null,
    prezzo_acquisto: r.prezzo_acquisto ?? 0,
    ...(conservaAnalisi ? { analisi_riga_id: r.analisi_riga_id ?? r.id } : {}),
    mostra_nel_pdf: r.mostra_nel_pdf ?? true,
    is_optional: r.is_optional ?? false,
    misura_x: r.misura_x ?? null,
    misura_y: r.misura_y ?? null,
    family_id: r.family_id ?? null,
    axis_selections: r.axis_selections == null ? null : structuredClone(r.axis_selections),
    supplier_catalog_id: r.supplier_catalog_id ?? null,
    supplier_product_line_id: r.supplier_product_line_id ?? null,
    // la copia (e la revisione) restano legate alle stesse voci del computo
    computo_voce_id: r.computo_voce_id ?? null,
  })) satisfies Json[];
}

export interface EsitoCopia {
  /** Id del nuovo preventivo. */
  id: string;
  /** Le schede tecniche dell'originale che il database non ha lasciato allegare alla copia. */
  nonAllegate: SchedaNonAllegata[];
  analisiNonCopiata?: boolean;
}

/**
 * Esegue la duplicazione per davvero. Ritorna l'id del nuovo preventivo e le
 * schede tecniche rimaste fuori (avvisoSchedeNonAllegate le mette in parole).
 * Fallisce rumorosamente: chi chiama mostra il toast.
 */
/** No nonatomic fallback: the local schema migration must be installed on the selected backend. */
export async function duplicaPreventivo(quoteId:string,companyId:string,opts:OpzioniCopia):Promise<EsitoCopia>{
 return copiaPreventivoAtomica({companyId,tipo:'classico',sourceId:quoteId,requestId:opts.requestId,
  opzioni:{comeRevisione:opts.comeRevisione,conAnalisiCosti:opts.conAnalisiCosti,mantieniCliente:opts.mantieniCliente,conAllegati:opts.conAllegati}});
}
