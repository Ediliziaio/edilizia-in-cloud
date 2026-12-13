import {webcrypto} from 'node:crypto';
import {it,expect,vi} from 'vitest';
vi.stubGlobal('crypto',webcrypto);
vi.mock('../../../supabase/functions/_shared/googleCalendarToken.ts',()=>({getValidAccessToken:async()=> 'fixture-token'}));
import {verifyCommercialBookingBusy} from '../../../supabase/functions/_shared/commercialBookingGoogle';
function fixture(operators=['operator']){const rpc=vi.fn(async(_name:string,_args:Record<string,unknown>)=>({data:_name==='commercial_booking_operators'?operators:null,error:null as null}));const db={rpc,from(table:string){let single=false;const q:any={select:()=>q,eq:()=>q,in:()=>q,maybeSingle:()=>{single=true;return q;},then:(resolve:any)=>resolve({error:null,data:table==='google_calendar_connections'?(single?{id:'connection',user_id:'operator',status:'connected'}:[{id:'connection',user_id:'operator',status:'connected'}]):table==='google_calendar_settings'?[{connection_id:'connection',primary_calendar_id:'personal',conflict_calendar_ids:[] as string[]}]:[]})};return q;}};return {db,rpc,cal:{id:'cal',company_id:'company',owner_id:'operator',timezone:'Europe/Rome',updated_at:'2026-01-01Z',booking_settings:{external_busy_policy:'strict',control_calendars:[{connection_id:'connection',calendar_id:'showroom'}]}}};}
it('uses freeBusy only, preserving per-person and shared capacity blocking without event details',async()=>{const f=fixture();const send=vi.fn(async(url:any,init:any)=>{expect(url).toBe('https://www.googleapis.com/calendar/v3/freeBusy');expect(JSON.parse(init.body).timeZone).toBe('Europe/Rome');return new Response(JSON.stringify({calendars:{showroom:{busy:[{start:'2026-12-10T09:00Z',end:'2026-12-10T10:00Z'}]},personal:{busy:[{start:'2026-12-10T11:00Z',end:'2026-12-10T12:00Z'}]}}}));});await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as any);const proof=f.rpc.mock.calls.find(([name])=>name==='commercial_record_booking_busy')![1] as any;expect(proof.p_busy).toEqual([{start:'2026-12-10T09:00Z',end:'2026-12-10T10:00Z'},{start:'2026-12-10T11:00Z',end:'2026-12-10T12:00Z',user_id:'operator'}]);expect(JSON.stringify(proof)).not.toContain('fixture-token');});
it('fails closed on per-calendar provider errors and never records a successful proof',async()=>{const f=fixture();await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',(async()=>new Response(JSON.stringify({calendars:{showroom:{errors:[{reason:'forbidden'}]}}})))as any)).rejects.toThrow(/incompleta/);expect(f.rpc).not.toHaveBeenCalledWith('commercial_record_booking_busy',expect.anything());});
it('cached/internal policy never makes a live provider request',async()=>{const f=fixture();const send=vi.fn();f.cal.booking_settings.external_busy_policy='internal';await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send);expect(send).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalled();});
it('strict policy does not certify availability when no external source can be checked',async()=>{
 const f=fixture();f.cal.booking_settings.control_calendars=[];
 f.db.from=()=>{const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data:[],error:null})};return q;};const send=vi.fn();
 await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send)).rejects.toThrow(/calendari Google personali/);
 expect(send).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalledWith('commercial_record_booking_busy',expect.anything());
});
it('an actually checked empty provider response is still a valid free-time proof',async()=>{
 const f=fixture();const send=vi.fn(async()=>new Response(JSON.stringify({calendars:{showroom:{busy:[]},personal:{busy:[]}}})));
 await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as any);expect(send).toHaveBeenCalledOnce();expect(f.rpc).toHaveBeenCalledWith('commercial_record_booking_busy',expect.objectContaining({p_busy:[]}));
});

it('does not certify a team when even one active operator lacks a personal source',async()=>{
 const f=fixture(['operator','unchecked']);Object.assign(f.cal,{calendar_type:'team',team_calendar_ids:['member-a','member-b']});
 const original=f.db.from.bind(f.db);f.db.from=(table:string)=>table==='marketing_calendars'?(()=>{const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data:[{id:'member-a',owner_id:'operator'},{id:'member-b',owner_id:'unchecked'}],error:null})};return q;})():original(table);
 const send=vi.fn();await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send)).rejects.toThrow(/tutti gli operatori/);expect(send).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalledWith('commercial_record_booking_busy',expect.anything());
});
it('does not trust a shared control user_id to supply missing personal coverage',async()=>{
 const f=fixture();(f.cal.booking_settings.control_calendars[0] as any).user_id='operator';
 const original=f.db.from.bind(f.db);f.db.from=(table:string)=>table==='google_calendar_settings'?(()=>{const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data:[],error:null})};return q;})():original(table);
 const send=vi.fn();await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send)).rejects.toThrow(/personali/);expect(send).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalledWith('commercial_record_booking_busy',expect.anything());
});

