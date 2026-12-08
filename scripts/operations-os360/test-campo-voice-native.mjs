/** Native localhost integration: actual handler, GoTrue, Storage, PostgREST and
 * receipt/draft transaction. Only the provider/payment steps use an explicit fixed
 * fixture; this does not prove speech recognition or billing. Leaves one labelled
 * synthetic draft for UI inspection; no customer or hosted rows are touched. */
import assert from'node:assert/strict';
import{randomUUID,createHash}from'node:crypto';
import{createClient}from'@supabase/supabase-js';
import{createNativeParseHandler}from'../../dev/operations-os360-local/native-parse.mjs';
import{loadNativeRuntime,nativeToken,nativeSession,assertNativeIsolation}from'../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const origin='http://127.0.0.1:8086/__os360',anonKey=nativeToken(v,'anon'),serviceKey=nativeToken(v,'service_role');
const session=await nativeSession(v,'capo'),U=session.user.id,C='d2000000-0000-4000-a000-000000000002',O='d2000000-0000-4000-a000-000000000020',op=randomUUID(),day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
const client=createClient(origin,anonKey,{global:{headers:{Authorization:'Bearer '+session.access_token,'x-azienda-scheda':C}},auth:{persistSession:false,autoRefreshToken:false}});
const path=`${U}/${day}/${op}.webm`,bytes=Buffer.from('Explicit local synthetic audio fixture. Provider never called.');
const uploaded=await client.storage.from('campo-audio').upload(path,bytes,{contentType:'audio/webm',upsert:false});
assert.equal(uploaded.error,null,'Real native Storage upload must succeed');
const handler=createNativeParseHandler({origin,anonKey,serviceKey});
const body={company_id:C,operation_id:op,order_id:O,work_day:day,audio_path:path,audio_sha256:createHash('sha256').update(bytes).digest('hex'),duration_sec:10};
const call=()=>handler(new Request(origin+'/functions/v1/parse-rapportino-ai',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json','x-azienda-scheda':C},body:JSON.stringify(body)}));
const r=await call(),result=await r.json();assert.equal(r.status,200,JSON.stringify(result));assert.match(result.trascrizione,/AUDIO NON TRASCRITTO/);
const r2=await call(),replay=await r2.json();assert.equal(r2.status,200);assert.equal(result.rapportino_id,replay.rapportino_id);
const receipt=await client.rpc('campo_voce_ricevuta',{p_company:C,p_operation:op});assert.equal(receipt.error,null);assert.equal(receipt.data.stato,'completed');assert.equal(receipt.data.result.rapportino_id,result.rapportino_id);
console.log(JSON.stringify({nativeAuth:true,nativeStorage:true,nativePostgREST:true,actualEdgeCallback:true,realReceiptAndCanonicalDraft:true,operationId:op,draftId:result.rapportino_id,replaySameDraft:true,provider:'fixed synthetic fixture; no transcription; no external calls'}));
