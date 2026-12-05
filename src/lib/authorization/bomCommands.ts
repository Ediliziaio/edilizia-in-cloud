import type {EsitoConferma} from '@/lib/api/surveys';
import {supabase} from '@/integrations/supabase/client';
import {AuthorizationSnapshotError} from '@/lib/authorization/snapshotError';
import {isPlainRecord} from '../../../shared/authorization/snapshot';
export async function bomCommand(kind:'phase'|'item'|'decomposition',target:string,action:'invia_validazione'|'valida'|'rimanda'|'aggiorna'|'approva',version:string|null,payload:Record<string,unknown>={}){
 const client=supabase as unknown as{rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
 const{data,error}=await client.rpc('authorization_bom_command',{_kind:kind,_target:target,_action:action,_version:version,_payload:payload});
 if(error)throw error;
 if(!isPlainRecord(data)||data.id!==target)throw Error('Comando sui materiali non confermato.');
 return data;
}

export async function bomDecompositions(companyId:string):Promise<Record<string,unknown>[]>{
 const client=supabase as unknown as{rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown;status?:number}>};
 const{data,error,status}=await client.rpc('authorization_bom_decompositions',{_company:companyId});
 if(error){
  if(isPlainRecord(error)&&typeof error.message==='string')throw new AuthorizationSnapshotError({message:error.message,...(typeof error.code==='string'?{code:error.code}:{})},status??0);
  throw error;
 }
 if(!Array.isArray(data)||data.some(row=>!isPlainRecord(row)||typeof row.id!=='string'||!Array.isArray(row.componenti)))throw Error('Libreria materiali non confermata.');
 return data as Record<string,unknown>[];
}

export async function bomConfirmMeasurements(orderId:string,rows:Array<{id:string;version:string|null}>):Promise<EsitoConferma>{
 const client=supabase as unknown as{rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
 const{data,error}=await client.rpc('authorization_bom_confirm_measurements',{_order:orderId,_rows:rows});
 if(error)throw error;
 if(!isPlainRecord(data)||typeof data.confermate!=='number'||typeof data.gia_confermate!=='number'||typeof data.saltate!=='number'||!Array.isArray(data.scarti))throw Error('Conferma misure non ricevuta.');
 return data as unknown as EsitoConferma;
}
