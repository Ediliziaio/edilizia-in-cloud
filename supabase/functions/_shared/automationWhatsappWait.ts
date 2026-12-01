/** New provider-specific waits are never satisfied by legacy or cross-number events. */
export function matchesCompanyWhatsappWait(context:Record<string,unknown>,event:{trigger_event:string;created_at?:string;payload?:Record<string,unknown>}) {
 const expected=String(context.waiting_for??context.await_event??'');
 const provider=expected==='company_whatsapp_locale_message_received'?'openwa':expected==='company_whatsapp_meta_message_received'?'meta':null;
 if(!provider)return true; // Existing event contracts retain their previous behavior.
 if(event.payload?.redacted===true || event.trigger_event!==expected || event.payload?.provider!==provider)return false;
 if(provider==='openwa' && (!context.await_session_id || context.await_session_id!==event.payload?.session_id))return false;
 if(provider==='meta' && context.await_session_id && context.await_session_id!==(event.payload?.wa_number_id??event.payload?.session_id))return false;
 const start=Date.parse(String(context.wait_started_at??'')),at=Date.parse(String(event.created_at??''));
 return Number.isFinite(start)&&Number.isFinite(at)&&at>=start;
}