it('checks verified candidate members without requiring an unrelated team coordinator',async()=>{
 const f=fixture(['operator','second']);Object.assign(f.cal,{calendar_type:'team',owner_id:'coordinator',team_calendar_ids:['member-a','member-b']});
 const original=f.db.from.bind(f.db);f.db.from=(table:string)=>{
  if(table==='marketing_calendars'){const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data:[{buffer_before_min:0,buffer_after_min:0}],error:null})};return q;}
  if(!['google_calendar_connections','google_calendar_settings'].includes(table))return original(table);
  const data=table==='google_calendar_connections'?[{id:'connection',user_id:'operator',status:'connected'},{id:'second-connection',user_id:'second',status:'connected'}]:[{connection_id:'connection',primary_calendar_id:'personal',conflict_calendar_ids:[] as string[]},{connection_id:'second-connection',primary_calendar_id:'second-personal',conflict_calendar_ids:[] as string[]}];
  const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data,error:null as null})};return q;
 };
 const send=vi.fn(async()=>new Response(JSON.stringify({calendars:{showroom:{busy:[]},personal:{busy:[]},'second-personal':{busy:[]}}})));
 await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as any);expect(f.rpc).toHaveBeenCalledWith('commercial_record_booking_busy',expect.objectContaining({p_busy:[]}));
});
it('does not silently omit a configured disconnected account when another account still works',async()=>{const f=fixture();const original=f.db.from.bind(f.db);f.db.from=(table:string)=>{if(!['google_calendar_connections','google_calendar_settings'].includes(table))return original(table);const data=table==='google_calendar_connections'?[{id:'connection',user_id:'operator',status:'connected'},{id:'offline',user_id:'operator',status:'disconnected'}]:[{connection_id:'connection',primary_calendar_id:'personal',conflict_calendar_ids:[] as string[]},{connection_id:'offline',primary_calendar_id:'offline-personal',conflict_calendar_ids:[] as string[]}];const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data,error:null as null})};return q;};const send=vi.fn(async()=>new Response(JSON.stringify({calendars:{showroom:{busy:[]},personal:{busy:[]}}})));await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as any)).rejects.toThrow(/Google Calendar non disponibile/);expect(f.rpc).not.toHaveBeenCalledWith('commercial_record_booking_busy',expect.anything())});

it('includes external events outside the civil day when pool buffers reach across midnight',async()=>{
 const f=fixture();Object.assign(f.cal,{buffer_before_min:30,buffer_after_min:45});
 const intervals=[{start:'2026-12-09T22:40:00Z',end:'2026-12-09T22:55:00Z'},{start:'2026-12-10T23:05:00Z',end:'2026-12-10T23:20:00Z'}];
 const send=vi.fn(async(_url:unknown,init:RequestInit)=>{const window=JSON.parse(String(init.body));return new Response(JSON.stringify({calendars:{showroom:{busy:intervals.filter(b=>Date.parse(b.end)>Date.parse(window.timeMin)&&Date.parse(b.start)<Date.parse(window.timeMax))},personal:{busy:[]}}}));});
 await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as typeof fetch);
 expect(JSON.parse(String(send.mock.calls[0][1].body))).toMatchObject({timeMin:'2026-12-09T22:30:00.000Z',timeMax:'2026-12-10T23:45:00.000Z'});
 expect(f.rpc).toHaveBeenCalledWith('commercial_record_booking_busy',expect.objectContaining({p_busy:intervals}));
});

it('expands the live window by personal team buffers and preserves DST civil-day boundaries',async()=>{
 const f=fixture();Object.assign(f.cal,{calendar_type:'team',team_calendar_ids:['member'],buffer_before_min:10,buffer_after_min:10});
 const original=f.db.from.bind(f.db);f.db.from=(table:string)=>{if(table!=='marketing_calendars')return original(table);const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data:[{buffer_before_min:90,buffer_after_min:120}],error:null})};return q;};
 const send=vi.fn(async(_url:unknown,_init:RequestInit)=>new Response(JSON.stringify({calendars:{showroom:{busy:[]},personal:{busy:[]}}})));
 await verifyCommercialBookingBusy(f.db,f.cal,'2027-03-28',send as typeof fetch);
 expect(JSON.parse(String(send.mock.calls[0][1].body))).toMatchObject({timeMin:'2027-03-27T21:30:00.000Z',timeMax:'2027-03-29T00:00:00.000Z'});
});
