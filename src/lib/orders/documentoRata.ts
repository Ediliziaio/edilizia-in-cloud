import type { InstallmentLike } from '@/lib/commissions';
import type { FatturaCommessa } from './fattureCommessa';

export const chiaveDocumentoRata = (d: FatturaCommessa) => `${d.origine ?? 'nativa'}:${d.id}`;

/** Le due fonti possono avere lo stesso UUID: il collegamento indica quale usare. */
export function documentoDellaRata(rata: InstallmentLike, documents: FatturaCommessa[]) {
  const nativeId = rata.documento_fiscale_id ?? (rata.invoice_id ? null : rata.fattura?.id);
  if (nativeId) return documents.find(d => d.origine !== 'importata' &&
    (d.id === nativeId || d.copie_importate?.some(c => c.id === nativeId)));
  if (!rata.invoice_id) return undefined;
  return documents.find(d => d.origine === 'importata' && d.id === rata.invoice_id)
    ?? documents.find(d => d.origine !== 'importata' && d.copie_importate?.some(c => c.id === rata.invoice_id));
}
