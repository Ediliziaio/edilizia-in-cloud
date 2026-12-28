/**
 * Una riga della tabella «Fatture e incassi» della commessa (07/12/2026, richiesta di Florin:
 * come nei costi, per prima la data della fattura, poi lo stato, l'incassato e il residuo).
 *
 * Le regole sono le stesse della scheda di ogni rata (FinancialSummary.renderPaymentRow) e del
 * dettaglio di ogni fattura (DettaglioFatturaIncasso): qui si mettono in colonna, non si ricontano.
 */
import type { Installment } from '@/lib/orderUtils';
import { incassoQuotaCommessa } from '@/lib/fatturazione/incassoQuotaCommessa';
import { isDocumentoScartatoSdi, isNotaCredito } from '@/lib/fatturazione/registroVendite';
import { documentoConIncassi, importoFatturaCommessa, statoIncassoDocumento, type FatturaCommessa } from './fattureCommessa';
import type { VoceIncasso } from './elencoIncassi';

export type StatoRigaIncasso = 'incassata' | 'parziale' | 'scaduta' | 'da_incassare' | 'altro';

export interface RigaIncasso {
  voce: VoceIncasso;
  /** La data della fattura; vuota per la rata non ancora fatturata. */
  dataFattura: string | null;
  numeroFattura: string | null;
  stato: StatoRigaIncasso;
  /** Il nome dello stato, già in italiano (si traduce in pagina). */
  etichettaStato: string;
  importo: number | null;
  /** La rata intera, quando la sua fattura è di meno: in colonna vale la fattura. */
  rataIntera?: number;
  incassato: number | null;
  residuo: number | null;
  /** Quando deve entrare, finché resta qualcosa da incassare. */
  scadenza: string | null;
  incassatoIl: string | null;
}

const giorno = (d: string | null | undefined) => (d ? d.slice(0, 10) : null);
const centesimi = (n: number) => Math.round(n * 100) / 100;

const ETICHETTE: Record<Exclude<StatoRigaIncasso, 'altro'>, string> = {
  incassata: 'Incassata', parziale: 'Incassata in parte', scaduta: 'Scaduta', da_incassare: 'Da incassare',
};

export function rigaIncasso(voce: VoceIncasso, importoRata: (r: Installment) => number, oggi: string): RigaIncasso {
  const { rata, documento: d } = voce;
  if (rata) {
    const importo = importoRata(rata);
    // Una fattura più piccola della sua rata (un acconto sul saldo) vale per quello che è. Con la rata intera il totale
    // superava il fatturato: 266 mila su 159 mila, perché le altre fatture della commessa si aggiungevano (28/12/2026).
    const dellaFattura = d && rata.documento_quota_lorda == null && !d.quota_da_verificare && documentoConIncassi(d) && !isDocumentoScartatoSdi(d.sdi_stato)
      ? importoFatturaCommessa(d) : null;
    if (d && dellaFattura != null && dellaFattura < importo - 0.011) {
      return { ...rigaIncasso({ ...voce, rata: undefined }, importoRata, oggi), voce, rataIntera: importo,
        incassatoIl: rata.is_paid ? giorno(rata.paid_date) : null };
    }
    const parziale = Number(rata.fattura?.importo_pagato ?? 0);
    const incassato = rata.is_paid ? importo : parziale > 0 ? centesimi(parziale) : 0;
    const residuo = rata.is_paid ? 0 : centesimi(rata.quota_fattura_residua ?? Math.max(0, importo - parziale));
    const scadenza = rata.is_paid ? null : giorno(rata.expected_date);
    const stato: StatoRigaIncasso = rata.is_paid ? 'incassata'
      : parziale > 0 && parziale < importo ? 'parziale'
        : scadenza && scadenza < oggi ? 'scaduta' : 'da_incassare';
    return {
      voce, dataFattura: giorno(d?.data_emissione), numeroFattura: d?.numero ?? rata.fattura?.numero ?? null,
      stato, etichettaStato: ETICHETTE[stato], importo, incassato, residuo, scadenza,
      incassatoIl: rata.is_paid ? giorno(rata.paid_date) : null,
    };
  }
  const doc = d as FatturaCommessa;
  const scartata = isDocumentoScartatoSdi(doc.sdi_stato);
  const conIncassi = documentoConIncassi(doc) && !doc.quota_da_verificare && !scartata;
  const quota = incassoQuotaCommessa(doc);
  const valore = importoFatturaCommessa(doc);
  const importo = valore == null ? null : isNotaCredito(doc.tipo) ? -Math.abs(valore) : valore;
  const residuo = conIncassi ? quota.residuo : null;
  const aperte = (Array.isArray(doc.scadenze_pagamento) ? doc.scadenze_pagamento : [])
    .map((s) => giorno(s?.data_scadenza)).filter((x): x is string => !!x).sort();
  const scadenza = residuo != null && residuo > 0 ? aperte.find((x) => x >= oggi) ?? aperte[aperte.length - 1] ?? null : null;
  const nome = statoIncassoDocumento(doc);
  const stato: StatoRigaIncasso = nome === 'Incassata' ? 'incassata' : nome === 'Parziale' ? 'parziale'
    : nome === 'Da incassare' ? (scadenza && scadenza < oggi ? 'scaduta' : 'da_incassare') : 'altro';
  return {
    voce, dataFattura: giorno(doc.data_emissione), numeroFattura: doc.numero || null,
    stato, etichettaStato: stato === 'altro' ? nome : ETICHETTE[stato],
    importo, incassato: conIncassi ? quota.incassato : null, residuo, scadenza, incassatoIl: null,
  };
}

/** Per ordinare la colonna dello stato: prima quello che chiede di muoversi. */
export const ORDINE_STATO_INCASSO: Record<StatoRigaIncasso, number> = {
  scaduta: 0, da_incassare: 1, parziale: 2, incassata: 3, altro: 4,
};
