// Solo Docker locale. Nessuna porta pubblicata, nessun accesso al progetto Supabase remoto.
import {execFileSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {build} from "esbuild";
import {chromium,webkit} from "@playwright/test";
import assert from "node:assert/strict";
import path from "node:path";
const token=()=>randomBytes(24).toString("hex");
const name="qa-cantiere-"+token().slice(0,10),secret=token(),containers=[],browsers=[];
assert.equal(process.env.DOCKER_HOST,"unix://"+process.env.HOME+"/.colima/default/docker.sock");
assert(!process.env.DOCKER_CONTEXT);
const docker=(args,input)=>execFileSync("docker",args,{input,encoding:"utf8",timeout:20000,stdio:["pipe","pipe","pipe"]}).trim();
function start(suffix,image,env,extra=[]){
 const id=docker(["run","--rm","--pull=never","-d","--name",name+suffix,"--network",suffix?"container:"+name:"none",...Object.entries(env).flatMap(([k,v])=>["-e",k+"="+v]),...extra,image,...(suffix==="-http"?["-c","sleep 600"]:[])]);
 containers.push(id);
}
const sql=s=>docker(["exec","-i",name,"psql","-XqAt","-U","postgres","-v","ON_ERROR_STOP=1"],s);
const wait=async f=>{for(let i=0;i<50;i++){try{if(f())return}catch{}await new Promise(r=>setTimeout(r,300))}throw Error("Servizio non pronto")};
const creds=[1,2,3,4].map(n=>({email:"lab"+n+"@local.invalid",password:token()}));
const origin="http://127.0.0.1:49198";
function request(port,url,method="GET",headers={},data){
 const result=docker(["exec","-i",name+"-http","curl","-sS","--max-time","6","-w","\\n%{http_code}","-X",method,...Object.entries(headers).flatMap(([k,v])=>["-H",k+":"+v]),...(data?["--data-binary","@-"]:[]),"http://127.0.0.1:"+port+url],data);
 return {status:Number(result.slice(-3)),body:result.slice(0,-3).trim(),contentType:"application/json"};
}
try{
 start("","postgres:17-alpine",{POSTGRES_HOST_AUTH_METHOD:"trust"});
 assert.equal(docker(["inspect","-f","{{.HostConfig.NetworkMode}}",name]),"none");
 await wait(()=>sql("select 1")=="1");
 start("-http","public.ecr.aws/supabase/postgres:17.11.0.018",{},["--entrypoint","/bin/sh","--env","ENV=","--label","qa=local","--init"]);
 sql(`create schema auth;create extension pgcrypto;alter database postgres set search_path=auth,public;
 create role anon;create role authenticated;create role api login noinherit;grant anon,authenticated to api;
 create table public.prove(azienda int primary key, mezzo int default 0, sub int default 0, versione int default 0, turni jsonb default '[]');
 insert into public.prove(azienda)values(1),(2);
 create table public.ruoli(id uuid primary key,azienda int,scrittura boolean);
 grant select on public.ruoli,public.prove to authenticated;
 grant update(mezzo,sub,versione,turni) on public.prove to authenticated;
 alter table public.ruoli enable row level security;
 alter table public.prove enable row level security;
 create policy profilo on public.ruoli for select using(id=(current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid);
 create policy leggi on public.prove for select using(azienda in(select azienda from public.ruoli));
 create policy modifica on public.prove for update using(azienda in(select azienda from public.ruoli where scrittura));
 `);
 start("-auth","public.ecr.aws/supabase/gotrue:v2.197.0",{GOTRUE_API_HOST:"127.0.0.1",GOTRUE_API_PORT:"9999",API_EXTERNAL_URL:origin+"/auth/v1",GOTRUE_DB_DRIVER:"postgres",GOTRUE_DB_DATABASE_URL:"postgres://postgres@127.0.0.1:5432/postgres?sslmode=disable",GOTRUE_SITE_URL:origin,GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_AUD:"authenticated",GOTRUE_EXTERNAL_EMAIL_ENABLED:"true",GOTRUE_DISABLE_SIGNUP:"true"});
 start("-api","postgrest/postgrest:v14.5",{PGRST_SERVER_HOST:"127.0.0.1",PGRST_DB_URI:"postgres://api@127.0.0.1:5432/postgres",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:secret});
 await wait(()=>request(9999,"/health").status===200 && request(3000,"/").status===200);

 for(const [i,{email,password}] of creds.entries()){
 sql(`with u as (insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 values('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated','${email}',crypt('${password}',gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','') returning id)
 insert into public.ruoli select id,${i===3?2:1},${i!==2} from u;`);
 }
 console.log("Auth e PostgREST isolati pronti");
 const js=(await build({stdin:{contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {TurniLavorazione} from './src/components/orders/TurniLavorazione';
 import {createClient} from '@supabase/supabase-js';
 import {costoPianoMezzo,statoPianoMezzo} from './src/lib/mezzi/pianoCantiere';
 import {costiFlussoSubappalto} from './src/lib/subappaltatori/flussoCommessa';
 const client=createClient(location.origin,'lab-only',{auth:{autoRefreshToken:false,detectSessionInUrl:false}});
 const check=r=>{if(r.error)throw Error(r.error.message);return r.data};
 const root=createRoot(document.body.appendChild(document.createElement('main')));
 window.lab={
 turni:async()=>{const [r]=check(await client.from('prove').select());
 window.dati={nelDatabase:true,salvataggio:'salvato',commesse:[],persone:['Mario','Anna','Luca'].map(id=>({id,nome:id,cognome:'Demo',operaio:true,assenza:id==='Luca'?'Ferie':null})),
 giornata:{giorno:'2026-12-17',interventi:r.turni},
 cambia:async f=>{const esito=check(await client.from('prove').update({turni:f(window.dati.giornata).interventi,versione:r.versione+1}).eq('azienda',1).eq('versione',r.versione).select());document.body.dataset.esito=esito.length?'ok':'conflitto'}};
 document.body.dataset.esito='';
 root.render(React.createElement(TurniLavorazione,{orderId:'demo',faseId:'fase1',titolo:'Tetto',lavorativo:d=>d==='2026-12-17'}));return r.turni},

 login:async c=>check(await client.auth.signInWithPassword(c)).user.email,
 refresh:async()=>check(await client.auth.refreshSession()).user.email,
 logout:async()=>{check(await client.auth.signOut());return !(await client.auth.getSession()).data.session},
 read:async()=>check(await client.from('prove').select()),
 write:async ({azienda=1,k,v})=>check(await client.from('prove').update({[k]:v}).eq('azienda',azienda).eq(k,v-1).select()),
 summary:async()=>{
 const [{mezzo,sub}]=check(await client.from('prove').select());
 const p={dal:'2026-11-02',al:'2026-11-06',rientrato_il:mezzo===3?'2026-11-06':null};
 const c=costiFlussoSubappalto({stato:'attivo',importo_contrattuale:1200,oneri_sicurezza:100},[],sub>=3?[{stato:sub===3?'ricevuto':sub===4?'verificato':'pagato',importo_lordo:1000,importo_netto:950,ritenuta_importo:50}]:[]);
 return [statoPianoMezzo(p,mezzo===1?'2026-11-01':'2026-11-06'),costoPianoMezzo(p,{tariffa:100,base:'giorno',extra:70}),c.attuale,c.daVerificare,c.daPagareApprovato,c.pagato];
 }};
 `,resolveDir:process.cwd()},jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},plugins:[{
 name:'adapter-giornata-sintetica',setup(b){
 b.onResolve({filter:/^@\/(hooks\/(useOperai|usePermissions|useProgrammazioneGiornata)|lib\/campo\/lingua\/LinguaCampo)$/},a=>({path:a.path,namespace:'lab'}));
 b.onLoad({filter:/.*/,namespace:'lab'},()=>({contents:"export const useT=()=>s=>s,oggiRoma=()=> '2026-12-16',usePermissions=()=>({canEditOrders:true}),leggiProgramma=()=>{throw Error('Use qa-settimana-completa')},useBozzaGiornata=()=>window.dati"}))
 }}],alias:{"@":path.resolve("src")},bundle:true,write:false})).outputFiles[0].text;
 const pages=[];
 async function open(type){
 const browser=await type.launch({timeout:12000});browsers.push(browser);
 const page=await browser.newPage({serviceWorkers:"block"});
 pages.push(page);page.setDefaultTimeout(5000);
 page.on("pageerror",e=>console.log(e.message));
 await page.route("**/*",route=>{
 const r=route.request(),u=new URL(r.url());
 if(u.origin!==origin)return route.abort();
 if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:'<body><script src="/app.js"></script>'});
 if(u.pathname==="/app.js")return route.fulfill({contentType:"text/javascript",body:js});
 const port=u.pathname.startsWith("/auth/v1/")?9999:u.pathname.startsWith("/rest/v1/")?3000:0;
 if(!port)return route.abort();
 const headers=Object.fromEntries(Object.entries(r.headers()).filter(([k])=>["authorization","content-type","prefer","x-supabase-api-version"].includes(k)));
 if(headers.authorization==="Bearer lab-only")delete headers.authorization;
 return route.fulfill(request(port,u.pathname.slice(8)+u.search,r.method(),headers,r.postData()));
 });
 await page.goto(origin);
 return (op,arg)=>page.evaluate(([op,arg])=>window.lab[op](arg),[op,arg]);
 }
 const a=await open(chromium),b=await open(webkit);
 await assert.rejects(a("login",{...creds[0],password:"errata"}),/Invalid login/);
 assert.deepEqual(await Promise.all([a("login",creds[0]),b("login",creds[1])]),creds.slice(0,2).map(c=>c.email));
 assert.equal(await a("refresh"),creds[0].email);
 console.log("Login, password errata, refresh OK");
 // Interfaccia reale, adattatore sintetico al posto delle RPC della giornata completa.
 const [pa,pb]=pages;
 await Promise.all([a("turni"),b("turni")]);
 for(const page of pages){
   await page.getByText("Programma turni · giorno o settimana").click();
   await page.getByText("Dopodomani").click();
   await page.getByText("Giorno di chiusura del cantiere").waitFor();
   await page.getByText("Domani",{exact:true}).click();
   assert(await page.locator('option[value="Luca"]').isDisabled());
 }
 const attendi=(page,esito)=>page.waitForFunction(e=>document.body.dataset.esito===e,esito);
 await pa.getByLabel("Operaio del turno").selectOption("Mario");
 await pa.getByText("Aggiungi alla bozza").click();await attendi(pa,"ok");
 await pb.getByLabel("Operaio del turno").selectOption("Anna");
 await pb.getByText("Aggiungi alla bozza").click();await attendi(pb,"conflitto");
 const [turno]=await b("turni");assert.equal(turno.faseId,"fase1");assert.deepEqual(turno.persone,["Mario"]);
 await pb.locator("select").filter({hasText:"Sostituisci per questo giorno"}).selectOption("Anna");await attendi(pb,"ok");
 const [aggiornato]=await a("turni");assert.deepEqual(aggiornato.persone,["Anna"]);assert.equal(aggiornato.id,turno.id);
 console.log("PASS turni UI Chromium/WebKit, giornata sintetica, assenza, chiusura, conflitto e sostituzione");
 for(let v=1;v<=5;v++){
 const k="sub";
 if(v<=3)assert.equal((await a("write",{k:"mezzo",v})).length,1);
 const results=await Promise.all([a("write",{k,v}),b("write",{k,v})]);
 assert.equal(results.flat().length,1);
 const s=await b("summary");assert.deepEqual(s,await a("summary"));console.log(v,s.join(" "));
 assert.equal(s[0],v===1?"Programmato":v===2?"Nel periodo previsto":"Rientrato");
 assert.deepEqual(s.slice(1),[570,1300,v===3?1000:0,v===4?950:0,v===5?950:0]);
 }
 assert.deepEqual(await a("write",{azienda:2,k:"sub",v:1}),[]);
 for(const i of [2,3]){
 assert(await a("logout"));await assert.rejects(a("read"));
 await a("login",creds[i]);
 assert.deepEqual(await a("write",{k:"sub",v:6}),[]);
 assert.deepEqual((await a("read")).map(r=>r.azienda),[i===2?1:2]);
 assert.equal(await b("refresh"),creds[1].email);
 }
 assert(await a("logout"));assert(await b("logout"));console.log("PASS permessi e logout");
}catch(e){console.error(e.message.slice(0,160).replaceAll(secret,"***"));process.exitCode=1}
finally{await Promise.all(browsers.map(b=>b.close()));for(const id of containers.reverse())docker(["rm","-f",id])}
