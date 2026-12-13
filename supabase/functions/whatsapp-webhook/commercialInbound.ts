import {resolveCommercialInboundMessage,commercialMessageColumns} from '../_shared/commercialMessaging.ts';
import type {InboundContext} from './types.ts';
import {wantsStop} from "../../../shared/whatsapp/customerCare.ts";
import {isStopMessage} from './handlers/_contact.ts';
import {WhatsAppReservationError} from './reservationError.ts';
/** Returns true when the private/unresolved channel is fully handled, before any legacy AI/contact side effects. */
export async function handleCommercialMetaInbound(db:any,ctx:InboundContext):Promise<boolean>{
 let channel;try{channel=await resolveCommercialInboundMessage(db,{companyId:ctx.waNumber.company_id,channel:'whatsapp',from:ctx.senderPhone,to:ctx.waNumber.numero??ctx.phoneNumberId,replyProviderId:ctx.msg.context?.id});}catch{throw new WhatsAppReservationError('commercial_channel_unavailable');}
 if(!channel.quarantined&&!channel.scope&&!channel.replyToId)return false;
 const existing=ctx.msg.id?await db.from('whatsapp_messages').select('id').eq('company_id',ctx.waNumber.company_id).eq('wa_message_id',ctx.msg.id).maybeSingle():{data:null,error:null};if(existing.error)throw new WhatsAppReservationError('commercial_dedupe_unavailable');if(existing.data){await deliverCommercialInboundEvent(db,ctx,channel,existing.data.id);return true;}
 const row={company_id:ctx.waNumber.company_id,wa_number_id:ctx.waNumber.id,wa_message_id:ctx.msg.id??crypto.randomUUID(),direction:'inbound',from_phone:ctx.senderPhone,to_phone:ctx.waNumber.numero??ctx.phoneNumberId,message_type:ctx.extracted.messageType,content_text:ctx.extracted.content,media_url:ctx.extracted.mediaId?`wa-media://${ctx.extracted.mediaId}`:null,metadata:ctx.extracted.metadata,processing_status:'processed',contact_id:channel.contactId,commercial_unresolved:channel.quarantined,commercial_reply_to_id:channel.replyToId,...commercialMessageColumns(channel.scope)};
 const stored=await db.from('whatsapp_messages').insert(row).select('id').single();if(stored.error||!stored.data)throw new WhatsAppReservationError('commercial_message_store_unavailable');
 await deliverCommercialInboundEvent(db,ctx,channel,stored.data.id);
 return true;
}
async function deliverCommercialInboundEvent(db:any,ctx:InboundContext,channel:Awaited<ReturnType<typeof resolveCommercialInboundMessage>>,messageId:string){
 const careStop=ctx.waNumber.purpose==='assistenza' && (isStopMessage(ctx.extracted.content)||wantsStop(ctx.extracted.content??''));
 if(careStop){
  const block=await db.rpc('wa_care_consent',{p_company:ctx.waNumber.company_id,p_phone:ctx.senderPhone,p_stop:true});
  if(block.error)throw new WhatsAppReservationError('care_optout_unavailable');
 }
 if(isStopMessage(ctx.extracted.content)||careStop){const stop=await db.rpc('commercial_message_optout',{p_company_id:ctx.waNumber.company_id,p_phone:ctx.senderPhone});if(stop.error)throw new WhatsAppReservationError('commercial_optout_unavailable');return;}
 if(!channel.quarantined&&channel.contactId){const event=await db.from('automation_trigger_events').upsert({id:messageId,company_id:ctx.waNumber.company_id,trigger_event:'whatsapp_message_received',entity_id:channel.contactId,entity_type:'contact',...commercialMessageColumns(channel.scope),payload:{provider:'meta',channel:'whatsapp',message_id:messageId,wa_message_id:ctx.msg.id,wa_number_id:ctx.waNumber.id,message:ctx.extracted.content,legacy_events:['whatsapp_received','customer_replied']}},{onConflict:'id',ignoreDuplicates:true});if(event.error)throw new WhatsAppReservationError('commercial_event_store_unavailable');}
}
