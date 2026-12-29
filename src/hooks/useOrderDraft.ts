import { useState, useCallback } from "react";
import { usePostoBozza } from "@/lib/bozze/postoBozza";
import type { OrderItem } from "@/components/orders/OrderItemsList";
import type { PaymentType } from "@/components/orders/FinancialSummary";
import type { Installment } from "@/lib/orderUtils";
import type { BonusLine } from "@/lib/orders/bonusFiscali";
import type { FaseModello } from "@/lib/orders/modelliFasi";

export interface OrderDraftData {
  /** Il preventivo da cui nasce la commessa: la sua bozza non si riprende aprendone un altro. */
  quoteId?: string | null;
  /** L'impronta del preventivo già riportato qui (`improntaPreventivo`): se è la stessa, valgono le modifiche a mano. */
  preventivoApplicato?: string | null;
  /** Tolti a mano i materiali da ordinare dal computo del preventivo. */
  materialiDalComputoTolti?: boolean;
  officeAssignments?: Record<string,string>;
  contractSource?: import("@/lib/orders/contractPreparation").StoredContractFile | null;
  contractExtract?: import("@/lib/orders/contractExtract").ContractExtract | null;
  customerId: string;
  /** Cliente proposto dal percorso, non una modifica dell’utente. */
  prefilledCustomerId?: string | null;
  orderCode: string;
  description: string;
  internalNotes: string;
  statusId: string;
  pipelineId?:string;
  pipelineStageId?:string;
  pipelineDaCompletare?:boolean;
  salespersonId: string;
  salespersonData: { commission_type: string; commission_value: number; compensation_mode?: string | null } | null;
  assignedTo: string;
  destinationWarehouseId: string | null;
  // v8.6.42 — sede operativa per analytics disaggregati
  sedeId?: string | null;
  // Dates as ISO strings
  expectedDate: string | null;
  warehouseArrivalDate: string | null;
  workStartDate: string | null;
  workEndDate: string | null;
  // Pianificazione della nuova commessa; facoltativa per compatibilità con le bozze v2.
  cantiereAddress?: string;
  cantiereAddressData?: import("@/components/shared/AddressAutocomplete").AddressData | null;
  cantiereAddressManuale?: boolean;
  modelloFasiId?: string | null;
  fasiLavoro?: FaseModello[] | null;
  /** Le fasi in bozza vengono dal contratto letto (15/11/2026): ripresa la bozza, la tendina lo dice ancora. */
  fasiDalContratto?: boolean;
  durataLavori?: string;
  settimanaLavorativa?: 5 | 6;
  /** Recupero dopo una creazione riuscita ma un completamento interrotto: non creare un duplicato. */
  commessaCreataId?: string;
  // Financial
  paymentType: PaymentType;
  totalAmount: string;
  vatRate: string;
  salPayment?: import("@/lib/orders/pianoSalAperto").PianoSalAperto;
  vatSplit?: import("@/lib/orders/ivaMista").QuoteIvaMista;
  financingCost: string;
  financingCostMode?: "trattenuto" | "separato" | null;
  // Installments (new dynamic system)
  installments: Installment[];
  // Items
  orderItems: OrderItem[];
  // Building bonus
  hasBuildingBonus: boolean;
  // Ripartizione su più agevolazioni (opt-in azienda)
  bonusLines?: BonusLine[];
  // Meta
  savedAt: string;
  /**
   * Formato della bozza. Le bozze senza versione sono quelle create dal
   * difetto corretto il 2026-09-03 (bastava APRIRE la pagina di modifica per
   * generarne una, che poi copriva il database per sempre): vanno buttate,
   * non recuperate, perché non contengono lavoro dell'utente.
   */
  version?: number;
}

export const DRAFT_VERSION = 2;

/**
 * La bozza si salva da sola appena si apre il modulo, col codice proposto e lo
 * stato iniziale: senza niente scritto dall'utente non c'è niente da recuperare.
 */
export function bozzaHaContenuto(d: Partial<OrderDraftData>): boolean {
  return !!(
    (d.pipelineId && d.pipelineId!=="principale") || d.commessaCreataId || d.contractExtract || d.contractSource ||
    (d.customerId && d.customerId !== d.prefilledCustomerId) || d.description?.trim() || d.internalNotes?.trim() ||
    (d.cantiereAddress?.trim() && d.cantiereAddressManuale !== false) ||
    (d.totalAmount?.trim() && parseFloat(d.totalAmount.replace(",", ".")) !== 0) ||
    d.orderItems?.length || d.expectedDate || d.workStartDate || d.workEndDate || d.warehouseArrivalDate
  );
}

const bozzaScrittaConContenuto = (testo: string) => {
  const d = JSON.parse(testo) as Partial<OrderDraftData>;
  return (d.version ?? 1) >= DRAFT_VERSION && bozzaHaContenuto(d);
};

const DRAFT_KEY_PREFIX = "order-draft-";

function getDraftKey(companyId: string, orderId?: string) {
  return orderId
    ? `${DRAFT_KEY_PREFIX}${companyId}-${orderId}`
    : `${DRAFT_KEY_PREFIX}${companyId}`;
}

const BOZZE_TENUTE = 30;

