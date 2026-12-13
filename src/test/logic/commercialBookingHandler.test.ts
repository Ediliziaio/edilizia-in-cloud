import {webcrypto} from 'node:crypto';
import {it,expect,vi,afterEach} from 'vitest';
vi.stubGlobal('crypto',webcrypto);
const spies=vi.hoisted(()=>({decrypt:vi.fn(async()=> 'synthetic-manage-token')}));
vi.mock('../../../supabase/functions/_shared/encryption.ts',()=>({encrypt:async()=> 'synthetic-cipher',decrypt:spies.decrypt,getEncryptionKey:()=> 'synthetic-only'}));
vi.mock('../../../supabase/functions/_shared/appuntamentiPubblici.ts',()=>({nuovoToken:()=> 'b'.repeat(48)}));
vi.mock('../../../supabase/functions/_shared/googleCalendarToken.ts',()=>({getValidAccessToken:async()=> 'synthetic-only'}));
import {commercialBookingRequest,commercialManageRequest} from '../../../supabase/functions/_shared/commercialBookingHandler';
import {bookingNonce,bookingRequestDigest} from '../../../supabase/functions/_shared/commercialBookingPolicy';
afterEach(()=>{vi.restoreAllMocks();spies.decrypt.mockClear();});
function fixture(inactive=false){
 const writes:Record<string,any>[]=[];const calendar={id:'calendar',company_id:'company',booking_slug:'synthetic',booking_sede_id:'site',updated_at:'2026-12-02Z',booking_settings:{version:1,published:true,external_busy_policy:'internal',attribution_enabled:true}};
 const db={from:(table:string)=>{let single=false;const q:any={select:()=>q,eq:()=>q,in:()=>q,limit:()=>q,maybeSingle:()=>{single=true;return q;},then:(resolve:any)=>resolve({error:null,count:0,data:table==='marketing_calendars'?(single?calendar:[]):[{id:'site',nome:'Synthetic',booking_capacity:1}]})};return q;},rpc:async(name:string,args:Record<string,any>)=>{
  if(name==='commercial_create_booking'){writes.push(args);return inactive?{error:{code:'PT410'}}:{data:{id:'appointment',opportunity_id:'opportunity',token_ciphertext:'stored-cipher',status:'confirmed',duplicate:writes.length>1}};}
  return {data:true,error:null as null};
 }};
 return {db,writes};
}
async function request(db:any){const req=new Request('https://fixture.invalid',{method:'POST',headers:{'cf-connecting-ip':'192.0.2.1'}});const nonce=await bookingNonce('synthetic-secret','calendar','192.0.2.1',1000);return commercialBookingRequest(req,{slug:'synthetic',date:'2026-12-10',time:'09:00',request_key:'synthetic-request-0001',booking_nonce:nonce,first_name:'Synthetic',email:'synthetic@example.invalid',privacy_accepted:true,privacy_version:'1',attribution:{consent:true,fbclid:'AbC_123-X'}},{db,secret:'synthetic-secret'},'create');}
it('does not expose a false success or manage token for an inactive operation',async()=>{
 vi.spyOn(Date,'now').mockReturnValue(1000);const f=fixture(true);const response=await request(f.db);expect(response?.status).toBe(409);expect(await response?.json()).toMatchObject({code:'booking_request_inactive'});expect(spies.decrypt).not.toHaveBeenCalled();
});
it('adds fbc after the stable digest so repeated requests keep the same operation',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(1000);const f=fixture();const first=await request(f.db);expect(first?.status).toBe(200);
 clock.mockReturnValue(2000);const second=await request(f.db);expect(second?.status).toBe(200);expect(await second?.json()).toMatchObject({duplicate:true});
 expect(f.writes[0].p_digest).toBe(f.writes[1].p_digest);expect(f.writes[0].p_attribution).toMatchObject({fbclid:'AbC_123-X',fbc:'fb.1.1000.AbC_123-X'});expect(f.writes[1].p_attribution.fbc).toBe('fb.1.2000.AbC_123-X');
});

it('preserves the legacy digest for a consented click while still protecting booking details',async()=>{
 vi.spyOn(Date,'now').mockReturnValue(1000);const f=fixture();await request(f.db);
 const legacy={date:'2026-12-10',time:'09:00',customer:{first_name:'Synthetic',last_name:'',email:'synthetic@example.invalid',phone:'',notes:''},privacy:{accepted:true,version:'1'},custom:{},attribution:{consent:true}};
 expect(f.writes[0].p_digest).toBe(await bookingRequestDigest(legacy));
 expect(f.writes[0].p_digest).not.toBe(await bookingRequestDigest({...legacy,customer:{...legacy.customer,email:'changed@example.invalid'}}));
 expect(f.writes[0].p_digest).not.toBe(await bookingRequestDigest({...legacy,attribution:{consent:false}}));
 expect(f.writes[0].p_attribution.fbclid).toBe('AbC_123-X');
});


it('reports cancellation when a reschedule races with an already cancelled appointment',async()=>{
 const calendar={id:'calendar',company_id:'company',booking_settings:{external_busy_policy:'internal'}};
 const db={rpc:vi.fn(async(name:string)=>({error:null,data:name==='commercial_booking_from_token'?{id:'appointment',calendar_id:'calendar',company_id:'company'}:name==='commercial_manage_booking'?{ok:true,id:'appointment',status:'cancelled',duplicate:true}:true})),from:()=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:calendar,error:null as null})};return q;}};
 const response=await commercialManageRequest(new Request('https://fixture.invalid',{method:'POST'}),{token:'b'.repeat(48),action:'sposta',date:'2027-01-08',time:'09:00'},{db,secret:'synthetic-secret'});
 expect(response?.status).toBe(200);
 expect(await response?.json()).toMatchObject({ok:true,status:'cancelled',duplicate:true,stato:'annullato'});
});
