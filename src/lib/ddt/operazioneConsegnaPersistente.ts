/** Identità della conferma inviata ma non ancora risolta, distinta per utente e azienda. */
export interface OperazioneConsegnaPendente {
  id: string;
  righe: Array<Record<string, unknown>>;
}

export function chiaveOperazioneConsegna(azienda: string, ddt: string, utente: string): string {
  return `ddt-consegna-pendente-v1:${azienda}:${ddt}:${utente}`;
}

/** Se la memoria non è leggibile, non rischiare di inviare una seconda operazione. */
export function leggiOperazioneConsegna(storage: Storage, chiave: string): OperazioneConsegnaPendente | null {
  const testo = storage.getItem(chiave);
  if (!testo) return null;
  const dato: unknown = JSON.parse(testo);
  if (!dato || typeof dato !== 'object' || !('id' in dato) || typeof dato.id !== 'string' || !dato.id || !('righe' in dato) || !Array.isArray(dato.righe) || !dato.righe.length || dato.righe.some(r => !r || typeof r !== 'object' || Array.isArray(r))) {
    throw new Error('Dati della conferma precedente non leggibili.');
  }
  return dato as OperazioneConsegnaPendente;
}

export function salvaOperazioneConsegna(storage: Storage, chiave: string, op: OperazioneConsegnaPendente): void {
  storage.setItem(chiave, JSON.stringify(op));
  if (leggiOperazioneConsegna(storage, chiave)?.id !== op.id) throw new Error('Conferma non memorizzata.');
}

/** Non cancellare un'altra operazione salvata da una scheda concorrente. */
export function rimuoviOperazioneConsegna(storage: Storage, chiave: string, id: string): void {
  if (leggiOperazioneConsegna(storage, chiave)?.id === id) storage.removeItem(chiave);
}