/** Le bozze per origine non si accumulano: restano le ultime trenta (si salvano anche quelle solo guardate). Mai toccate quelle con la commessa già creata a metà. */
function togliBozzeVecchie(companyId: string, corrente: string) {
  const prefissi = ["preventivo-", "generale-", "gara-", "scheda-"].map((p) => `${DRAFT_KEY_PREFIX}${companyId}-${p}`);
  const altre = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "")
    .filter((k) => k !== corrente && prefissi.some((p) => k.startsWith(p)));
  if (altre.length < BOZZE_TENUTE) return;
  altre.map((k) => {
    let d: Partial<OrderDraftData> = {};
    try { d = JSON.parse(localStorage.getItem(k) ?? "{}"); } catch { /* illeggibile: la prima a uscire */ }
    return { k, quando: d.savedAt ?? "", creata: !!d.commessaCreataId };
  }).filter((b) => !b.creata).sort((a, b) => b.quando.localeCompare(a.quando)).slice(BOZZE_TENUTE - 1)
    .forEach((b) => localStorage.removeItem(b.k));
}

function dateToIso(d: Date | undefined): string | null {
  return d ? d.toISOString() : null;
}

function isoToDate(s: string | null | undefined): Date | undefined {
  const data = s ? new Date(s) : undefined;
  return data && Number.isFinite(data.getTime()) ? data : undefined;
}

/**
 * `quoteId` = «Nuova commessa» aperta da un preventivo. Ha una bozza a parte, che vale solo per quel preventivo
 * (28/12/2026): prima riprendeva quella dell'ultima commessa lasciata a metà, e note, date, cantiere e fasi di un
 * altro lavoro finivano insieme alle righe del preventivo. Ogni preventivo ha la sua: con una sola per tutti, aprirne
 * un secondo cancellava il lavoro lasciato a metà sul primo.
 *
 * `origine` = aperta da una commessa generale o da una gara («generale-…», «gara-…»): si scrive a parte, per non
 * coprire la bozza di una commessa libera.
 */
export function useOrderDraft(companyId: string | undefined, orderRecordId?: string, quoteId?: string | null, origine?: string | null) {
  // Una commessa libera può essere aperta in più schede del browser: ognuna scrive la sua bozza.
  const base = companyId && !orderRecordId && !quoteId && !origine ? getDraftKey(companyId) : null;
  const posto = usePostoBozza(base, bozzaScrittaConContenuto);
  const orderId = orderRecordId ?? (quoteId ? `preventivo-${quoteId}` : origine ?? (base && posto !== base ? posto?.slice(base.length + 1) : undefined));
  const [draftRestored, setDraftRestored] = useState(false);

  /**
   * La bozza vale solo se contiene lavoro NON salvato: cioè se è più recente
   * dell'ultima modifica del record.
   *
   * Prima bastava aprire la pagina di modifica per creare una bozza (l'autosave
   * scattava sul primo render a dati caricati), e da lì in poi quella bozza
   * copriva il database per sempre: chi riapriva la commessa vedeva la
   * fotografia vecchia, e salvando ci riscriveva sopra dati già superati —
   * comprese le etichette delle rate, che tornavano generiche.
   *
   * `recordUpdatedAt` è l'`updated_at` del record: se il database è più nuovo
   * della bozza, la bozza è spazzatura e viene buttata.
   */
  const loadDraft = useCallback((recordUpdatedAt?: string | null): OrderDraftData | null => {
    if (!companyId) return null;
    try {
      const chiave = getDraftKey(companyId, orderId);
      // Fino al 28/12/2026 la bozza da preventivo era una sola: chi ne ha lasciata una la ritrova.
      const vecchia = !orderRecordId && quoteId ? getDraftKey(companyId, "preventivo") : null;
      let raw = localStorage.getItem(chiave);
      if (!raw && vecchia) {
        const prima = localStorage.getItem(vecchia);
        if (prima && (JSON.parse(prima) as OrderDraftData).quoteId === quoteId) {
          raw = prima;
          localStorage.setItem(chiave, prima);
          localStorage.removeItem(vecchia);
        }
      }
      if (!raw) return null;
      const draft = JSON.parse(raw) as OrderDraftData;

      if ((draft.version ?? 1) < DRAFT_VERSION) {
        localStorage.removeItem(chiave);
        return null;
      }

      if (quoteId && draft.quoteId !== quoteId) return null;

      if (recordUpdatedAt && draft.savedAt) {
        const salvataBozza = new Date(draft.savedAt).getTime();
        const salvatoRecord = new Date(recordUpdatedAt).getTime();
        // Un secondo di tolleranza: subito dopo un salvataggio le due date
        // coincidono a meno di millisecondi, e non è una bozza da recuperare.
        if (Number.isFinite(salvataBozza) && Number.isFinite(salvatoRecord) && salvataBozza <= salvatoRecord + 1000) {
          localStorage.removeItem(chiave);
          return null;
        }
      }
      return draft;
    } catch {
      return null;
    }
  }, [companyId, orderId, orderRecordId, quoteId]);

  const saveDraft = useCallback((data: Omit<OrderDraftData, "savedAt">) => {
    if (!companyId) return;
    try {
      const toSave: OrderDraftData = { ...data, savedAt: new Date().toISOString(), version: DRAFT_VERSION };
      localStorage.setItem(getDraftKey(companyId, orderId), JSON.stringify(toSave));
      if (!orderRecordId && orderId) togliBozzeVecchie(companyId, getDraftKey(companyId, orderId));
    } catch {
      // localStorage full or unavailable
    }
  }, [companyId, orderId, orderRecordId]);

  const clearDraft = useCallback(() => {
    if (!companyId) return;
    try { localStorage.removeItem(getDraftKey(companyId, orderId)); } catch { /* Safari Private Browsing */ }
    setDraftRestored(false);
  }, [companyId, orderId]);

  return {
    loadDraft,
    saveDraft,
    clearDraft,
    draftRestored,
    setDraftRestored,
    dateToIso,
    isoToDate,
  };
}
