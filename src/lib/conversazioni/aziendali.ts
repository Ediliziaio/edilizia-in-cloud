import type { CanaleConversazione } from '@/hooks/useConversazioni';
export type TipoInterlocutore = 'cliente' | 'contatto' | 'fornitore' | 'subappaltatore' | 'numero';
export type DocumentoConversazione = { tipo: 'oda' | 'rdo'; id: string; numero: string };
export type Interlocutore = { tipo: TipoInterlocutore; id: string; nome: string; email: string | null; telefono?: string | null; anteprima?: string | null; nonLetti?: number; stato?: 'aperta'|'chiusa'; assegnatoA?:string|null; ultimoTs?:string|null; ultimoCanale?:CanaleConversazione|null; whatsappLocale?:{sessionId:string;chatId:string} };
export type MessaggioAziendale = {
  id: string; fonte: string; canale: CanaleConversazione; direzione: 'in' | 'out';
  oggetto?: string | null; testo: string | null; data: string; stato?: string | null;
  documento?: { tipo: string; id: string } | null; allegati?: string[]; fileAllegati?:import('./allegati').AllegatoConversazione[];
  threadId?: string | null; mittente?: string | null; destinatario?: string | null;
};
export interface ConversazioniAdapter {
 aggiorna?(persona:Interlocutore,patch:{stato?:'aperta'|'chiusa';last_read_at?:string;assegnato_a?:string|null}):Promise<void>;
  elenco(cerca: string, pagina: number, tipo?:TipoInterlocutore): Promise<{ righe: Interlocutore[]; altre: boolean }>;
  messaggi(persona: Interlocutore, documento: DocumentoConversazione | null, pagina: number): Promise<{ righe: MessaggioAziendale[]; altre: boolean }>;
}
export const etichettaInterlocutore: Record<TipoInterlocutore,string> = {cliente:'Cliente',contatto:'Contatto',fornitore:'Fornitore',subappaltatore:'Subappaltatore',numero:'Numero WhatsApp QR Code'};
export const chiaveInterlocutore = (p: Interlocutore) => `${p.tipo}:${p.id}`;
export const testoRicerca = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('it');
/** Provider retries and a procurement snapshot of the same outbox are one message, never two. */
export function unisciMessaggi(righe: MessaggioAziendale[]): MessaggioAziendale[] {
 const m = new Map<string,MessaggioAziendale>();
 for (const r of righe) m.set(`${r.fonte}:${r.id}`, {...m.get(`${r.fonte}:${r.id}`),...r});
 return [...m.values()].sort((a,b)=>a.data.localeCompare(b.data)||a.id.localeCompare(b.id));
}
export function nomiAllegati(value: unknown): string[] {
 if (!Array.isArray(value)) return [];
 return value.flatMap(v=>typeof v==='string'?[v.split('/').pop()||v]:v&&typeof v==='object'&&('filename' in v||'name' in v)?[String(v.filename||v.name)]:[]);
}

export const etichetteEsito:Record<string,string>={new:'Ricevuto',draft:'Bozza',queued:'In coda',pending:'In attesa',sending:'Invio in corso',sent:'Inviato',delivered:'Consegnato',read:'Letto',received:'Ricevuto',failed:'Non inviato',cancelled:'Annullato',unknown:'Esito da verificare',unread:'Da leggere'};
