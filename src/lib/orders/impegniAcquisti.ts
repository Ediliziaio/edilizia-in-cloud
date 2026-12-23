interface Ordine { id: string; subtotal: number | string | null }
interface Costo { id: string; purchase_order_id: string; amount: number | string | null; fatture?: { data: string | null; imponibile: number | string | null }[] }
interface Quota { purchase_order_id: string; importo: number | string; fattura: { stato: string | null; company_cost_id: string | null; data_fattura?: string | null } | null }
interface Nota { company_cost_id: string | null; imponibile_totale: number | string | null; data_fattura?: string | null }
const n = (v: number | string | null) => Number(v) || 0;

const vale = (q: Quota) => q.fattura?.stato === 'contabilizzata' && !!q.fattura.company_cost_id;

/** Quanto di un costo annullato per intero è stato fatturato di nuovo sullo stesso ordine. */
function rifatto(c: Costo, spese: Costo[], quote: Quota[], note: Nota[]) {
  const sue = note.filter(x => x.company_cost_id === c.id);
  const date = sue.flatMap(x => x.data_fattura ? [x.data_fattura] : []).sort();
  if (n(c.amount) > 0.005 || !date.length) return 0;
  const dopo = (data?: string | null) => !!data && data >= date[0];
  const nuove = spese.filter(x => x.id !== c.id).flatMap(x => x.fatture ?? []).filter(f => dopo(f.data)).reduce((s, f) => s + n(f.imponibile), 0)
    + quote.filter(q => q.fattura!.company_cost_id !== c.id && dopo(q.fattura!.data_fattura)).reduce((s, q) => s + n(q.importo), 0);
  return Math.min(sue.reduce((s, x) => s + Math.abs(n(x.imponibile_totale)), 0), nuove);
}

/** La quota prudenziale già inclusa dal conto economico, oltre ai costi registrati.
 * Stessa regola di marginalita_costo_oda: un acconto non cancella l'impegno dell'ordine.
 * Non è una stima delle quantità ancora da consegnare e non è un debito da pagare.
 * Se il costo di una fattura divisa finisce anche su un ordine, da quel costo si tolgono le quote
 * della stessa fattura: il documento conta una volta. `quote` porta quindi anche le quote di quei
 * costi che vanno a ordini di altre commesse.
 * Una nota di credito libera l'ordine: la merce resa non arriva più. Fa eccezione la nota che
 * annulla tutto un costo quando poi, sullo stesso ordine, c'è un'altra fattura (stessa data o
 * dopo): la fattura è stata rifatta e l'ordine resta aperto per quella parte. */
export function dettaglioAcquisti<T extends Ordine>(ordini: T[], costi: Costo[], quote: Quota[], note: Nota[]) {
  const giaDiviso = new Map<string, number>();
  for (const q of quote) if (vale(q)) giaDiviso.set(q.fattura!.company_cost_id!, (giaDiviso.get(q.fattura!.company_cost_id!) ?? 0) + n(q.importo));
  return ordini.map(o => {
    const spese = costi.filter(c => c.purchase_order_id === o.id);
    const costIds = new Set(spese.map(c => c.id));
    const costo = spese.reduce((s, c) => s + n(c.amount) - (giaDiviso.get(c.id) ?? 0), 0);
    const ripartito = quote.filter(q => q.purchase_order_id === o.id && vale(q))
      .reduce((s, q) => s + n(q.importo), 0);
    const crediti = note.filter(c => c.company_cost_id && costIds.has(c.company_cost_id)).reduce((s, c) => s + Math.abs(n(c.imponibile_totale)), 0)
      - spese.reduce((s, c) => s + rifatto(c, spese, quote.filter(q => q.purchase_order_id === o.id && vale(q)), note), 0);
    return { ...o, ordinato: n(o.subtotal), registrato: costo + ripartito,
      impegno: Math.max(0, n(o.subtotal) - costo - ripartito - crediti) };
  });
}
/** Ordini con un costo annullato per intero da una nota di credito e non fatturato di nuovo: il
 * programma lo tratta come un reso e libera l'ordine. Solo un avviso, i conti non cambiano.
 * Tace quando altri costi coprono già tutto l'ordinato. */
export function annullateNonRifatte<T extends Ordine>(ordini: T[], costi: Costo[], quote: Quota[], note: Nota[]) {
  return dettaglioAcquisti(ordini, costi, quote, note).flatMap(o => {
    const spese = costi.filter(c => c.purchase_order_id === o.id);
    const sueQuote = quote.filter(q => q.purchase_order_id === o.id && vale(q));
    const annullato = spese.filter(c => n(c.amount) <= 0.005).reduce((s, c) =>
      s + note.filter(x => x.company_cost_id === c.id).reduce((t, x) => t + Math.abs(n(x.imponibile_totale)), 0)
        - rifatto(c, spese, sueQuote, note), 0);
    const importo = Math.round(Math.min(annullato, o.ordinato - o.registrato - o.impegno) * 100) / 100;
    return importo > 0 ? [{ id: o.id, importo }] : [];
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
