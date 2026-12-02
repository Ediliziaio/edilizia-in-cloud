import {assertCommercialRenderFence} from './commercialAutomation.ts';
type Db={rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:any;error:any}>};
type Message={from:string;to:string[];cc?:string[];subject:string;html:string;replyTo?:string;headers?:Record<string,string>;attachments?:{filename:string;content:string;type:string}[];stream:'marketing'|'transactional';domain?:string};
type Dependencies={price:()=>Promise<number>;charge:(cost:number,metadata:Record<string,unknown>)=>Promise<unknown>;refund:(cost:number,metadata:Record<string,unknown>)=>Promise<unknown>;send:(message:Omit<Message,'stream'|'domain'>,options:{stream:'marketing'|'transactional';domain?:string;idempotencyKey:string;beforeAttempt:()=>Promise<void>})=>Promise<{ok:boolean;status:number;providerMessageId?:string;providerUsed?:string}>};
type DeliveryResult={success:boolean;manualReviewRequired?:boolean;output?:{action:string;outbox_id?:string;alreadySent?:boolean;held?:boolean;requires_review?:boolean;provider?:string;status?:number};error?:string};
const held=(id?:string):DeliveryResult=>({success:false,manualReviewRequired:true,output:{action:'send_email',outbox_id:id,held:true,requires_review:true},error:'Consegna email non confermata: verifica l’invio esistente prima di riprovare'});
/** One durable queue receipt and one lease per provider attempt. No raw caller
 * actor, scope, or old content is trusted; SQL releases the stored snapshot only
 * after the captured principal/permissions/definition proof matches again. */
export async function executeCommercialPlatformEmail(db:Db,input:{companyId:string;queueId:string;renderFence:unknown;message:Message},deps:Dependencies):Promise<DeliveryResult>{
 const args={p_company_id:input.companyId,p_queue_id:input.queueId};
 const receipt=await db.rpc('commercial_automation_email_outbox',{...args,p_input:{delivery_channel:'platform',commercial_render_fence:input.renderFence,to_emails:input.message.to,cc_emails:input.message.cc??[],subject:input.message.subject,body_html:input.message.html,attachments:input.message.attachments??[],platform_message:input.message}});
 if(receipt.error||!receipt.data?.id)throw new Error('Coda email non disponibile');
 const ob=receipt.data;if(ob.status==='sent')return{success:true,output:{action:'send_email',outbox_id:ob.id,alreadySent:true}};
 if(ob.commercial_delivery_unknown!==false||!['queued','draft','failed'].includes(ob.status))return held(ob.id);
 const claim=await db.rpc('commercial_automation_email_claim',{...args,p_render_fence:input.renderFence});
 if(claim.error||!claim.data)throw new Error('Presa in carico email non disponibile');
 const leased=claim.data;if(leased.status==='sent')return{success:true,output:{action:'send_email',outbox_id:ob.id,alreadySent:true}};
 if(leased.claimed!==true||leased.id!==ob.id||typeof leased.attempt_id!=='string')return held(ob.id);
 let charged=0,attempted=false;
 const finish=async(outcome:'sent'|'failed'|'unknown',providerId:string|null,error:string|null)=>{const done=await db.rpc('commercial_automation_email_finish',{...args,p_outbox_id:ob.id,p_outcome:outcome,p_provider_id:providerId,p_error:error,p_attempt_id:leased.attempt_id});if(done.error||!done.data)throw new Error('Esito email non confermato');return done.data;};
 try{
  const saved=leased.platform_message as Message;
  if(!saved||typeof saved.from!=='string'||!Array.isArray(saved.to)||!saved.to.length||saved.to.some((to:unknown)=>typeof to!=='string')||typeof saved.subject!=='string'||typeof saved.html!=='string'||!['marketing','transactional'].includes(saved.stream)||saved.attachments?.length)throw new Error('Contenuto email non disponibile');
  const {stream,domain,...message}=saved;
  if(stream==='marketing'){const cost=await deps.price();if(!Number.isFinite(cost)||cost<0)throw new Error('Prezzo email non disponibile');await deps.charge(cost,{outbox_id:ob.id,attempt_id:leased.attempt_id,commercial_source_queue_id:input.queueId});charged=cost;}
  // Mark attempted only after the final authorization check. The provider also
  // invokes the callback before its actual HTTP attempt; its idempotency key
  // disables unprovable provider failover and unsafe native network retries.
  const preflight=async()=>{await assertCommercialRenderFence(db,input.companyId,input.queueId,input.renderFence);const check=await db.rpc('commercial_automation_email_preflight',{...args,p_outbox_id:ob.id,p_attempt_id:leased.attempt_id,p_render_fence:input.renderFence});if(check.error||check.data!==true)throw new Error('Invio email revocato o in pausa');};
  await preflight();
  const result=await deps.send(message,{stream,domain,idempotencyKey:'commercial-automation-email:'+ob.id,beforeAttempt:async()=>{await preflight();attempted=true;}});
  if(result.ok){await finish('sent',result.providerMessageId??null,null);return{success:true,output:{action:'send_email',outbox_id:ob.id,provider:result.providerUsed,status:result.status}};}
  const rejected=result.status>=400&&result.status<500&&![408,409,425].includes(result.status);
  if(!rejected){await finish('unknown',null,'Provider outcome uncertain');return held(ob.id);}
  await finish('failed',null,'Provider returned '+result.status);
  if(charged>0)await deps.refund(charged,{outbox_id:ob.id,attempt_id:leased.attempt_id,commercial_source_queue_id:input.queueId});
  return{success:false,output:{action:'send_email',outbox_id:ob.id,status:result.status},error:'Provider returned '+result.status};
 }catch(error){
  let persisted;try{persisted=await finish(attempted?'unknown':'failed',null,attempted?'Provider outcome uncertain':'Email preparation failed');}catch{return held(ob.id);}
  if(persisted.status==='sent')return {success:true,output:{action:'send_email',outbox_id:ob.id,alreadySent:true}};
  if(attempted)return held(ob.id);
  if(charged>0)await deps.refund(charged,{outbox_id:ob.id,attempt_id:leased.attempt_id,commercial_source_queue_id:input.queueId});
  return{success:false,error:error instanceof Error?error.message:'Preparazione email non riuscita'};
 }
}
