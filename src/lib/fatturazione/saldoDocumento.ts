import type { SaldoRicevuta } from '@/hooks/useSaldiRicevute';
export function conflittoPagamento(saldo: SaldoRicevuta | null | undefined, marcata = !!saldo?.pagata_il) {
  return !!saldo && !saldo.stornata && (Number(saldo.segnata_non_registrata) > 0.005 ||
    (marcata && (saldo.residuo == null || !Number.isFinite(Number(saldo.residuo)) ||
      Number(saldo.residuo) > 0.005 || Number(saldo.rate_pagate) < Number(saldo.rate_totali))));
}

export function etichettaPagamento(saldo: SaldoRicevuta | null | undefined, conflitto = conflittoPagamento(saldo)) {
  if (conflitto && !(Number(saldo?.segnata_non_registrata) > 0.005)) return 'Da verificare';
  return statoSaldoRicevuta(saldo);
}

/** Solo proiezione: non inventa un pagamento da stato SDI, date o spunte storiche. */
export function statoSaldoRicevuta(saldo: SaldoRicevuta | null | undefined) {
  if (!saldo) return 'Da verificare';
  if (saldo.stornata) return 'Stornata';
  if ((saldo.segnata_non_registrata ?? 0) > 0.005) return 'Segnata, non registrata';
  if (saldo.residuo == null || !Number.isFinite(Number(saldo.residuo))) return 'Da verificare';
  if (Number(saldo.residuo) <= 0.005) return Number(saldo.pagato) > 0.005 ? 'Pagata' : 'Nessun residuo';
  return Number(saldo.pagato) > 0.005 ? 'Parziale' : 'Da pagare';
}
export function saldoRicevutaConfermato(saldo: SaldoRicevuta | null | undefined) {
  return !!saldo && !conflittoPagamento(saldo)
    && saldo.residuo != null && Number.isFinite(Number(saldo.residuo)) && Number(saldo.residuo) <= 0.005;
}
/** Il dovuto è già al netto delle note: il chiamante native sottrae stornato una sola volta. */
export function proiezioneSaldoDocumento(dovuto: number | null | undefined, pagato: number | null | undefined) {
  if (dovuto == null || pagato == null || !Number.isFinite(dovuto) || !Number.isFinite(pagato)) return null;
  const netto = Math.round(dovuto * 100) / 100, versato = Math.round(pagato * 100) / 100;
  return { dovuto: netto, pagato: versato, residuo: Math.max(0, Math.round((netto-versato)*100)/100),
    eccedenza: Math.max(0, Math.round((versato-netto)*100)/100),
    progresso: netto > 0 ? Math.max(0, Math.min(100, versato/netto*100)) : versato > 0 ? 100 : 0 };
}

export function importataSaldoDaVerificare(doc: { origine?: string; stato: string; totale_da_pagare: number; importo_pagato: number }) {
  return doc.origine === 'importata' && doc.stato === 'pagata'
    && Number.isFinite(doc.totale_da_pagare) && Number.isFinite(doc.importo_pagato)
    && Math.round((doc.totale_da_pagare-doc.importo_pagato)*100)>0;
}
