import {assertCommercialRenderFence} from './commercialAutomation.ts';
import type {CommercialScope} from './commercialAutomation.ts';
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export class CommercialMessageDenied extends Error {constructor(){super('Canale commerciale non autorizzato o da classificare');}}
function scope(value:any):CommercialScope|null{if(value==null)return null;if(typeof value!=='object'||Array.isArray(value))throw new CommercialMessageDenied();for(const k of ['pipeline_id','calendar_id','opportunity_id'])if(value[k]!=null&&(typeof value[k]!=='string'||!uuid.test(value[k])))throw new CommercialMessageDenied();if(!value.pipeline_id&&!value.calendar_id&&!value.opportunity_id)throw new CommercialMessageDenied();return {pipeline_id:value.pipeline_id??null,calendar_id:value.calendar_id??null,opportunity_id:value.opportunity_id??null};}
export function commercialMessageColumns(s:CommercialScope|null){return s?{commercial_pipeline_id:s.pipeline_id,commercial_calendar_id:s.calendar_id,commercial_opportunity_id:s.opportunity_id}:{};}
export async function assertCommercialMessageSend(db:any,input:{companyId:string;channel:'sms'|'whatsapp';queueId?:unknown;replyToId?:unknown;contactId?:unknown;to:string;actorId?:string|null;internal:boolean;opportunityId?:unknown;calendarId?:unknown;renderFence?:unknown}){
 for(const value of [input.queueId,input.replyToId,input.contactId,input.opportunityId,input.calendarId])if(value!=null&&(typeof value!=='string'||!uuid.test(value)))throw new CommercialMessageDenied();if(input.queueId&&!input.internal)throw new CommercialMessageDenied();
 if(input.queueId)await assertCommercialRenderFence(db,input.companyId,String(input.queueId),input.renderFence);
 const manual=!!(input.opportunityId||input.calendarId);if(manual&&(input.internal||!input.actorId||input.queueId||input.replyToId))throw new CommercialMessageDenied();
 const {data,error}=manual?await db.rpc('commercial_message_manual_context',{p_company_id:input.companyId,p_channel:input.channel,p_opportunity_id:input.opportunityId??null,p_calendar_id:input.calendarId??null,p_contact_id:input.contactId??null,p_to:input.to,p_actor_id:input.actorId}):await db.rpc('commercial_message_send_context',{p_company_id:input.companyId,p_channel:input.channel,p_queue_id:input.queueId??null,p_reply_to_id:input.replyToId??null,p_contact_id:input.contactId??null,p_to:input.to,p_actor_id:input.actorId??null});if(error||data?.allowed!==true)throw new CommercialMessageDenied();return {scope:scope(data.scope),contactId:data.contact_id??null};
}
export async function resolveCommercialInboundMessage(db:any,input:{companyId:string;channel:'sms'|'whatsapp';from:string;to:string;replyProviderId?:string|null}){
 const {data,error}=await db.rpc('commercial_inbound_message_context',{p_company_id:input.companyId,p_channel:input.channel,p_from:input.from,p_to:input.to,p_reply_provider_id:input.replyProviderId??null});if(error||!data||typeof data.quarantined!=='boolean')throw new Error('Canale risposta non verificabile');if(data.reply_to_id!=null&&!uuid.test(data.reply_to_id)||data.contact_id!=null&&!uuid.test(data.contact_id))throw new Error('Fonte risposta non valida');return {quarantined:data.quarantined,scope:scope(data.scope),contactId:data.contact_id??null,replyToId:data.reply_to_id??null};
}

export function commercialManualMessageColumns(input:{opportunityId?:unknown;calendarId?:unknown;actorId?:string|null}){return input.opportunityId||input.calendarId?{commercial_actor_id:input.actorId,commercial_manual_opportunity_id:input.opportunityId??null,commercial_manual_calendar_id:input.calendarId??null}:{};}

/** Call only after assertCommercialMessageSend verified the actual persisted queue. */
export function commercialWhatsAppOperationKey(queueId:unknown,manualKey?:string):string|undefined{
 if(queueId==null)return manualKey;
 if(typeof queueId!=='string'||!uuid.test(queueId))throw new CommercialMessageDenied();
 return 'commercial-automation:'+queueId;
}
