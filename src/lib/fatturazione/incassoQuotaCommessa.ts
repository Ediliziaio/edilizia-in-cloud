import { isDocumentoScartatoSdi } from './registroVendite';

export function importoDocumentoValido(valore: unknown): number | null {
  if (typeof valore !== 'number' && (typeof valore !== 'string' || valore.trim() === '')) return null;
  const importo = Number(valore);
  return Number.isFinite(importo) ? importo : null;
}

type DatiIncasso = {
  totale_da_pagare: number | null;
  totale_documento?: number | null;
  importo_pagato?: number | null;
  importo_associato?: number | null;
  stornato?: number;
  credito_quota?: number;
  incassato_quota?: number;
  sdi_stato?: string | null;
};

/** Per la commessa vale la proiezione canonica, quando disponibile. */
export function incassoQuotaCommessa(f: DatiIncasso): { incassato: number | null; residuo: number | null } {
  const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
  const scartata = isDocumentoScartatoSdi(f.sdi_stato);
  if (f.credito_quota != null && f.incassato_quota != null) {
    return { incassato: f.incassato_quota, residuo: scartata ? null : round(f.credito_quota - f.incassato_quota) };
  }

  const totale = importoDocumentoValido(f.totale_da_pagare);
  const pagato = importoDocumentoValido(f.importo_pagato);
  const lordo = importoDocumentoValido(f.totale_documento === undefined && !scartata ? f.totale_da_pagare : f.totale_documento);
  // Le quote sono sul lordo, mentre il credito può già essere ridotto da ritenuta o split payment.
  const quota = f.importo_associato == null ? 1 : lordo == null || lordo === 0
    ? null : Math.min(1, Math.max(0, f.importo_associato / Math.abs(lordo)));

  if (scartata) {
    // Lo scarto non annulla il movimento. Senza proiezione l'incasso parziale
    // di un documento condiviso non identifica la commessa che lo ha ricevuto.
    return { incassato: quota === 1 || pagato === 0 ? pagato : null, residuo: null };
  }
  const credito = totale == null ? null : Math.max(0, totale - Math.max(0, f.stornato ?? 0));
  const incasso = pagato == null ? null : Math.min(credito ?? Infinity, Math.max(0, pagato));
  return {
    incassato: incasso === 0 ? 0 : quota == null || incasso == null ? null : round(incasso * quota),
    residuo: credito == null || incasso == null || quota == null ? null : round((credito - incasso) * quota),
  };
}
