import { identitaTipoDocumento, importoConSegno, isDocumentoEmesso, isDocumentoScartatoSdi, isNotaCredito, isTipoVendita, statoConIncassiRilevabili } from '@/lib/fatturazione/registroVendite';
import { importoDocumentoValido, incassoQuotaCommessa } from '@/lib/fatturazione/incassoQuotaCommessa';
import type { ScadenzaPagamento } from '@/types/fatturazione';

export interface FatturaCommessa {
  id: string; origine?: 'nativa' | 'importata'; numero: string; data_emissione: string; stato: string; tipo: string;
  sdi_stato?: string | null;
  /** L'invio allo SDI, letto a parte (`useTrasmissioneFatture`): solo con `trasmissione_letta` si può dire «da inviare». */
  sdi_id_trasmissione?: string | null; trasmissione?: string | null; updated_at?: string | null; trasmissione_letta?: boolean; storno_sdi?: "non_inviata" | "manca_fattura" | null;
  totale_da_pagare: number | null; totale_documento: number | null; importo_pagato?: number | null; importo_associato: number | null; stornato?: number;
  cliente_snapshot?: { codice_fiscale?: string | null; partita_iva?: string | null; tipo_cliente?: string | null } | null;
  imponibile_totale?: number | null; iva_totale?: number | null;
  scadenze_pagamento?: ScadenzaPagamento[] | null;
  copie_importate?: Array<{ id: string; numero: string }>;
  copie_da_verificare?: boolean;
  /** Collegamenti storici multipli non sono una ripartizione accertata. */
  quota_da_verificare?: boolean;
  solo_riferimento?: boolean;
  credito_quota?: number;
  incassato_quota?: number;
}
const normal = (s?: string | null) => (s ?? '').replace(/\s/g, '').toUpperCase();
const cents = (value: unknown) => {
  const importo = importoDocumentoValido(value);
  return importo == null ? null : Math.round(importo * 100);
};
export const documentoAnnullato = (f: Pick<FatturaCommessa, 'stato'>) => ['annullata','annullato','cancelled','canceled','void','deleted'].includes(f.stato);
/** Stessa identità fiscale: numero, data, intestatario, imponibile, IVA e totale. */
function identitaDocumento(f: FatturaCommessa, conNumero = true): string | null {
  const amounts = [f.imponibile_totale, f.iva_totale, f.totale_documento].map(cents);
  if (!f.numero || !f.data_emissione || amounts.some(v => v == null) || !isTipoVendita(f.tipo) || ['bozza','draft'].includes(f.stato) || isDocumentoScartatoSdi(f.sdi_stato)) return null;
  return JSON.stringify([conNumero ? normal(f.numero) : null, f.data_emissione, identitaTipoDocumento(f.tipo), ...amounts]);
}
function identity(f: FatturaCommessa): string | null {
  const cf = normal(f.cliente_snapshot?.codice_fiscale), iva = normal(f.cliente_snapshot?.partita_iva);
  const fiscal = identitaDocumento(f);
  return fiscal && (cf || iva) ? JSON.stringify([fiscal, cf, iva]) : null;
}
function stessoIdConDatiCoerenti(a: FatturaCommessa, b: FatturaCommessa) {
  const fiscal = identitaDocumento(a, false);
  if (!fiscal || a.id !== b.id || fiscal !== identitaDocumento(b, false)) return false;
  return (['codice_fiscale','partita_iva'] as const).every(k => {
    const x = normal(a.cliente_snapshot?.[k]), y = normal(b.cliente_snapshot?.[k]);
    return !x || !y || x === y;
  });
}
export function unisciFattureCommessa<T extends FatturaCommessa>(native: T[], importate: T[]): T[] {
  const output = native.map(f => ({ ...f, copie_importate: [...(f.copie_importate ?? [])] }));
  const map = new Map<string, number>();
  output.forEach((f, i) => { const key = identity(f); if (key) map.set(key, i); });
  const byId = new Map(output.map((f, i) => [f.id, i]));
  for (const f of importate) {
    const key = identity(f);
    let index = key ? map.get(key) : undefined;
    const sameId = byId.get(f.id);
    // I documenti storici migrati conservano lo stesso UUID nelle due fonti.
    // L’ID non basta: data, intestatario e imponibile/IVA/totale devono essere coerenti.
    // Un numero rinominato in migrazione resta visibile come differenza da verificare.
    if (index == null && sameId != null && stessoIdConDatiCoerenti(output[sameId], f)) index = sameId;
    if (index == null) output.push({ ...f, copie_importate: [...(f.copie_importate ?? [])] });
    else {
      const original = output[index];
      original.copie_importate.push({ id: f.id, numero: f.numero });
      // L'importata è stata letta perché attribuita a questa commessa, mentre
      // la nativa è solo un riferimento. Non sappiamo quale fonte sia corretta:
      // conserviamo entrambe e sospendiamo i totali finché non viene chiarito.
      if (original.solo_riferimento) {
        original.solo_riferimento = false;
        original.quota_da_verificare = true;
        original.copie_da_verificare = true;
      }
      const stato = (d: FatturaCommessa) => documentoAnnullato(d) ? 'annullata' : d.stato === 'stornata' ? 'stornata' : isDocumentoEmesso(d.stato) ? 'emessa' : d.stato;
      if (normal(original.numero) !== normal(f.numero) || stato(original) !== stato(f) || cents(original.importo_pagato ?? 0) !== cents(f.importo_pagato ?? 0) || cents(original.totale_da_pagare) !== cents(f.totale_da_pagare) || cents(original.stornato ?? 0) !== cents(f.stornato ?? 0)) original.copie_da_verificare = true;
    }
  }
  return output;
}
/** Gli incassi registrati restano attribuiti alla fattura anche dopo uno scarto SDI. */
export const documentoConIncassi = (f: Pick<FatturaCommessa, 'tipo' | 'stato' | 'sdi_stato'>) =>
  isTipoVendita(f.tipo) && !isNotaCredito(f.tipo) && f.stato !== 'stornata' && statoConIncassiRilevabili(f.stato, f.sdi_stato);

