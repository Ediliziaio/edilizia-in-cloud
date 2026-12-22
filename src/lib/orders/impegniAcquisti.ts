interface Ordine { id: string; subtotal: number | string | null }
interface Costo { id: string; purchase_order_id: string; amount: number | string | null }
interface Quota { purchase_order_id: string; importo: number | string; fattura: { stato: string | null; company_cost_id: string | null } | null }
interface Nota { company_cost_id: string | null; imponibile_totale: number | string | null }
const n = (v: number | string | null) => Number(v) || 0;

const vale = (q: Quota) => q.fattura?.stato === 'contabilizzata' && !!q.fattura.company_cost_id;

/** La quota prudenziale già inclusa dal conto economico, oltre ai costi registrati.
 * Stessa regola di marginalita_costo_oda: un acconto non cancella l'impegno dell'ordine.
 * Non è una stima delle quantità ancora da consegnare e non è un debito da pagare.
 * Se il costo di una fattura divisa finisce anche su un ordine, da quel costo si tolgono le quote
 * della stessa fattura: il documento conta una volta. `quote` porta quindi anche le quote di quei
 * costi che vanno a ordini di altre commesse. */
export function dettaglioAcquisti<T extends Ordine>(ordini: T[], costi: Costo[], quote: Quota[], note: Nota[]) {
  const giaDiviso = new Map<string, number>();
  for (const q of quote) if (vale(q)) giaDiviso.set(q.fattura!.company_cost_id!, (giaDiviso.get(q.fattura!.company_cost_id!) ?? 0) + n(q.importo));
  return ordini.map(o => {
    const spese = costi.filter(c => c.purchase_order_id === o.id);
    const costIds = new Set(spese.map(c => c.id));
    const costo = spese.reduce((s, c) => s + n(c.amount) - (giaDiviso.get(c.id) ?? 0), 0);
    const ripartito = quote.filter(q => q.purchase_order_id === o.id && vale(q))
      .reduce((s, q) => s + n(q.importo), 0);
    const crediti = note.filter(c => c.company_cost_id && costIds.has(c.company_cost_id)).reduce((s, c) => s + Math.abs(n(c.imponibile_totale)), 0);
    return { ...o, ordinato: n(o.subtotal), registrato: costo + ripartito,
      impegno: Math.max(0, n(o.subtotal) - costo - ripartito - crediti) };
  });
}
export function totaliAcquisti(righe: readonly { registrato: number; impegno: number }[]) {
  const registrato = righe.reduce((s, o) => s + o.registrato, 0);
  const impegno = righe.reduce((s, o) => s + o.impegno, 0);
  return { registrato: Math.round(registrato * 100) / 100, impegno: Math.round(impegno * 100) / 100 };
}
export function impegniAcquisti(ordini: Ordine[], costi: Costo[], quote: Quota[], note: Nota[]) {
  return totaliAcquisti(dettaglioAcquisti(ordini, costi, quote, note));
}
export type { Ordine as OrdineImpegno, Costo as CostoImpegno, Quota as QuotaImpegno, Nota as NotaImpegno };
