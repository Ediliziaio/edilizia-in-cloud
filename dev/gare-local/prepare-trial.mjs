import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { randomBytes,randomUUID,createHash } from 'node:crypto';
import { resolve,join } from 'node:path';
import { homedir } from 'node:os';

const workdir=process.env.GARE_LOCAL_WORKDIR;
const originals=process.env.GARE_TRIAL_ORIGINALS;
const runtime=process.env.GARE_TRIAL_RUNTIME;
if(!workdir||!originals||!runtime)throw Error('Specificare workdir locale, originali e directory privata della prova.');
const env={...process.env,DOCKER_HOST:`unix://${homedir()}/.colima/eic-gare/docker.sock`};
const status=JSON.parse(execFileSync('supabase',['status','--workdir',workdir,'--output','json'],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']}));
if(status.API_URL!=='http://127.0.0.1:55431')throw Error('Il collaudo accetta soltanto lo stack locale Gare.');
await mkdir(runtime,{recursive:true,mode:0o700});
const cid='d2000000-0000-4000-a000-000000000002';
const path=join(runtime,'client.json');
const config=await readFile(path,'utf8').then(JSON.parse).catch(()=>({url:status.API_URL,anonKey:status.ANON_KEY,companyId:cid,email:'demo2-flusso@gare.test',password:randomBytes(24).toString('hex')}));
if(config.url!==status.API_URL||config.companyId!==cid)throw Error('Configurazione della prova inattesa.');
await writeFile(path,JSON.stringify(config),{mode:0o600});
const admin=createClient(status.API_URL,status.SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const client=createClient(status.API_URL,status.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
async function ok(query){const{data,error}=await query;if(error)throw Error(error.message);return data;}
const users=await ok(admin.auth.admin.listUsers());
if(!users.users.some(u=>u.email===config.email))await ok(admin.auth.admin.createUser({email:config.email,password:config.password,email_confirm:true}));
const login=await ok(client.auth.signInWithPassword({email:config.email,password:config.password}));
const existing=await ok(admin.from('gare_companies').select('id').eq('id',cid));
if(!existing.length)await ok(admin.from('gare_companies').insert({id:cid,name:'Demo Azienda 2 · Laboratorio locale',profile:{}}));
await ok(admin.from('gare_memberships').upsert({company_id:cid,user_id:login.user.id,role:'admin'}));
execFileSync('docker',['exec','-i','supabase_db_eic-gare-local','psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{env,input:await readFile(new URL('./pilot.sql',import.meta.url)),stdio:['pipe','pipe','pipe']});
const profile={firmatario:'Mario Prova Locale',paese:'IT',pec:'impresa-laboratorio@example.test',sede:'Via del Collaudo 1, Comune di Prova',referente_gare:'Anna Prova Locale',telefono:'0000000000',email:'ufficio-gare@example.test'};
const identity={name:'Impresa Laboratorio Edile Srl · SINTETICA',tax_id:'LAB-NON-REALE'};
let evidence=(await ok(client.from('gare_evidence').select('*').eq('company_id',cid).eq('title','LAB · Identità sintetica per Castelcovati')))[0];
if(!evidence)evidence=await ok(client.from('gare_evidence').insert({company_id:cid,title:'LAB · Identità sintetica per Castelcovati',kind:'altro',value:'Dati fittizi per il solo collaudo locale',source:'Laboratorio Gare locale',verified_on:'2026-11-26',responsible:'Responsabile di prova'}).select().single());
const proof=Buffer.from('SOLO COLLAUDO LOCALE. NESSUNA IDENTITÀ REALE O QUALIFICAZIONE ATTESTATA.\n'+JSON.stringify({...identity,...profile},null,2));
let file=(await ok(client.from('gare_evidence_files').select('*').eq('evidence_id',evidence.id)))[0];
if(!file){const id=randomUUID(),storage_path=`${cid}/${id}/IDENTITA_SINTETICA_NON_REALE.txt`;await ok(client.storage.from('gare-private').upload(storage_path,proof));file=await ok(client.from('gare_evidence_files').insert({id,company_id:cid,evidence_id:evidence.id,name:'IDENTITA_SINTETICA_NON_REALE.txt',storage_path,size_bytes:proof.length,sha256:createHash('sha256').update(proof).digest('hex')}).select().single());}
let subject=(await ok(client.from('gare_company_subjects').select('*').eq('company_id',cid).eq('tax_id',identity.tax_id)))[0];
if(!subject)subject=await ok(client.from('gare_company_subjects').insert({company_id:cid,kind:'impresa',...identity,profile,source_file_id:file.id,source_locator:'Inventario sintetico di collaudo, unica pagina',status:'confermato',verified_on:'2026-11-26',review_note:'Riscontro esclusivamente fra i dati di prova e il relativo inventario sintetico locale. Nessuna verifica di impresa reale o di qualificazione.'}).select().single());
let tender=(await ok(client.from('gare_tenders').select('*').eq('company_id',cid).eq('official_id','BDB4703564')))[0];
if(!tender)tender=await ok(client.from('gare_tenders').insert({company_id:cid,title:'SIMULAZIONE LOCALE · Castelcovati — autorimesse e parcheggio via Marconi',authority:'Comune di Castelcovati',territory:'Lombardia · Castelcovati (BS)',base_amount:381472.14,kind:'gara_aperta',official_id:'BDB4703564',official_url:'https://www.sintel.regione.lombardia.it/eprocdata/auctionDetail.xhtml?id=226424458',deadline_date:'2026-12-11',deadline_time:'10:00',timezone:'Europe/Rome',source:'Sintel · atti pubblici acquisiti il 26/11/2026',description:'Atti reali della procedura Sintel 226424458. Simulazione con impresa sintetica; nessuna firma o presentazione. Importi e termini da ricontrollare negli originali.'}).select().single());
if(!(await ok(client.from('gare_lots').select('id').eq('tender_id',tender.id))).length)await ok(client.from('gare_lots').insert({company_id:cid,tender_id:tender.id,code:'1',title:'Autorimesse via Marconi 10 e nuovo parcheggio pubblico',amount:381472.14}));
const manifest=JSON.parse(await readFile(resolve(originals,'provenienza.json'),'utf8'));
for(const original of manifest.allegati){
 const bytes=await readFile(resolve(originals,original.name));const sha256=createHash('sha256').update(bytes).digest('hex');
 if((await ok(client.from('gare_documents').select('id').eq('tender_id',tender.id).eq('sha256',sha256).eq('category','fonte'))).length)continue;
 const id=randomUUID(),storage_path=`${cid}/${id}/${original.name}`;await ok(client.storage.from('gare-private').upload(storage_path,bytes,{contentType:original.content_type}));
 await ok(client.from('gare_documents').insert({id,company_id:cid,tender_id:tender.id,name:original.name,storage_path,size_bytes:bytes.length,sha256,category:'fonte',document_kind:/DISCIPLINARE/i.test(original.name)?'disciplinare':/\.docx?$/i.test(original.name)?'modello':'allegato'}));
}
const proxySecret=randomBytes(32).toString('hex');
await writeFile(join(runtime,'worker.json'),JSON.stringify({...status,proxySecret}),{mode:0o600});
await writeFile(join(runtime,'trial.json'),JSON.stringify({companyId:cid,userId:login.user.id,tenderId:tender.id,subjectId:subject.id,originals:manifest.allegati.length,source:manifest.url},null,2));
console.log(JSON.stringify({local:true,tenderId:tender.id,originals:manifest.allegati.length,subject:'Impresa sintetica · nessuna qualificazione presunta',ready:true}));
