import {createClient} from 'npm:@supabase/supabase-js@2.106.2';
import {getCorsHeaders} from '../_shared/headers.ts';
import {requireInternalSecret} from '../_shared/auth.ts';
import {dispatchCommercialBookingEffects} from '../_shared/commercialBookingEffects.ts';
Deno.serve(async req=>{const cors=getCorsHeaders(req);if(req.method==='OPTIONS')return new Response(null,{headers:cors});try{requireInternalSecret(req,cors);if(req.method!=='POST')return new Response(null,{status:405,headers:cors});const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);return new Response(JSON.stringify(await dispatchCommercialBookingEffects(db)),{headers:{...cors,'Content-Type':'application/json'}});}catch(e){if(e instanceof Response)return e;return new Response(JSON.stringify({error:'Outbox non disponibile'}),{status:503,headers:{...cors,'Content-Type':'application/json'}});}});
