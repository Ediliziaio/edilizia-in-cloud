import {getValidAccessToken} from './googleCalendarToken.ts';
import {calendarMidnight} from './calendarTime.ts';
type Db=any;
/** Server-only free/busy proof: no event titles and no client-supplied principals. */
export async function verifyCommercialBookingBusy(db:Db,cal:any,date:string,send:typeof fetch=fetch){
 const settings=cal.booking_settings;if(!settings||(settings.external_busy_policy??'strict')!=='strict')return;
 const sources:Array<{connection_id:string;calendar_id:string;user_id?:string}>=[];
 for(const source of settings.control_calendars??[])sources.push({connection_id:source.connection_id,calendar_id:source.calendar_id});
 const operators=await db.rpc('commercial_booking_operators',{p_calendar:cal.id});
 if(operators.error||!Array.isArray(operators.data))throw new Error('Operatori non verificabili');
 const ownerIds=new Set<string>(operators.data);
 let connections:any[]=[];
 if(ownerIds.size){const q=await db.from('google_calendar_connections').select('*').eq('company_id',cal.company_id).in('user_id',[...ownerIds]);if(q.error)throw new Error('Connessioni non verificabili');connections=q.data??[];}
 // Read calendars include personal conflict calendars; destination is separately configured.
 if(connections.length){const q=await db.from('google_calendar_settings').select('connection_id,primary_calendar_id,conflict_calendar_ids').eq('company_id',cal.company_id).in('connection_id',connections.map(x=>x.id));if(q.error)throw new Error('Calendari controllo non verificabili');for(const x of q.data??[])for(const id of [x.primary_calendar_id,...(x.conflict_calendar_ids??[])])if(id)sources.push({connection_id:x.connection_id,calendar_id:id,user_id:connections.find(c=>c.id===x.connection_id)?.user_id});}
 // Shared control calendars cannot certify an operator's personal availability.
 if(!ownerIds.size||[...ownerIds].some(owner=>!sources.some(source=>source.user_id===owner&&connections.some(connection=>connection.id===source.connection_id&&connection.status==='connected'))))throw new Error('Collega e configura i calendari Google personali di tutti gli operatori prima di usare il controllo rigoroso');
 if(cal.external_provider==='google'&&cal.external_connection_id&&cal.external_calendar_id)sources.push({connection_id:cal.external_connection_id,calendar_id:cal.external_calendar_id});
 const groups=new Map<string,Set<string>>();for(const x of sources){if(!groups.has(x.connection_id))groups.set(x.connection_id,new Set());groups.get(x.connection_id)!.add(x.calendar_id);}
 if(!groups.size)throw new Error('Configura un calendario esterno verificabile oppure scegli il controllo interno');
 if(sources.length>200)throw new Error('Troppi calendari da verificare');
 const tomorrow=new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10);const zone=cal.timezone??'Europe/Rome';
 const dayStart=calendarMidnight(date,zone),dayEnd=calendarMidnight(tomorrow,zone);if(!dayStart||!dayEnd)throw new Error('Data non valida');
 // The SQL conflict predicate expands each candidate by its pool/member buffers.
 // Fetch the same surrounding time range: an event wholly outside the civil day
 // can still overlap the buffer of its first or last appointment.
 const buffers=[cal];
 if(cal.calendar_type==='team'&&cal.team_calendar_ids?.length){
  const members=await db.from('marketing_calendars').select('buffer_before_min,buffer_after_min').eq('company_id',cal.company_id).in('id',cal.team_calendar_ids);
  if(members.error||!Array.isArray(members.data))throw new Error('Pause dei calendari non verificabili');
  buffers.push(...members.data);
 }
 const padding=(key:string)=>Math.max(0,...buffers.map(c=>{const value=Number(c[key]??0);if(!Number.isFinite(value)||value<0)throw new Error('Pause dei calendari non valide');return value;}));
 const timeMin=new Date(Date.parse(dayStart)-padding('buffer_before_min')*60000).toISOString();
 const timeMax=new Date(Date.parse(dayEnd)+padding('buffer_after_min')*60000).toISOString();
 const busy:Array<{start:string;end:string;user_id?:string}>=[];
 for(const [connectionId,set] of groups){let conn=connections.find(x=>x.id===connectionId);if(!conn){const q=await db.from('google_calendar_connections').select('*').eq('id',connectionId).eq('company_id',cal.company_id).maybeSingle();if(q.error)throw new Error('Connessione non verificabile');conn=q.data;}if(!conn||conn.status!=='connected')throw new Error('Google Calendar non disponibile');
  const token=await getValidAccessToken(db,conn);if(!token)throw new Error('Ricollega Google Calendar');const ids=[...set];
  for(let n=0;n<ids.length;n+=50){const batch=ids.slice(n,n+50);const response=await send('https://www.googleapis.com/calendar/v3/freeBusy',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({timeMin,timeMax,timeZone:zone,items:batch.map(id=>({id}))}),signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error('Disponibilità Google non verificabile');const data=await response.json();
   for(const id of batch){const c=data?.calendars?.[id];if(!c||c.errors?.length||!Array.isArray(c.busy))throw new Error('Disponibilità Google incompleta');for(const interval of c.busy){if(!Number.isFinite(Date.parse(interval.start))||!Number.isFinite(Date.parse(interval.end))||Date.parse(interval.end)<=Date.parse(interval.start))throw new Error('Intervallo Google non valido');const mapped=sources.filter(x=>x.connection_id===connectionId&&x.calendar_id===id);if(mapped.some(x=>!x.user_id))busy.push({start:interval.start,end:interval.end});else for(const source of mapped)busy.push({start:interval.start,end:interval.end,user_id:source.user_id});}}
  }
 }
 const proof=await db.rpc('commercial_record_booking_busy',{p_calendar:cal.id,p_date:date,p_config_version:cal.updated_at,p_busy:busy});if(proof.error)throw new Error('Configurazione cambiata: ricarica le disponibilità');
}
