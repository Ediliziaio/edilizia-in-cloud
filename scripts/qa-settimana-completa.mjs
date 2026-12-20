// Solo Docker locale. Nessuna porta pubblicata, nessun accesso al progetto Supabase remoto.
import {execFileSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {build} from "esbuild";
import {chromium,webkit} from "@playwright/test";
import assert from "node:assert/strict";
import path from "node:path";
const token=()=>randomBytes(24).toString("hex");
const name=process.argv[2],secret=token(),containers=[],browsers=[];
assert.equal(process.env.DOCKER_HOST,"unix://"+process.env.HOME+"/.colima/default/docker.sock");
assert(!process.env.DOCKER_CONTEXT);
const docker=(args,input)=>execFileSync("docker",args,{input,encoding:"utf8",timeout:20000,stdio:["pipe","pipe","pipe"]}).trim();
function start(suffix,image,env,extra=[]){
 const id=docker(["run","--rm","--pull=never","-d","--name",name+suffix,"--network",suffix?"container:"+name:"none",...Object.entries(env).flatMap(([k,v])=>["-e",k+"="+v]),...extra,image,...(suffix==="-http"?["-c","sleep 600"]:[])]);
 containers.push(id);
}
const sql=s=>docker(["exec","-i",name,"psql","-XqAt","-U","supabase_admin","-d","postgres","-v","ON_ERROR_STOP=1"],s);
const wait=async f=>{for(let i=0;i<50;i++){try{if(f())return}catch{}await new Promise(r=>setTimeout(r,300))}throw Error("Servizio non pronto")};
const creds=[1,2].map(n=>({email:"lab"+n+"@local.invalid",password:token()}));
const origin="http://127.0.0.1:49198";
function request(port,url,method="GET",headers={},data){
 const result=docker(["exec","-i",name+"-http","curl","-sS","--max-time","20","-w","\\n%{http_code}","-X",method,...Object.entries(headers).flatMap(([k,v])=>["-H",k+":"+v]),...(data?["--data-binary","@-"]:[]),"http://127.0.0.1:"+port+url],data);
 return {status:Number(result.slice(-3)),body:result.slice(0,-3).trim(),contentType:"application/json"};
}
assert(/^eic-history-[a-f0-9]{10}$/.test(name));
assert.equal(docker(["inspect","-f","{{.HostConfig.NetworkMode}}",name]),"none");
const id=n=>"d3000000-0000-4000-a000-"+String(n).padStart(12,"0");
const company=id(1),order=id(2),person=id(3),other=id(4);
try{
 assert.equal(sql("select count(*) from companies where id<>'00000000-0000-0000-0000-000000000001' and id<>'"+company+"'"),"0");
 sql(`begin;set local session_replication_role=replica;set local search_path=public,extensions;
 insert into companies(id,name,email,status,payment_method,onboarding_vertical_completed) values('${company}','Test turni','turni@example.invalid','active','comped',true) on conflict do nothing;
 ${creds.map(({email,password},i)=>`
 insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 values('00000000-0000-0000-0000-000000000000','${id(i+10)}','authenticated','authenticated','${email}',crypt('${password}',gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','') on conflict(id) do update set encrypted_password=excluded.encrypted_password;
 insert into profiles(id,company_id,first_name,last_name,email,is_blocked) values('${id(i+10)}','${company}','Test','Admin','${email}',false) on conflict do nothing;
 insert into user_roles(user_id,role)values('${id(i+10)}','company_admin') on conflict do nothing;
 insert into employees(id,company_id,first_name,last_name,is_active) values('${id(i+30)}','${company}','Test','Operaio ${i}',true) on conflict do nothing;
 insert into hr_profili(id,company_id,nome,cognome,attivo,lavora_in_cantiere) values('${id(i+3)}','${company}','Test','Operaio ${i}',true,true) on conflict do nothing;
 `).join("")}
 insert into orders(id,company_id,description,order_code,assigned_to,total_amount)values('${order}','${company}','Test settimana','WEEK','${id(10)}',10000) on conflict do nothing;
 commit;`);
 start("-http","public.ecr.aws/supabase/postgres:17.11.0.018",{},["--entrypoint","/bin/sh","--env","ENV=","--label","qa=local","--init"]);
 start("-auth","public.ecr.aws/supabase/gotrue:v2.197.0",{GOTRUE_API_HOST:"127.0.0.1",GOTRUE_API_PORT:"9999",API_EXTERNAL_URL:origin+"/auth/v1",GOTRUE_DB_DRIVER:"postgres",GOTRUE_DB_DATABASE_URL:"postgres://supabase_auth_admin:offline-fixture-only@127.0.0.1:5432/postgres?sslmode=disable",GOTRUE_SITE_URL:origin,GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_AUD:"authenticated",GOTRUE_EXTERNAL_EMAIL_ENABLED:"true",GOTRUE_DISABLE_SIGNUP:"true"});
 start("-api","postgrest/postgrest:v14.5",{PGRST_SERVER_HOST:"127.0.0.1",PGRST_DB_URI:"postgres://authenticator:offline-fixture-only@127.0.0.1:5432/postgres",PGRST_DB_ANON_ROLE:"anon",PGRST_JWT_SECRET:secret});
 await wait(()=>request(9999,"/health").status===200 && request(3000,"/").status===200);


 const js=(await build({stdin:{contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {createClient} from '@supabase/supabase-js';
 import {OrganizzaLavoroDialog} from './src/components/orders/OrganizzaLavoroDialog';
 import {SchedaVoce} from './src/components/orders/SchedaVoce';
 import {useSottofasi} from './src/hooks/useSottofasi';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {SettimanaSquadra} from './src/components/orders/SettimanaSquadra';
 import {salvaGiornate,verificaGiornate} from './src/lib/programmazione/salvataggi';
 const client=createClient(location.origin,'lab-only',{auth:{autoRefreshToken:false,detectSessionInUrl:false}});
 const check=r=>{if(r.error)throw Error(r.error.message);return r.data};
 const company='${company}',order='${order}';
 const root=createRoot(document.body.appendChild(document.createElement('main')));
 const leggi=async giorno=>{
 let r=await client.rpc("programmazione_leggi",{p_company_id:company,p_giorno:giorno});
 if(r.error?.code==='42501'&&r.error.message==='permission denied for table programmazione_giornate')r=await client.rpc("programmazione_lettura_operativa",{p_company_id:company,p_giorno:giorno});
 if(r.error)console.log(r.error.message);
 return r;
 };
 window.leggi=leggi;
 window.client=client;
 const qc=new QueryClient({defaultOptions:{queries:{retry:false}}});
 function Scheda({riga}){
   const {salvaScheda}=useSottofasi(order);
   const fase=riga.faseId,id=riga.voceId;
   const [apertura,onCambio]=React.useState({attiva:id,ids:[id],sezione:"sottofasi"});
   return React.createElement(OrganizzaLavoroDialog,{apertura,onCambio,occupato:salvaScheda.isPending,onChiudi:()=>root.render(null),sezioni:[["sottofasi","Riepilogo"]],albero:[{id:fase,faseId:fase,nome:"Fase test"},{id,faseId:fase,sottofaseId:riga.sottofaseId,nome:"Posa"}]},
   React.createElement(SchedaVoce,{riga,incorporata:true,puoModificare:true,vedeVenduto:true,vedeCosti:true,vedeMargini:true,aliquota:22,chiLaFa:[],oggi:"2027-03-05",lavorativo:d=>![0,6].includes(new Date(d).getUTCDay()),onRisorse:()=>{},onParallelo:()=>{},onSalvaVoce:()=>{},onScheda:(r,dati)=>salvaScheda.mutateAsync({r,dati}).catch(e=>{console.log(e.message);throw e})}));
 }
 window.lab={
 scheda:async ([fase,sotto,voce])=>{
 const s=check(await client.from('order_work_subphases').select().eq('id',sotto).single());
 const v=check(await client.from('order_work_phase_voci_visibili').select().eq('id',voce).single());
 const riga={key:voce,voceId:voce,faseNome:'Fase test',descrizione:'Posa',faseId:fase,sottofaseId:sotto,quantita:v.quantita,unita:v.unita,venduto:v.importo,costoManodopera:0,costoMateriali:0,previsto:null,percentuale:s.percentuale,quantitaFatta:s.quantita_fatta,inizio:s.data_inizio,fine:s.data_fine,giorni:s.giorni,giorniLavorati:2,risorse:s.risorse,inParallelo:s.in_parallelo,fatta:s.fatta};
 root.render(React.createElement(QueryClientProvider,{client:qc},React.createElement(Scheda,{riga})));
 },

 login:async c=>check(await client.auth.signInWithPassword(c)).user.email,
 refresh:async()=>check(await client.auth.refreshSession()).user.email,
 read:async g=>check(await leggi(g)),
 insert:async ([table,body])=>check(await client.from(table).insert(body).select()),
 get:async ([table,key,value])=>check(await client.from(table).select().eq(key,value)),
 edit:async ([table,id,values])=>check(await client.from(table).update(values).eq('id',id).select()),
 rpc:async ([nome,args,get=false])=>check(await client.rpc(nome,args,{get})),
 settimana:({persone,data})=>{
 const dati={companyId:company,verificaAltriGiorni:g=>verificaGiornate(client,company,g),salvaAltriGiorni:(g,o)=>salvaGiornate(client,company,g,o)};
 root.render(React.createElement(SettimanaSquadra,{data,dati,piano:{persone,inizio:'08:00',fine:'12:00',faseId:null,commessa:{id:order,cliente:'Test'}},nomi:persone.map((_,i)=>'Operaio '+i),lavorativo:g=>![0,6].includes(new Date(g).getUTCDay()),completata:()=>document.body.dataset.ok='1'}))
 }};
 `,resolveDir:process.cwd()},jsx:'automatic',loader:{'.css':'empty'},define:{"import.meta.hot":"false",'import.meta.env':'{}',"process.env.NODE_ENV":'"production"'},plugins:[{
 name:'lettura-rpc',setup(b){
 b.onResolve({filter:/integrations.*supabase.*client$/},()=>({path:'db',namespace:'offline'}));
 b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:"export const supabase=new Proxy({},{get:(_,k)=>window.client[k].bind(window.client)})"}));
 b.onResolve({filter:/useProgrammazioneGiornata$/},a=>({path:a.path,namespace:'lab'}));
 b.onLoad({filter:/.*/,namespace:'lab'},()=>({contents:"export const leggiProgramma=(id,g)=>window.leggi(g)"}))
 }}],alias:{"@":path.resolve("src")},bundle:true,write:false})).outputFiles[0].text;
 const pages=[];
 async function open(type){
 const browser=await type.launch({timeout:12000});browsers.push(browser);
 const page=await browser.newPage({serviceWorkers:"block"});
 pages.push(page);page.setDefaultTimeout(18000);
 page.on("console",m=>console.log(m.text().slice(0,160)));
 page.on("pageerror",e=>console.log(e.message));
 await page.route("**/*",route=>{
 const r=route.request(),u=new URL(r.url());
 if(u.origin!==origin)return route.abort();
 if(u.pathname==="/")return route.fulfill({contentType:"text/html",body:'<body><script src="/app.js"></script>'});
 if(u.pathname==="/app.js")return route.fulfill({contentType:"text/javascript",body:js});
 const port=u.pathname.startsWith("/auth/v1/")?9999:u.pathname.startsWith("/rest/v1/")?3000:0;
 if(!port)return route.abort();
 const headers=Object.fromEntries(Object.entries(r.headers()).filter(([k])=>["accept","authorization","content-type","prefer","x-supabase-api-version"].includes(k)));
 if(headers.authorization==="Bearer lab-only")delete headers.authorization;
 const startMs=Date.now();const res=request(port,u.pathname.slice(8)+u.search,r.method(),headers,r.postData());if(u.pathname.includes("rpc"))console.log(u.pathname,Date.now()-startMs,res.status);return route.fulfill(res);
 });
 await page.goto(origin);
 return (op,arg)=>page.evaluate(([op,arg])=>window.lab[op](arg),[op,arg]);
 }
 const a=await open(chromium),b=await open(webkit);
 await assert.rejects(a("login",{...creds[0],password:"errata"}),/Invalid login/);
 assert.deepEqual(await Promise.all([a("login",creds[0]),b("login",creds[1])]),creds.slice(0,2).map(c=>c.email));
 assert.equal(await a("refresh"),creds[0].email);
 console.log("Login, password errata, refresh OK");

 for(const operatore of [a,b]){
 const persone=await operatore('rpc',['commessa_operai_assegnabili',{p_company_id:company,p_order_id:order}]);
 assert.ok(persone.some(p=>p.id===id(30)));
 assert.ok(Array.isArray(await operatore('rpc',['manodopera_squadre',{p_company_id:company},true])));
 assert.ok(Array.isArray(await operatore('rpc',['manodopera_squadre_commessa',{p_order_id:order},true])));
 }
 console.log('Operai e squadre OK su entrambi i browser');
 const data=process.argv[3]||"2027-01-11";
 const today=sql("select current_date");
 const [ditta]=await a('insert',['subappaltatori',{company_id:company,ragione_sociale:"Impresa prova "+data}]);
 const [scheda]=await a('insert',['subappaltatori_sicurezza',{company_id:company,campo_subappaltatore_id:ditta.id,ragione_sociale:ditta.ragione_sociale}]);
 const [contratto]=await a('insert',['contratti_subappalto',{company_id:company,order_id:order,subappaltatore_id:scheda.id,descrizione_lavori:'Prova locale',stato:'bozza',data_stipula:today,importo_contrattuale:1200,elenco_lavori:[{fase:'Test',descrizione:'Posa',quantita:100,prezzo_unitario:12,unita:'mq'}]}]);
 const [letto]=await b('get',['contratti_subappalto','id',contratto.id]);
 assert.equal(Number(letto.importo_contrattuale),1200);
 await b('edit',['contratti_subappalto',contratto.id,{descrizione_lavori:'Posa concordata'}]);
 assert.equal((await a('get',['contratti_subappalto','id',contratto.id]))[0].descrizione_lavori,'Posa concordata');
 console.log('PASS bozza contratto A → B → A');
 const piano=crypto.randomUUID(),fase=crypto.randomUUID(),sotto=crypto.randomUUID();
 sql(`insert into public.order_work_phases(id,company_id,order_id,name) values('${fase}','${company}','${order}','Fase test');
 insert into public.order_work_subphases(id,phase_id,name) values('${sotto}','${fase}','Sottofase test');`);
 const voce=crypto.randomUUID();
 sql(`insert into public.order_work_phase_voci(id,company_id,order_id,phase_id,subphase_id,descrizione,quantita,unita,importo,origine,origine_id) values('${voce}','${company}','${order}','${fase}','${sotto}','Posa',100,'m',200,'listino','${sotto}');`);
 await Promise.all([a('scheda',[fase,sotto,voce]),b('scheda',[fase,sotto,voce])]);
 const [pa,pb]=pages;
 for(const browserPage of pages){
 await browserPage.getByPlaceholder('Cerca fase o voce').fill('Posa');
 await browserPage.getByRole('button',{name:'Riepilogo',exact:true}).click();
 }
 await pa.getByLabel('Percentuale',{exact:true}).fill('37');
 await pa.getByText(/Al ritmo dei rapportini/).waitFor();
 await pa.getByLabel('Dal',{exact:true}).fill('2027-03-05');
 await pa.getByLabel('Giorni',{exact:true}).fill('2');
 assert.equal(await pa.getByLabel('Al',{exact:true}).inputValue(),'2027-03-08');
 await pa.getByLabel('Quantità',{exact:true}).fill('120');
 await pa.getByRole('button',{name:'Salva sottofase'}).click();
 await pa.getByText('Modifiche salvate.').waitFor();
 await pb.getByRole('button',{name:'70%',exact:true}).click();
 await pb.getByRole('button',{name:'Salva sottofase'}).click();
 await pb.getByText(/Un altro operatore/).waitFor();
 await b('scheda',[fase,sotto,voce]);
 await pb.waitForFunction(()=>document.querySelector('[aria-label="Percentuale"]')?.value==='37');
 const [salvata]=await b('get',['order_work_subphases','id',sotto]);
 assert.equal(salvata.quantita_fatta,44.4);
 assert.equal(salvata.data_fine,'2027-03-08');
 assert.equal((await b('get',['order_work_phase_voci_visibili','id',voce]))[0].importo,240);
 console.log('PASS scheda, stima, 37%, conflitto, weekend e prezzo');
 const prenotazione={id:piano,order_id:order,dal:today,al:data,quantita:2,fase_ids:[fase],sottofase_id:sotto,nuovo_noleggio:{nome:'Ponteggio '+data,tipo:'attrezzatura',unita:'mq'},fornitore_noleggio:'Ditta test',arrivato_oggi:true,costo:{tariffa:50,base:'giorno',per_unita:true,extra:0,trasporto:80,montaggio:0,smontaggio:0}};
 await assert.rejects(a('rpc',['salva_mezzo_sottofase',{p_dati:{...prenotazione,fase_ids:[]}}]),/Sottofase non compatibile/);
 await a('rpc',['salva_mezzo_sottofase',{p_dati:prenotazione}]);
 const [rental]=await b('get',['mezzi_piani_cantiere','id',piano]);
 assert.equal(rental.sottofase_id,sotto);
 assert.equal(Number(rental.quantita),2);
 console.log('PASS consegna e lettura noleggio');
 const [presenza]=await b('get',['mezzi_allocazioni','piano_id',piano]);
 assert.equal(Number(presenza.quantita),2);
 await b('rpc',['registra_rientro_piano_mezzo',{p_piano:piano,p_allocazione:presenza.id,p_quantita:1,p_presente:2}]);
 assert.equal((await a('get',['mezzi_piani_cantiere','id',piano]))[0].rientrato_il,null);
 const residue=await a('get',['mezzi_allocazioni','piano_id',piano]);
 const rimasta=residue.find(r=>!r.al||r.al>today);
 assert.equal(Number(rimasta.quantita),1);
 await a('rpc',['registra_rientro_piano_mezzo',{p_piano:piano,p_allocazione:rimasta.id,p_quantita:1,p_presente:1}]);
 assert((await b('get',['mezzi_piani_cantiere','id',piano]))[0].rientrato_il);
 console.log('PASS rientro parziale e finale');
 await a('read',data);
 await Promise.all([a("settimana",{persone:[person,other],data}),b("settimana",{persone:[other],data})]);
 for(const p of pages){
 await p.locator("summary").click();
 await p.getByText("Tutti i lavorativi").click();
 if(p===pa)await p.getByLabel("Operaio 1 "+data).uncheck();
 await p.getByText("Verifica disponibilità").click();
 await p.locator('[role=status],[role=alert]').first().waitFor();
 console.log((await p.locator("body").innerText()).slice(-180));
 }
 await pa.getByText("Conferma turni in bozza").click();
 await pa.waitForFunction(()=>document.body.dataset.ok||document.querySelector('[role=alert]'));
 assert.equal(await pa.locator("body").getAttribute("data-ok"),"1",await pa.locator("body").innerText());
 await pb.getByText("Conferma turni in bozza").click();
 await pb.locator('[role=alert]').waitFor();
 for(let i=0;i<5;i++){
 const g=new Date(data);g.setUTCDate(g.getUTCDate()+i);
 const r=await b("read",g.toISOString().slice(0,10));
 assert.deepEqual(r.interventi[0].persone.sort(),i===0?[person]:[person,other]);
 }
 console.log("PASS 5 giorni, due operai, doppia conferma concorrente respinta");
}catch(e){console.error(e.message.slice(-450).replaceAll(secret,"***"));process.exitCode=1}
finally{await Promise.all(browsers.map(b=>b.close()));for(const id of containers.reverse())docker(["rm","-f",id])}
