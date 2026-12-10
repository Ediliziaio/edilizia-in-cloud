import {assertCommercialProviderWrite} from './commercialProviderGuard.ts';
import {bookingCalendarDestination} from './bookingCalendarDestination.ts';
import {appointmentCalendarTimezone,calendarDestinationChanged,calendarMirrorRequestId} from './calendarDestinationMigration.ts';
export async function syncOutlookBooking(db:any,input:{action:string;appointmentId:string;companyId:string;commercialEffectId?:string;commercialEffectLease?:string},token:(id:string)=>Promise<string>,send:typeof fetch=fetch){
 const verify=()=>assertCommercialProviderWrite(db,{companyId:input.companyId,appointmentId:input.appointmentId,effectId:input.commercialEffectId,effectLease:input.commercialEffectLease,action:input.action});await verify();
 const {data:apt,error}=await db.from('appointments').select('*').eq('id',input.appointmentId).eq('company_id',input.companyId).maybeSingle();if(error)throw error;if(!apt)return{status:404,body:{error:'Appuntamento non disponibile'}};
 const mapped=await db.from('appointment_outlook_links').select('*').eq('appointment_id',apt.id).eq('company_id',input.companyId).maybeSingle();if(mapped.error)throw mapped.error;let link=mapped.data;
 if(input.action==='delete-event'&&!link)return{status:200,body:{ok:true}};
 const routed=await bookingCalendarDestination(db,apt,input.companyId);
 const calResult=routed.calendar_id?await db.from('marketing_calendars').select('owner_id,external_provider,external_connection_id,external_calendar_id').eq('id',routed.calendar_id).eq('company_id',input.companyId).maybeSingle():{data:null,error:null};if(calResult.error)throw calResult.error;const cal=calResult.data;
 const explicitOther=cal?.external_connection_id&&cal?.external_calendar_id&&cal.external_provider!=='outlook';
 let conn:any,calendarId:string|undefined;
 if(input.action!=='delete-event'&&!explicitOther){let query=db.from('outlook_calendar_connections').select('id,company_id,user_id,primary_calendar_id').eq('company_id',input.companyId).eq('status','active');query=cal?.external_provider==='outlook'&&cal.external_connection_id?query.eq('id',cal.external_connection_id):query.eq('user_id',routed.assigned_to??cal?.owner_id);const desired=await query.maybeSingle();if(desired.error)throw desired.error;conn=desired.data;calendarId=(cal?.external_provider==='outlook'?cal.external_calendar_id:null)??conn?.primary_calendar_id;if(!conn||!calendarId)return{status:404,body:{error:'Outlook Calendar non collegato'}};if(conn.company_id!==input.companyId)throw Error('Connessione di un’altra azienda');}
 const changed=link&&(explicitOther||input.action==='delete-event'||link.connection_id!==conn?.id||calendarDestinationChanged({userId:link.user_id,calendarId:link.calendar_id},{userId:conn?.user_id,calendarId}));
 if(changed){
  const old=await db.from('outlook_calendar_connections').select('id,company_id').eq('id',link.connection_id).eq('company_id',input.companyId).maybeSingle();if(old.error||!old.data)throw Error('Connessione precedente non verificabile');const oldToken=await token(old.data.id);const base=`https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(link.calendar_id)}`;
  await verify();const removed=await send(`${base}/events/${encodeURIComponent(link.event_id)}`,{method:'DELETE',headers:{Authorization:`Bearer ${oldToken}`},signal:AbortSignal.timeout(15000)});
  if(!removed.ok){if(removed.status!==404)return{status:502,body:{error:'Rimozione Outlook precedente non confermata'}};const accessible=await send(base,{headers:{Authorization:`Bearer ${oldToken}`},signal:AbortSignal.timeout(15000)});if(!accessible.ok)return{status:502,body:{error:'Calendario Outlook precedente non verificabile'}};}
  // Retain the old mapping through provider failure, and CAS-remove it only after deletion is confirmed.
  const erased=await db.from('appointment_outlook_links').delete().eq('appointment_id',apt.id).eq('company_id',input.companyId).eq('event_id',link.event_id).eq('connection_id',link.connection_id);if(erased.error)throw erased.error;link=null;
 }
 if(input.action==='delete-event'||explicitOther)return{status:200,body:{ok:true}};
 const base=`https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(calendarId!)}/events`;const zone=await appointmentCalendarTimezone(db,apt,input.companyId);
 const civil=(value:string)=>{const d=new Date(`${apt.appointment_date}T00:00:00Z`);const [h,m,sec]=value.split(':').map(Number);d.setUTCHours(h,m,sec||0);return d.toISOString().slice(0,19);};const start=civil(String(apt.appointment_time));
 const method=link?'PATCH':'POST';const event={subject:apt.title??'Appuntamento',body:{contentType:'Text',content:apt.description??''},start:{dateTime:start,timeZone:zone},end:{dateTime:apt.appointment_end_time?civil(String(apt.appointment_end_time)):new Date(Date.parse(start+'Z')+30*60000).toISOString().slice(0,19),timeZone:zone},...(method==='POST'?{transactionId:apt.booking_version?await calendarMirrorRequestId([apt.id,String(apt.booking_version),conn.id,calendarId!]):apt.id}:{})};
 const access=await token(conn.id);await verify();const response=await send(link?`${base}/${encodeURIComponent(link.event_id)}`:base,{method,headers:{Authorization:`Bearer ${access}`,'Content-Type':'application/json'},body:JSON.stringify(event),signal:AbortSignal.timeout(15000)});if(!response.ok)return{status:502,body:{error:`Outlook: HTTP ${response.status}`}};
 if(!link){const result=await response.json();if(typeof result.id!=='string')throw Error('Outlook non ha confermato l’evento');const q=await db.from('appointment_outlook_links').upsert({appointment_id:apt.id,company_id:input.companyId,connection_id:conn.id,user_id:conn.user_id,calendar_id:calendarId,event_id:result.id},{onConflict:'appointment_id'});if(q.error)throw q.error;}
 return{status:200,body:{ok:true}};
}
