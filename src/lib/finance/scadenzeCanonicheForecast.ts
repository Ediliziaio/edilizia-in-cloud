import { type DeadlineRow, type InvoiceRow } from './forecastLedger.ts';
/** Annotates only rows read from scadenze_saldi_operativi. Legacy fetchers do not call this. */
export function scadenzeCanonicheForecast(deadlines: DeadlineRow[], invoices: InvoiceRow[]): { deadlines: DeadlineRow[]; invoices: InvoiceRow[] } {
  const groups = new Map<string, DeadlineRow[]>();
  for (const d of deadlines) if (d.invoice_id && d.direction === 'entrata') groups.set(d.invoice_id, [...(groups.get(d.invoice_id) ?? []), d]);
  const review = new Set<string>();
  for (const [invoiceId, group] of groups) if (group.some(d => d.piano_nc_da_verificare === true)) review.add(invoiceId);
  return {
    deadlines: deadlines.map(d => d.invoice_id && review.has(d.invoice_id) ? { ...d, financial_review_required: true } : d),
    invoices: invoices.map(i => review.has(i.id) ? { ...i, payment_plan_review_required: true } : i),
  };
}