export function importoFatturaCommessa(f: Pick<FatturaCommessa, 'importo_associato' | 'totale_documento' | 'quota_da_verificare'>) {
  return f.quota_da_verificare ? null : importoDocumentoValido(f.importo_associato ?? f.totale_documento);
}

export function statoIncassoDocumento(f: FatturaCommessa) {
  if (documentoAnnullato(f)) return 'Annullata';
  if (f.stato === 'stornata') return 'Stornata';
  if (['bozza','draft'].includes(f.stato)) return 'Bozza';
  if (!isTipoVendita(f.tipo)) return 'Altro documento';
  if (isDocumentoScartatoSdi(f.sdi_stato)) return 'Scartata dallo SDI';
  if (f.quota_da_verificare) return 'Da verificare';
  if (!isDocumentoEmesso(f.stato)) return 'Da emettere';
  if (isNotaCredito(f.tipo)) return 'Nota di credito';
  const quota = incassoQuotaCommessa(f);
  if (quota.residuo == null || quota.incassato == null) return 'Da verificare';
  return quota.residuo <= 0 ? 'Incassata' : quota.incassato > 0 ? 'Parziale' : 'Da incassare';
}
export function riepilogoFattureCommessa(docs: FatturaCommessa[]) {
  let fatturato: number | null = 0, incassato: number | null = 0, residuo: number | null = 0;
  const aggiungi = (totale: number | null, importo: number | null) =>
    totale == null || importo == null ? null : totale + Math.round(importo * 100);
  for (const f of docs) {
    if (isTipoVendita(f.tipo) && isDocumentoEmesso(f.stato, f.sdi_stato)) {
      const lordo = importoFatturaCommessa(f);
      fatturato = aggiungi(fatturato, lordo == null ? null : importoConSegno(f.tipo, lordo));
    }
    if (!documentoConIncassi(f)) continue;
    const quota = f.quota_da_verificare ? { incassato: null, residuo: null } : incassoQuotaCommessa(f);
    incassato = aggiungi(incassato, quota.incassato);
    if (!isDocumentoScartatoSdi(f.sdi_stato)) residuo = aggiungi(residuo, quota.residuo);
  }
  return { fatturato: fatturato == null ? null : fatturato / 100, incassato: incassato == null ? null : incassato / 100, residuo: residuo == null ? null : residuo / 100 };
}
