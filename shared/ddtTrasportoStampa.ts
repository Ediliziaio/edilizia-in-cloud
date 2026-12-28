import { etichettaCausale } from './ddtCausaliTrasporto.ts';
import { luogoConsegnaInRiga } from './ddtLuogoConsegna.ts';

/** Gli stessi dati di consegna nell'anteprima, nella stampa e nell'allegato PDF. */
export function righeTrasportoDdt(doc: Record<string, unknown>): string[] {
  const testo = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  const vettore = doc.ddt_vettore && typeof doc.ddt_vettore === 'object' ? doc.ddt_vettore as Record<string, unknown> : {};
  const consegna = testo(doc.ddt_data_ora_consegna);
  const data = consegna ? new Date(consegna) : null;
  return [
    `Causale: ${etichettaCausale(testo(doc.ddt_causale_trasporto)) || '—'}`,
    `Aspetto dei beni: ${testo(doc.ddt_aspetto_beni) || '—'}`,
    `Colli: ${testo(doc.ddt_numero_colli) || '—'}`,
    `Peso: ${testo(doc.ddt_peso) || '—'}`,
    `Porto: ${testo(doc.ddt_porto) || '—'}`,
    `Mezzo: ${testo(doc.ddt_mezzo_trasporto) || '—'}`,
    `Vettore: ${testo(vettore.ragione_sociale || vettore.denominazione || vettore.descrizione || vettore.tipo) || testo(doc.ddt_vettore) || '—'}`,
    `Data consegna: ${data && Number.isFinite(data.getTime()) ? data.toLocaleString('it-IT', {timeZone:'Europe/Rome'}) : consegna || '—'}`,
    `Consegna: ${luogoConsegnaInRiga(doc.ddt_indirizzo_consegna) || '—'}`,
  ];
}
