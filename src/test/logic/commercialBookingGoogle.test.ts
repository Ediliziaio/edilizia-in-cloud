import {webcrypto} from 'node:crypto';
import {it,expect,vi} from 'vitest';
vi.stubGlobal('crypto',webcrypto);
vi.mock('../../../supabase/functions/_shared/googleCalendarToken.ts',()=>({getValidAccessToken:async()=> 'fixture-token'}));
import {verifyCommercialBookingBusy} from '../../../supabase/functions/_shared/commercialBookingGoogle';
function fixture(){const rpc=vi.fn(async(_name:string,_args:Record<string,unknown>)=>({error:null as null}));const db={rpc,from(table:string){let single=false;const q:any={select:()=>q,eq:()=>q,in:()=>q,maybeSingle:()=>{single=true;return q;},then:(resolve:any)=>resolve({error:null,data:table==='google_calendar_connections'?(single?{id:'connection',user_id:'operator',status:'connected'}:[{id:'connection',user_id:'operator',status:'connected'}]):table==='google_calendar_settings'?[{connection_id:'connection',primary_calendar_id:'personal',conflict_calendar_ids:[]}]:[]})};return q;}};return {db,rpc,cal:{id:'cal',company_id:'company',owner_id:'operator',timezone:'Europe/Rome',updated_at:'2026-01-01Z',booking_settings:{external_busy_policy:'strict',control_calendars:[{connection_id:'connection',calendar_id:'showroom'}]}}};}
it('uses freeBusy only, preserving per-person and shared capacity blocking without event details',async()=>{const f=fixture();const send=vi.fn(async(url:any,init:any)=>{expect(url).toBe('https://www.googleapis.com/calendar/v3/freeBusy');expect(JSON.parse(init.body).timeZone).toBe('Europe/Rome');return new Response(JSON.stringify({calendars:{showroom:{busy:[{start:'2026-12-10T09:00Z',end:'2026-12-10T10:00Z'}]},personal:{busy:[{start:'2026-12-10T11:00Z',end:'2026-12-10T12:00Z'}]}}}));});await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as any);const proof=f.rpc.mock.calls[0][1] as any;expect(proof.p_busy).toEqual([{start:'2026-12-10T09:00Z',end:'2026-12-10T10:00Z'},{start:'2026-12-10T11:00Z',end:'2026-12-10T12:00Z',user_id:'operator'}]);expect(JSON.stringify(proof)).not.toContain('fixture-token');});
it('fails closed on per-calendar provider errors and never records a successful proof',async()=>{const f=fixture();await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',(async()=>new Response(JSON.stringify({calendars:{showroom:{errors:[{reason:'forbidden'}]}}})))as any)).rejects.toThrow(/incompleta/);expect(f.rpc).not.toHaveBeenCalled();});
it('cached/internal policy never makes a live provider request',async()=>{const f=fixture();const send=vi.fn();f.cal.booking_settings.external_busy_policy='internal';await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send);expect(send).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalled();});
it('strict policy does not certify availability when no external source can be checked',async()=>{
 const f=fixture();f.cal.booking_settings.control_calendars=[];
 f.db.from=()=>{const q:any={select:()=>q,eq:()=>q,in:()=>q,then:(resolve:any)=>resolve({data:[],error:null})};return q;};const send=vi.fn();
 await expect(verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send)).rejects.toThrow(/calendario esterno verificabile/);
 expect(send).not.toHaveBeenCalled();expect(f.rpc).not.toHaveBeenCalled();
});
it('an actually checked empty provider response is still a valid free-time proof',async()=>{
 const f=fixture();const send=vi.fn(async()=>new Response(JSON.stringify({calendars:{showroom:{busy:[]},personal:{busy:[]}}})));
 await verifyCommercialBookingBusy(f.db,f.cal,'2026-12-10',send as any);expect(send).toHaveBeenCalledOnce();expect(f.rpc).toHaveBeenCalledWith('commercial_record_booking_busy',expect.objectContaining({p_busy:[]}));
});
