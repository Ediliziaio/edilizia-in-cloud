import { supabase } from '@/integrations/supabase/client';
import { withAbortableClientTimeout, withClientTimeout } from '@/lib/query-timeout';
export interface CreditiMisura {
  fatturato: number; incassato: number; residuo: number; scaduto: number;
  documenti: Array<{id:string;nativo:boolean;numero:string;totale:number;incassato:number;residuo:number;scadenza:string|null}>;
}
export interface ImportiFinanziari {
  order_type?: 'cliente'|'appaltatore_lavoro'|null;
  valorizzazione?: string|null;
  crediti_misura?: CreditiMisura|null;
  incasso_unita_lordo?: number|null;
  coperto_unita_netto?: number|null;
  permuta_unita_netto?: number|null;
  /** Incassi delle fatture della commessa che nessuna rata indica: si sommano alle rate. */
  incasso_senza_rata?: number|null;
  /** Split payment e ritenute: la parte delle fatture che il cliente versa allo Stato. */
  non_esigibile?: number|null;
}
const numero=(v:unknown):number=>{
  const n=Number(v); if(v==null || !Number.isFinite(n) || n<0) throw new Error('Importi finanziari da verificare. Riprova.');
  return n;
};
export function leggiCreditiMisura(raw:unknown):CreditiMisura|null {
  if(raw==null) return null;
  const r=raw as CreditiMisura;
  if(!Array.isArray(r.documenti)) throw new Error('Documenti dei crediti non disponibili.');
  return {fatturato:numero(r.fatturato),incassato:numero(r.incassato),residuo:numero(r.residuo),scaduto:numero(r.scaduto),
    documenti:r.documenti.map(d=>({...d,totale:numero(d.totale),incassato:numero(d.incassato),residuo:numero(d.residuo)}))};
}
export async function caricaImportiFinanziari<T extends {id:string}>(
  companyId: string,
  rows: T[],
  signal?: AbortSignal,
  importiGiaLetti?: ReadonlyMap<string, ImportiFinanziari>,
): Promise<Array<T & ImportiFinanziari>> {
  signal?.throwIfAborted();
  const map=new Map<string,ImportiFinanziari>();
  const ids = [...new Set(rows.map(r => r.id))].filter(id => {
    const letti = importiGiaLetti?.get(id);
    if (!letti) return true;
    // Si riusano solo i campi della RPC. Le altre colonne sono quelle appena
    // lette nella pagina, anche se la riga del riepilogo ne contiene altre.
    const { order_type, valorizzazione, crediti_misura, incasso_unita_lordo, coperto_unita_netto, permuta_unita_netto, incasso_senza_rata, non_esigibile } = letti;
    map.set(id, { order_type, valorizzazione, crediti_misura, incasso_unita_lordo, coperto_unita_netto, permuta_unita_netto, incasso_senza_rata, non_esigibile });
    return false;
  });
  for(let offset=0;offset<ids.length;offset+=200) {
    const batch=ids.slice(offset,offset+200);
    const label='Lettura incassi e crediti';
    const leggi=(funzione:string)=>{
      const query=supabase.rpc(funzione as never,{p_company_id:companyId,p_ids:batch} as never);
      return signal
        ? withAbortableClientTimeout(readSignal => query.abortSignal(readSignal),label,12000,signal)
        : withClientTimeout(query,label,12000);
    };
    const [{data,error},senzaRata]=await Promise.all([leggi('commesse_importi_finanziari'),leggi('commesse_incassi_senza_rata')]);
    if(error||senzaRata.error) throw new Error('Incassi e crediti non disponibili. Aggiorna la pagina o riprova.');
    if(!Array.isArray(data)||!Array.isArray(senzaRata.data)) throw new Error('Risposta degli incassi non valida.');
    const fuori=new Map((senzaRata.data as Array<{id:string;incassato:unknown;non_esigibile:unknown}>).map(r=>[r.id,r]));
    for(const item of data as Array<{id:string} & ImportiFinanziari>) {
      map.set(item.id,{...item,crediti_misura:leggiCreditiMisura(item.crediti_misura),
        incasso_unita_lordo:item.incasso_unita_lordo==null?null:numero(item.incasso_unita_lordo),
        coperto_unita_netto:item.coperto_unita_netto==null?null:numero(item.coperto_unita_netto),
        permuta_unita_netto:item.permuta_unita_netto==null?null:numero(item.permuta_unita_netto),
        ...(fuori.has(item.id)?{incasso_senza_rata:numero(fuori.get(item.id)!.incassato),non_esigibile:numero(fuori.get(item.id)!.non_esigibile)}:{})});
    }
    if(batch.some(id=>!map.has(id))) throw new Error('Una commessa non è più disponibile. Aggiorna l’elenco.');
  }
  return rows.map(row=>({...row,...map.get(row.id)}));
}
