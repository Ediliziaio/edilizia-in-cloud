import {webcrypto} from 'node:crypto';
import {it,expect,vi,beforeEach} from 'vitest';
vi.stubGlobal('crypto',webcrypto);
const spies=vi.hoisted(()=>({send:vi.fn(),sync:vi.fn()}));
vi.mock('../../../supabase/functions/_shared/appuntamentiPubblici.ts',()=>({sincronizzaCalendariEsterni:spies.sync,esc:String}));
vi.mock('../../../supabase/functions/_shared/sendEmailUnified.ts',()=>({sendEmailUnified:spies.send}));
vi.mock('../../../supabase/functions/_shared/encryption.ts',()=>({decrypt:async()=> 'synthetic-token',getEncryptionKey:()=> 'synthetic-only'}));
vi.mock('../../../supabase/functions/_shared/mittenteCalendario.ts',()=>({opzioniMittenteCalendario:async()=>({})}));
import {dispatchCommercialBookingEffects} from '../../../supabase/functions/_shared/commercialBookingEffects';
beforeEach(()=>{vi.clearAllMocks();spies.send.mockResolvedValue({ok:true});});
for(const code of ['PT409','40001'])it(`keeps a pre-send ${code} retryable and delivers only after synchronization`,async()=>{
 let ready=false;const finishes:Record<string,unknown>[]=[];
 const db={rpc:async(name:string,args:Record<string,unknown>)=>{
  if(name==='commercial_booking_effect_claim')return {data:[{id:'effect',kind:'customer_confirmation',payload:{}}]};
  if(name==='commercial_booking_effect_validate')return ready?{data:{appointment:{id:'appointment',company_id:'company',booking_email:'synthetic@example.invalid'},calendar:{timezone:'Europe/Rome'},token_ciphertext:'synthetic'}}:{error:{code}};
  if(name==='commercial_booking_effect_finish'){finishes.push(args);return {data:true};}throw Error('Unexpected RPC');
 }};
 expect(await dispatchCommercialBookingEffects(db)).toMatchObject({pending:1,unknown:0,done:0});expect(finishes[0].p_outcome).toBe('pending');expect(spies.send).not.toHaveBeenCalled();
 ready=true;expect(await dispatchCommercialBookingEffects(db)).toMatchObject({pending:0,unknown:0,done:1});expect(spies.send).toHaveBeenCalledOnce();expect(finishes[1].p_outcome).toBe('done');
});
it('retains a genuinely uncertain provider delivery as unknown',async()=>{
 spies.send.mockRejectedValue(new Error('Synthetic connection loss after provider attempt'));const finishes:Record<string,unknown>[]=[];
 const db={rpc:async(name:string,args:Record<string,unknown>)=>name==='commercial_booking_effect_claim'?{data:[{id:'effect',kind:'customer_confirmation',payload:{}}]}:name==='commercial_booking_effect_validate'?{data:{appointment:{id:'appointment',company_id:'company',booking_email:'synthetic@example.invalid'},calendar:{timezone:'Europe/Rome'},token_ciphertext:'synthetic'}}:{data:(finishes.push(args),true)}};
 expect(await dispatchCommercialBookingEffects(db)).toMatchObject({unknown:1,pending:0});expect(spies.send).toHaveBeenCalledOnce();expect(finishes[0].p_outcome).toBe('unknown');
});
it('retries a temporary recipient lookup failure before any provider call instead of permanently holding it as unknown',async()=>{
 let ready=false;const finishes:Record<string,unknown>[]=[];
 const db={auth:{admin:{getUserById:vi.fn(async()=>ready?{data:{user:{email:'owner@example.invalid'}},error:null}:{data:null,error:{message:'Temporary auth lookup unavailable'}})}},rpc:async(name:string,args:Record<string,unknown>)=>{
  if(name==='commercial_booking_effect_claim')return {data:[{id:'owner-effect',kind:'owner_notification',payload:{}}]};
  if(name==='commercial_booking_effect_validate')return {data:{appointment:{id:'appointment',company_id:'company'},calendar:{created_by:'owner',timezone:'Europe/Rome'},token_ciphertext:'synthetic'}};
  if(name==='commercial_booking_effect_finish'){finishes.push(args);return {data:true};}throw Error('Unexpected RPC');
 }};
 expect(await dispatchCommercialBookingEffects(db)).toMatchObject({pending:1,unknown:0,done:0});expect(finishes[0].p_outcome).toBe('pending');expect(spies.send).not.toHaveBeenCalled();
 ready=true;expect(await dispatchCommercialBookingEffects(db)).toMatchObject({pending:0,unknown:0,done:1});expect(spies.send).toHaveBeenCalledOnce();expect(finishes[1].p_outcome).toBe('done');
});
