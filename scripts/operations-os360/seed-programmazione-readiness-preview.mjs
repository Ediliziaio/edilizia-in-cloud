/** Native synthetic day, idempotent and conservative: never overwrites an existing user's plan. */
import{readFileSync,writeFileSync}from'node:fs';
import{loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest,nativeSql}from'../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const s=await nativeSession(v,'admin'),C=v.companyId;
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
const id=n=>`d2000000-0000-4000-b000-${String(n).padStart(12,'0')}`;
const A='d2000000-0000-4000-a000-000000000020',B='d2000000-0000-4000-b000-000000008020',capo='d2000000-0000-4000-a000-000000000212',operaio='d2000000-0000-4000-a000-000000000213';
const headers={Authorization:'Bearer '+s.access_token,'Content-Type':'application/json','x-azienda-scheda':C};
async function rpc(name,body){const r=await nativeRequest(v,v.ports.rest,'/rpc/'+name,'POST',body,headers);let data;try{data=JSON.parse(r.body);}catch{}if(r.status>=400)throw new Error('Native '+name+' refused: '+r.status+' '+(data?.code??''));return data;}
const before=await rpc('programmazione_leggi',{p_company_id:C,p_giorno:day});
if(before.esiste){console.log('Native day already exists: preserved without changes');process.exit(0);}
const claims=JSON.parse(Buffer.from(s.access_token.split('.')[1],'base64url')),quote=x=>"'"+x.replaceAll("'","''")+"'";
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';DO $ctx$ BEGIN PERFORM set_config('request.jwt.claims',${quote(JSON.stringify(claims))},true);PERFORM set_config('request.headers',${quote(JSON.stringify({'x-azienda-scheda':C}))},true);END $ctx$;SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();UPDATE public.orders SET work_lat=45.46,work_lng=9.19,work_address='Luogo dimostrativo Milano · non è un indirizzo cliente' WHERE id='${A}' AND company_id='${C}' AND work_lat IS NULL;UPDATE public.orders SET work_lat=45.55,work_lng=9.24,work_address='Luogo dimostrativo Monza · non è un indirizzo cliente' WHERE id='${B}' AND company_id='${C}' AND work_lat IS NULL;INSERT INTO public.mezzi(id,company_id,nome,tipo,stato) VALUES('${id(10010)}','${C}','Furgone dimostrativo OS360','furgone','in_servizio') ON CONFLICT(id) DO NOTHING;COMMIT;`);
const base={tipo:'commessa',faseId:null,fonteId:null,servono:2,richiede:[],esterni:[],momento:null,note:'Scenario locale sintetico · non è una pubblicazione',persone:[capo,operaio],capoId:capo,mezzi:[id(10010)]};
const interventi=[{...base,id:id(10020),orderId:A,codice:'OS360-LOCAL-A',titolo:'Demo · Verifica risorse del primo cantiere',indirizzo:'Luogo dimostrativo Milano',punto:{lat:45.46,lng:9.19},inizio:'08:00',fine:'10:00'}, {...base,id:id(10021),orderId:B,codice:'DEMO-OS-COPERTURA',titolo:'Demo · Preparazione del secondo cantiere',indirizzo:'Luogo dimostrativo Monza',punto:{lat:45.55,lng:9.24},inizio:'11:00',fine:'13:00'}];
const version=await rpc('programmazione_salva',{p_company_id:C,p_giorno:day,p_interventi:interventi,p_versione:before.versione,p_completa:true});
const after=await rpc('programmazione_leggi',{p_company_id:C,p_giorno:day});if(after.interventi?.length!==2||after.stato!=='bozza')throw new Error('Native day confirmation mismatch');
writeFileSync('work/operations-os360/native/readiness-preview.json',JSON.stringify({companyId:C,giorno:day,version,orders:[A,B],interventi:interventi.map(i=>i.id),vehicle:id(10010),dayState:after.stato},null,2));
console.log(JSON.stringify({native:true,synthetic:true,day,interventi:2,stato:after.stato,version,externalNotifications:false}));
