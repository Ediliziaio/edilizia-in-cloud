import { etichettaCausale } from './ddtCausaliTrasporto.ts';
import { luogoConsegnaInRiga } from './ddtLuogoConsegna.ts';

/** Gli stessi dati di consegna nell'anteprima, nella stampa e nell'allegato PDF. */
export function righeTrasportoDdt(doc: Record<string, unknown>): string[] {
  const testo = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  const vettore = doc.ddt_vettore && typeof doc.ddt_vettore === 'object' ? doc.ddt_vettore as Record<string, unknown> : {};
  const consegna = testo(doc.ddt_data_ora_consegna);
  const data = consegna ? new Date(consegna) : null;
  // Chi porta la merce, quando è un terzo o un subappaltatore: solo i dati compilati, nessuna riga vuota.
  // Patente e telefono del conducente non si stampano: sono dati personali e sulla bolla non servono.
  const conDettagli = !['mittente', 'destinatario'].includes(testo(vettore.tipo));
  const dettagli = !conDettagli ? [] : ([
    ['P.IVA vettore', vettore.vat_number || vettore.partita_iva],
    ['Indirizzo vettore', vettore.address],
    ['Conducente', vettore.conducente_nome],
    ['Targa', vettore.targa_mezzo],
  ] as const).filter(([, v]) => testo(v)).map(([nome, v]) => `${nome}: ${testo(v)}`);
  return [
    `Causale: ${etichettaCausale(testo(doc.ddt_causale_trasporto)) || '—'}`,
    `Aspetto dei beni: ${testo(doc.ddt_aspetto_beni) || '—'}`,
    `Colli: ${testo(doc.ddt_numero_colli) || '—'}`,
    `Peso: ${testo(doc.ddt_peso) || '—'}`,
    `Porto: ${testo(doc.ddt_porto) || '—'}`,
    `Mezzo: ${testo(doc.ddt_mezzo_trasporto) || '—'}`,
    `Vettore: ${testo(vettore.ragione_sociale || vettore.denominazione || vettore.descrizione || vettore.tipo) || testo(doc.ddt_vettore) || '—'}`,
    ...dettagli,
    `Data consegna: ${data && Number.isFinite(data.getTime()) ? data.toLocaleString('it-IT', {timeZone:'Europe/Rome'}) : consegna || '—'}`,
    `Consegna: ${luogoConsegnaInRiga(doc.ddt_indirizzo_consegna) || '—'}`,
  ];
}
