import { costoTrattenuto, type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
/**
 * Incassato e da incassare della commessa: UNA regola per tutti i riquadri
 * (intestazione, Panoramica, Conto economico, piano rate, cassa).
 *
 * Prima l'intestazione e il conto economico escludevano la rata del
 * finanziamento e toglievano il costo della finanziaria anche senza
 * finanziamento, mentre il piano rate li trattava al contrario: su una
 * commessa finanziata i numeri non coincidevano. La regola che vale è quella
 * del piano rate, perché è quella che il cliente e l'ufficio vedono rata per rata:
 *   · la rata del finanziamento è un incasso vero (la paga la finanziaria);
 *   · il costo della finanziaria si toglie solo se il pagamento è a finanziamento.
 * Importi IVA inclusa; `incassatoNetto` per i margini. Modulo puro.
 */
import { calculateCollectedGrossFromInstallments, grossToNetAmount, type VarianteDatata } from "@/lib/commissions";
import { importoConSegno, isDocumentoEmesso, isTipoVendita } from "@/lib/fatturazione/registroVendite";

type Rate = Parameters<typeof calculateCollectedGrossFromInstallments>[0]["installments"];

export interface IncassiCommessa {
  /** Quanto deve entrare in tutto, IVA inclusa, al netto del costo della finanziaria. */
  totaleLordo: number;
  incassatoLordo: number;
  daIncassareLordo: number;
  /** Incassato senza IVA, per i margini. */
  incassatoNetto: number;
  /** Costo della finanziaria considerato (0 se il pagamento non è a finanziamento). */
  costoFinanziaria: number;
}

export function incassiDellaCommessa(input: {
  installments: Rate;
  totalAmount: number;
  vatRate: number;
  totalePattuitoLordo?: number;
  paymentType: string | null | undefined;
  financingCost: number | null | undefined;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  /** Varianti approvate comprese in totalAmount, con la data: vedi calculateInstallmentCollections. */
  varianti?: ReadonlyArray<VarianteDatata>;
}): IncassiCommessa {
  const iva = Number.isFinite(input.vatRate) ? input.vatRate : 22;
  const costoFinanziaria = input.paymentType === "financing" ? Math.max(0, Number(input.financingCost) || 0) : 0;
  const lordoContratto = input.totalePattuitoLordo ?? Math.round((Number(input.totalAmount) || 0) * (1 + iva / 100) * 100) / 100;
  const totaleLordo = Math.max(0, lordoContratto - costoTrattenuto(costoFinanziaria, input.financingCostMode));
  const incassatoLordo = calculateCollectedGrossFromInstallments({
    installments: input.installments,
    totalAmount: input.totalAmount,
    vatRate: iva,
    totaleLordo: input.totalePattuitoLordo,
    financingCost: costoFinanziaria,
    financingCostMode: input.financingCostMode,
    includeFinancing: true,
    varianti: input.varianti,
  });
  return {
    totaleLordo,
    incassatoLordo,
    daIncassareLordo: Math.max(0, totaleLordo - incassatoLordo),
    incassatoNetto: grossToNetAmount(incassatoLordo, iva),
    costoFinanziaria,
  };
}

export interface DocumentoFatturato {
  tipo: string | null;
  stato: string | null;
  sdi_stato?: string | null;
  /** Totale del documento, IVA inclusa. */
  totale_documento?: number | string | null;
  /** Quota della fattura assegnata a questa commessa (fattura_ordine), quando c'è. */
  importo_associato?: number | string | null;
}

/** Quanto di un documento spetta alla commessa: la quota assegnata, altrimenti il totale del documento. */
export function importoFatturatoCommessa(d: DocumentoFatturato): number {
  return Number(d.importo_associato ?? d.totale_documento ?? 0) || 0;
}

/**
 * Fatturato della commessa: solo documenti di vendita emessi (fatture di ogni tipo, parcelle,
 * note di debito; note di credito col segno meno), con le stesse regole del registro vendite.
 * Proforma, DDT e preventivi stanno nell'elenco dei documenti ma non sono fatturato.
 * L'importo è la quota assegnata alla commessa, se la fattura è divisa fra più commesse, oppure
 * il totale del documento: il «totale da pagare» è già al netto di ritenute e split payment.
 */
export function totaleFatturato(documenti: ReadonlyArray<DocumentoFatturato>): number {
  return documenti.reduce((somma, d) =>
    isTipoVendita(d.tipo) && isDocumentoEmesso(d.stato, d.sdi_stato) ? somma + importoConSegno(d.tipo, importoFatturatoCommessa(d)) : somma, 0);
}

/**
 * Commessa di un'unità in vendita (commesse generali, modulo Unità): caparre, acconti e saldi
 * registrati sull'unità sono incassi veri che non passano dalle rate. Si prende il più alto tra
 * i due (sono gli stessi soldi registrati in due posti), mai la somma.
 */
/** Caparre, acconti e saldi delle unità sono al netto dell'IVA, come i loro prezzi: per il confronto col totale ivato. */
export function nettoUnitaInLordo(netto: number, vatRate: number | null | undefined): number {
  const iva = vatRate != null && Number.isFinite(vatRate) ? vatRate : 22;
  return Math.round(netto * (100 + iva)) / 100;
}

export function conIncassiUnita(i: IncassiCommessa, incassatoUnitaLordo: number, vatRate: number, permuteLordo = 0): IncassiCommessa {
  const conPermute = permuteLordo > 0 ? { ...i, daIncassareLordo: Math.max(0, i.daIncassareLordo - permuteLordo) } : i;
  if (!(incassatoUnitaLordo > i.incassatoLordo)) return conPermute;
  const iva = Number.isFinite(vatRate) ? vatRate : 22;
  const incassatoLordo = Math.round(incassatoUnitaLordo * 100) / 100;
  return {
    ...i,
    incassatoLordo,
    daIncassareLordo: Math.max(0, i.totaleLordo - incassatoLordo - permuteLordo),
    incassatoNetto: grossToNetAmount(incassatoLordo, iva),
  };
}
