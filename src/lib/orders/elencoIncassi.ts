import type { Installment } from '@/lib/orderUtils';
import { isDocumentoScartatoSdi } from '@/lib/fatturazione/registroVendite';
import { incassoQuotaCommessa } from '@/lib/fatturazione/incassoQuotaCommessa';
import { documentoAnnullato, documentoConIncassi, statoIncassoDocumento, type FatturaCommessa } from './fattureCommessa';
export interface VoceIncasso { key: string; rata?: Installment; documento?: FatturaCommessa }
/** Ogni fattura compare una volta: la riga della sua rata la contiene già. */
export function vociIncassi(rate: Installment[], documents: FatturaCommessa[]): VoceIncasso[] {
  const used = new Set<string>();
  const native = documents.filter(d => d.origine !== 'importata');
  const rows = rate.map(rata => {
    const invoiceId = rata.documento_fiscale_id ?? rata.fattura?.id;
    const collegato = native.find(d => d.id === invoiceId)
      ?? native.find(d => d.copie_importate?.some(c => c.id === invoiceId));
    const documento = collegato && !used.has(collegato.id) ? collegato : undefined;
    if (documento) used.add(documento.id);
    // La query della fattura può aggiornarsi prima della scheda commessa. Stato e
    // parziale della riga devono leggere gli stessi incassi del dettaglio, senza scritture.
    const quota = documento ? incassoQuotaCommessa(documento) : null;
    const aggiornata = documento && documentoConIncassi(documento) && !isDocumentoScartatoSdi(documento.sdi_stato)
      && !documento.quota_da_verificare && quota?.residuo != null && rata.documento_quota_lorda == null ? { ...rata,
      is_paid: statoIncassoDocumento(documento) === 'Incassata',
      fattura: { id: documento.id, numero: documento.numero, stato: documento.stato,
        importo_pagato: quota.incassato },
    } : rata;
    return { key: `rata:${rata.id ?? rata.position}`, rata: aggiornata, documento };
  });
  const senzaRata = documents.filter(d => d.origine === 'importata' || !used.has(d.id))
    .sort((a,b)=>(b.data_emissione ?? '').localeCompare(a.data_emissione ?? '') || a.numero.localeCompare(b.numero,'it',{numeric:true}));
  return [...rows, ...senzaRata.map(documento => ({ key: `documento:${documento.origine ?? 'nativa'}:${documento.id}`, documento }))];
}
export function statoVoceIncasso(v: VoceIncasso) {
  if (v.rata?.documento_quota_lorda != null) return v.rata.is_paid ? 'Incassata' : Number(v.rata.fattura?.importo_pagato??0)>0 ? 'Parziale' : 'Da incassare';
  if (v.documento) return statoIncassoDocumento(v.documento);
  return v.rata?.is_paid ? 'Incassata' : 'Da incassare';
}
export function voceAttiva(v: VoceIncasso) { return !v.documento || !documentoAnnullato(v.documento) && v.documento.stato !== 'stornata'; }
