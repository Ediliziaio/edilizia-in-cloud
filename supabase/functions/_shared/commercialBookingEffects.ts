import {sincronizzaCalendariEsterni,esc} from './appuntamentiPubblici.ts';
import {sendEmailUnified} from './sendEmailUnified.ts';
import {decrypt,getEncryptionKey} from './encryption.ts';
import {bookingOrigin} from './commercialBookingPolicy.ts';
import {opzioniMittenteCalendario} from './mittenteCalendario.ts';
/** Adapter only: providers, credentials, billing and message delivery stay in existing engines. */
export async function dispatchCommercialBookingEffects(db:any,limit=10){
 const lease=crypto.randomUUID();const claimed=await db.rpc('commercial_booking_effect_claim',{p_token:lease,p_limit:limit});if(claimed.error)throw new Error('Outbox non disponibile');
 const counts={done:0,paused:0,pending:0,unknown:0,cancelled:0};
 for(const job of claimed.data??[]){let outcome:keyof typeof counts='pending';let reason:string|undefined;let emailAttempted=false;
  try{
   const check=await db.rpc('commercial_booking_effect_validate',{p_id:job.id,p_token:lease});
   if(check.error){
    if(!['PT409','40001'].includes(check.error.code))throw new Error('Fence non disponibile');
    outcome='pending';reason='Calendar synchronization pending';
   }else if(!check.data){outcome='paused';reason='Scope or version changed';}else{
   const {appointment:a,calendar:c,token_ciphertext:encrypted}=check.data;
   if(job.kind==='calendar_sync'){
    if(a.booking_pending_assignment){outcome='paused';reason='Awaiting explicit assignment';}
    else{await sincronizzaCalendariEsterni({azione:job.payload.action??'push-event',appointmentId:a.id,companyId:a.company_id,userId:a.assigned_to,strict:true,commercialEffectId:job.id,commercialEffectLease:lease},db);outcome='done';}
   }else{
    let to=a.booking_email;
    if(job.kind==='owner_notification'){const owner=await db.auth.admin.getUserById(c.created_by);if(owner.error)throw new Error('Destinatario non disponibile');to=owner.data?.user?.email;}
    if(!to){outcome='done';}else{
     // Exact booking version/lease is revalidated by sendEmailUnified immediately before provider use.
     const token=await decrypt(encrypted,getEncryptionKey());const link=`${bookingOrigin()}/appuntamento/${token}`;
     const when=`${a.appointment_date} ${String(a.appointment_time).slice(0,5)} (${c.timezone})`;
     const cancelled=job.payload?.action==='annullato';const pending=a.booking_pending_assignment;
     const title=cancelled?'Appuntamento annullato':pending?'Richiesta di appuntamento ricevuta':job.kind.startsWith('reminder_')?'Promemoria appuntamento':job.payload?.action==='spostato'?'Appuntamento riprogrammato':'Appuntamento confermato';
     const html=`<p>${esc(title)}: ${esc(c.booking_settings?.branding?.title??c.name)}</p><p>${esc(when)}</p>${a.meeting_url&&!pending?`<p><a href="${esc(a.meeting_url)}">Collegamento appuntamento</a></p>`:''}<p><a href="${esc(link)}">Gestisci appuntamento</a></p>`;
     const sender=await opzioniMittenteCalendario(db,c,null,job.kind!=='owner_notification');
     // Preparation failures cannot have delivered an email. Once the send
     // engine is invoked, an exception must retain the uncertain outcome.
     emailAttempted=true;
     const result=await sendEmailUnified({companyId:a.company_id,stream:'transactional',to,subject:title,html,templateName:'commercial_booking_'+job.kind,adminClient:db,idempotencyKey:'commercial-booking:'+job.id,commercialEffectId:job.id,commercialEffectLease:lease,...sender} as any);
     if(!result.ok){outcome=(result.status??500)>=500?'unknown':'paused';reason='Delivery not confirmed';}else outcome='done';
    }
   }
  }}catch{outcome=job.kind==='calendar_sync'||!emailAttempted?'pending':'unknown';reason='Effect not completed';}
  const finish=await db.rpc('commercial_booking_effect_finish',{p_id:job.id,p_token:lease,p_outcome:outcome,p_error:reason??null});if(finish.error||finish.data!==true)throw new Error('Lease outbox scaduta');counts[outcome]++;
 }
 return counts;
}
