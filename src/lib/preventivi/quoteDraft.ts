import { progressioneVoceSchema } from "./progressioneVoce";
import { provenienzaPrezzoSchema } from "./provenienzaPrezzo";
import { z } from "zod";
import { misurePreventivoSchema } from "./misurePreventivo";
import type { QuoteItemPro } from "@/types/quoteItem";
import type { BonusLine } from "@/lib/orders/bonusFiscali";
import type { FinancingProposal } from "@/components/marketing/preventivi/QuoteFinancingPanel";

const text = z.string();
const number = z.number().finite();
const flag = z.boolean();
const nullableText = text.nullable();
// Le categorie che il database ammette per una riga (CHECK su quote_items.item_category):
// «pratica» e «tiro_piano» le sceglie «Voce dal listino tariffe». Se mancano dallo schema, la
// bozza che le contiene non si rilegge più. L'aliquota e l'unità di misura possono essere
// vuote (famiglie del listino: il database ha un default ma la colonna ammette null).
const item = z.object({
  progressione_dati:progressioneVoceSchema.nullable().optional(),
  provenienza_prezzo:provenienzaPrezzoSchema.nullable().optional(),
  item_type: z.enum(["product", "service"]),
  item_category: z.enum(["prodotto", "posa", "trasporto", "tiro_piano", "smaltimento", "nolo", "pratica", "nota", "subtotale", "sconto"]),
  name: text, description: text, quantity: number.nullable(), unit_price: number.nullable(),
  discount_percent: number, vat_rate: number.nullable(), unit_of_measure: nullableText,
  sort_order: number, prezzo_acquisto: number.nullable(), mostra_nel_pdf: flag, is_optional: flag,
  misureComputo: misurePreventivoSchema.optional(),
}).passthrough();

// Versione 2 mantiene anche i campi facoltativi del documento. Le vecchie
// bozze piatte sono leggibili; campi assenti NON resettano i default aziendali.
export const quoteDraftSchema = z.object({
  schemaVersion: z.literal(2).optional(),
  savedAt: text.optional(),
  step: number.int().min(0).max(2).optional(),
  partialQuoteId: nullableText,
  aiRichiestaId: z.string().uuid().optional(),
  contactId: nullableText, clientName: text, clientEmail: text, clientPhone: text,
  clientCompany: text, clientAddress: text, clientFiscalCode: text, clientVatNumber: text, clientCodiceUnivoco: text,
  tipoClienteScelto: z.enum(["privato", "azienda", "pa"]).nullable(),
  title: text, description: text, validityDays: number, notes: text, internalNotes: text,
  tipoLavoro: text, indirizzoLavori: text, pianoInstallazione: number, kmCantiere: number,
  salespersonId: nullableText, sedeId: nullableText,
  discountPercent: number, prezzoManuale: number.nullable(), prezzoManualeIvaPct: number.nullable(),
  // IVA mista a mano sul prezzo dell'offerta: le due quote 10%/22% (bozza del browser).
  prezzoManualeIvaMista: z.object({ mode: z.enum(["net", "gross"]), amount10: text, amount22: text }).nullable().optional(),
  provvigionePct: number, items: z.array(item),
  paymentMethod: text,
  cronoprogramma: z.array(z.object({ fase: text, durata: nullableText, descrizione: nullableText })).max(20).nullable().optional(),
  paymentPhases: z.array(z.object({
    label: text, type: z.enum(["deposit", "balance", "financing"]), percent: number, amount: number,
  })),
  bonusLines: z.array(z.object({
    id: text.optional(), position: number, presetId: nullableText, label: text,
    imponibile: number, aliquotaDetrazione: number.nullable(), causale: text, note: nullableText.optional(),
  })),
  selectedRenders: z.array(z.object({
    id: text, result_url: nullableText, render_type: text, session_table: text,
  })),
  selectedMaterials: z.array(text),
  renderUrl: nullableText, renderSessionId: nullableText, renderOriginalUrl: nullableText,
  selectedTemplateId: nullableText,
  templateValues: z.record(z.string(), z.string()).optional(),
  layoutOverride: z.enum(["classic", "modern", "minimal", "bold"]).nullable(),
  financingProposal: z.object({
    table_id: text, amount: number, num_installments: number,
    monthly_rate: number, total_due: number, calculation: z.object({
      importo_richiesto: number, numero_rate: number,
      modalita: z.enum(["esatto", "interpolato", "errore"]),
    }).passthrough(),
  }).nullable(),
  pdfPrezziRiga: flag, pdfSoloTotale: flag, pdfSconti: flag, pdfImmagini: flag,
  pdfSchedeTecniche: flag, pdfFirma: flag, pdfMisure: flag, pdfAttributi: flag,
  pdfNoteCliente: flag, pdfCondizioni: flag, pdfWatermarkText: text, pdfCopiaDestinatario: text,
  // Le condizioni contrattuali riscritte per questo preventivo (27/10/2026): la bozza del browser le riporta.
  condizioniTesto: nullableText,
  /** Il contratto scelto per questo preventivo: modello e versione (22/12/2026). */
  condizioniOrigine: z.record(z.string(), z.unknown()).nullable(),
}).partial();

export type QuoteDraft = Omit<z.infer<typeof quoteDraftSchema>,
  "items" | "bonusLines" | "selectedRenders" | "financingProposal"> & {
  items?: QuoteItemPro[];
  bonusLines?: BonusLine[];
  selectedRenders?: { id: string; result_url: string | null; render_type: string; session_table: string }[];
  financingProposal?: FinancingProposal | null;
};

export function readQuoteDraft(raw: string): QuoteDraft {
  const value = quoteDraftSchema.parse(JSON.parse(raw));
  if (!Object.keys(value).some((key) => !["schemaVersion", "savedAt"].includes(key)))
    throw new Error("La bozza non contiene dati riconoscibili.");
  return value as QuoteDraft;
}

export function serializeQuoteDraft(draft: QuoteDraft, now = new Date()): string {
  return JSON.stringify({ ...draft, schemaVersion: 2, savedAt: now.toISOString() });
}

/** L'id del record appena creato non è un nuovo input dell'utente. */
export function quoteDraftInputHash(serialized: string): string {
  const value: Record<string, unknown> = JSON.parse(serialized);
  const { partialQuoteId: _partial, savedAt: _saved, schemaVersion: _version, ...input } = value;
  return JSON.stringify(input);
}
