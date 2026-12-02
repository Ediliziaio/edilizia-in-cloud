/** A provider rejection is definite; losing a POST response is not a rejection. */
export class CommercialSmsProviderRejected extends Error {}
type Db={rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>};
type Input={companyId:string;queueId:string;renderFence:unknown;to:string;bodyHash:string;providerBody:Record<string,unknown>};
type Receipt={restricted:boolean;operation_id?:string;status?:string;claim_token?:string|null;provider_id?:string|null};
export type CommercialSmsResult={kind:'sent';providerId:string|null;response:unknown;duplicate:boolean;restricted:boolean}|{kind:'held'|'rejected';operationId:string;error:string};
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function providerId(response:unknown):string|null{if(!response||typeof response!=='object')return null;const data=(response as {data?:unknown}).data;const id=data&&typeof data==='object'?(data as {id?:unknown}).id:null;return typeof id==='string'&&id.trim()?id:null;}
function receipt(value:unknown):Receipt{if(!value||typeof value!=='object'||typeof(value as Receipt).restricted!=='boolean')throw new Error('SMS delivery authorization unavailable');const r=value as Receipt;if(r.restricted&&(!r.operation_id||!uuid.test(r.operation_id)||!['sent','processing','failed','unknown'].includes(r.status??'')))throw new Error('SMS delivery receipt invalid');return r;}
export async function commercialSmsBodyHash(value:unknown):Promise<string>{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
/** Only a persisted source queue owns this operation. The captured fence must
 * predate rendering; a fresh fence invented at send time is never substituted. */
export async function runCommercialSmsOperation(db:Db,input:Input,beforeSend:()=>Promise<unknown>,send:(restricted:boolean)=>Promise<unknown>):Promise<CommercialSmsResult>{
 const claimed=await db.rpc('commercial_sms_claim',{p_company_id:input.companyId,p_queue_id:input.queueId,p_render_fence:input.renderFence,p_to:input.to,p_body_hash:input.bodyHash});
 if(claimed.error)throw new Error('SMS source denied or rendered payload changed');const operation=receipt(claimed.data);
 if(!operation.restricted){await beforeSend();const response=await send(false);return{kind:'sent',providerId:providerId(response),response,duplicate:false,restricted:false};}
 const id=operation.operation_id!;
 if(operation.status==='sent')return{kind:'sent',providerId:operation.provider_id??null,response:null,duplicate:true,restricted:true};
 if(operation.status!=='processing'||!operation.claim_token)return{kind:'held',operationId:id,error:'Consegna SMS da verificare prima di un nuovo tentativo'};
 const token=operation.claim_token;if(!uuid.test(token))throw new Error('SMS claim invalid');
 const finish=async(outcome:'sent'|'failed'|'unknown',idProvider:string|null,error:string|null)=>{
  const r=await db.rpc('commercial_sms_finish',{p_company_id:input.companyId,p_operation_id:id,p_token:token,p_outcome:outcome,p_provider_id:idProvider,p_error:error});if(r.error)throw new Error('SMS receipt could not be persisted');return receipt(r.data);
 };
 let started=false;
 try{
  const prepared=await db.rpc('commercial_sms_prepare_log',{p_company_id:input.companyId,p_operation_id:id,p_token:token,p_provider_body:JSON.stringify(input.providerBody)});
  if(prepared.error||prepared.data!==true)throw new Error('SMS conversation could not be persisted before sending');
  const checked=await db.rpc('commercial_sms_preflight',{p_company_id:input.companyId,p_operation_id:id,p_token:token,p_render_fence:input.renderFence,p_to:input.to,p_body_hash:input.bodyHash});
  if(checked.error||checked.data!==true)throw new Error('SMS source revoked before provider attempt');
  await beforeSend();started=true;const response=await send(true);const actualId=providerId(response);
  if(!actualId)throw new Error('SMS provider response has no durable receipt');
  await finish('sent',actualId,null);return{kind:'sent',providerId:actualId,response,duplicate:false,restricted:true};
 }catch(error){
  if(!started){await finish('failed',null,'authorization_changed_before_post').catch(()=>{});throw error;}
  const certain=error instanceof CommercialSmsProviderRejected;
  try{const state=await finish(certain?'failed':'unknown',null,certain?'provider_rejected':'provider_outcome_unknown');if(state.status==='sent')return{kind:'sent',providerId:state.provider_id??null,response:null,duplicate:false,restricted:true};}
  catch{return{kind:'held',operationId:id,error:'Ricevuta SMS non confermata: verifica amministrativa necessaria'};}
  return{kind:certain?'rejected':'held',operationId:id,error:certain?'Il provider ha rifiutato il messaggio SMS':'Esito SMS incerto: verifica amministrativa necessaria'};
 }
}
