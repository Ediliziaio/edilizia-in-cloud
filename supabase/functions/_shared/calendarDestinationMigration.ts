/** Old destinations receive deletion only. New appointment details are constructed solely for the current target. */
export async function migrateCalendarDestination(steps:{verify:()=>Promise<void>;remove:()=>Promise<Response>;create:()=>Promise<Response>}):Promise<Response>{
 await steps.verify();const removed=await steps.remove();if(!removed.ok)return removed;
 await steps.verify();return steps.create();
}
export function calendarDestinationChanged(previous:{userId?:string|null;calendarId?:string|null},current:{userId?:string|null;calendarId?:string|null}){return previous.userId!==current.userId||String(previous.calendarId??'').replace(/\/$/,'')!==String(current.calendarId??'').replace(/\/$/,'');}
export async function appointmentCalendarTimezone(db:any,apt:any,companyId:string){if(!apt.calendar_id)return 'Europe/Rome';const r=await db.from('marketing_calendars').select('timezone').eq('id',apt.calendar_id).eq('company_id',companyId).maybeSingle();if(r.error||!r.data)throw new Error('Fuso calendario non verificabile');return r.data.timezone??'Europe/Rome';}
export async function explicitBookingProvider(db:any,apt:any,companyId:string){
 // The pool may have a reserved member; its configured external destination is authoritative.
 const {bookingCalendarDestination}=await import('./bookingCalendarDestination.ts');const routed=await bookingCalendarDestination(db,apt,companyId);if(!routed.calendar_id)return null;
 const r=await db.from('marketing_calendars').select('external_provider,external_connection_id,external_calendar_id').eq('id',routed.calendar_id).eq('company_id',companyId).maybeSingle();if(r.error)throw new Error('Destinazione calendario non verificabile');return r.data?.external_connection_id&&r.data?.external_calendar_id?r.data.external_provider:null;
}
export async function calendarMirrorRequestId(parts:string[]){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parts)));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
