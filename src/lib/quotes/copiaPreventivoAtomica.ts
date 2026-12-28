import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { SchedaNonAllegata } from './allegatiPreventivo';

export type TipoCopiaPreventivo = 'classico'|'computo'|'ristrutturazione'|'bagni'|'tetti'|'climatizzazione'|'elettrico'|'termoidraulico'|'pavimenti'|'piscine'|'fv'|'sr';
export interface RichiestaCopiaAtomica {
 companyId:string;tipo:TipoCopiaPreventivo;sourceId:string;requestId?:string;
 opzioni?:{comeRevisione?:boolean;conAnalisiCosti?:boolean;mantieniCliente?:boolean;conAllegati?:boolean};
 /** La copia è la versione dopo della stessa serie: il legame lo scrive il database insieme alla copia. */
 nuovaVersione?:boolean;
}
export interface CopiaAtomica {id:string;numero:string|null;righe:number;nonAllegate:SchedaNonAllegata[];riusata:boolean}
const pending=new Map<string,Promise<CopiaAtomica>>();
const nonces=new Map<string,string>();
const storageKey=(key:string)=>`eic:preventivo-copy-request:v1:${key}`;
function nonceFor(key:string,explicit?:string){
 if(explicit)return explicit;
 let nonce=nonces.get(key);
 try{nonce??=localStorage.getItem(storageKey(key))??undefined;}catch{/* Storage unavailable: in-memory retries still share the operation. */}
 if(nonce&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(nonce))nonce=undefined;
 nonce??=crypto.randomUUID();nonces.set(key,nonce);
 try{localStorage.setItem(storageKey(key),nonce);}catch{/* No source/customer payload is persisted. */}
 return nonce;
}
function completed(key:string,nonce:string){
 if(nonces.get(key)===nonce)nonces.delete(key);
 try{if(localStorage.getItem(storageKey(key))===nonce)localStorage.removeItem(storageKey(key));}catch{/* Storage is optional. */}
}
/** Server owns the transaction. An uncertain error retains the same nonce for retry;
 * success ends the intent, so a later deliberate copy creates another document.
 * Cross-device replay requires carrying the same explicit requestId, not a new random intent. */
export async function copiaPreventivoAtomica(input:RichiestaCopiaAtomica):Promise<CopiaAtomica>{
 const {data:session,error:authError}=await supabase.auth.getUser();
 if(authError||!session?.user?.id)throw new Error('Sessione scaduta: accedi di nuovo.');
 const opzioni={comeRevisione:!!input.opzioni?.comeRevisione,conAnalisiCosti:!!input.opzioni?.conAnalisiCosti,mantieniCliente:input.opzioni?.mantieniCliente??input.tipo==='classico',conAllegati:input.opzioni?.conAllegati??input.tipo==='classico'};
 const key=JSON.stringify([input.companyId,session.user.id,input.tipo,input.sourceId,opzioni,input.requestId??null,...(input.nuovaVersione?['versione']:[])]);
 const current=pending.get(key);if(current)return current;
 const nonce=nonceFor(key,input.requestId);
 const task=(async()=>{
  const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,args:Record<string,Json>)=>PromiseLike<{data:unknown;error:{message?:string;code?:string}|null}>;
  const {data,error}=await rpc(input.nuovaVersione?'nuova_versione_preventivo':'duplica_preventivo_atomic',{p_company_id:input.companyId,p_tipo:input.tipo,p_source_id:input.sourceId,p_request_id:nonce,p_opzioni:opzioni});
  if(error)throw new Error(error.message||'Duplicazione non riuscita. Riprova la stessa operazione.');
  if(!data||typeof data!=='object'||!('id'in data)||typeof data.id!=='string'||!('nonAllegate'in data)||!Array.isArray(data.nonAllegate)||!('riusata'in data)||typeof data.riusata!=='boolean'||!('righe'in data)||typeof data.righe!=='number'||!Number.isSafeInteger(data.righe)||data.righe<0)throw new Error('Risposta della duplicazione non valida. Riprova la stessa operazione.');
  completed(key,nonce);
  return data as CopiaAtomica;
 })();
 pending.set(key,task);
 try{return await task;}finally{if(pending.get(key)===task)pending.delete(key);}
}
