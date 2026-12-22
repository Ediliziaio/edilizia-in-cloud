import {build} from "esbuild";
import {chromium,webkit} from "playwright";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
// Solo su copia usa e getta della replica sintetica con i due operatori QA.
const db=process.env.QA_EXTRA_DB;
assert.match(db ?? "",/^qa-extra-[a-z0-9-]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}}',db],{encoding:'utf8'}).trim(),'none');
const sql=input=>execFileSync("docker",["exec","-i",db,"psql","-XqAt","-U","supabase_admin","-d","postgres","-v","ON_ERROR_STOP=1"],{input,encoding:"utf8"}).trim();
sql(readFileSync('supabase/migrations/20291216234000_extra_sal_fatture.sql','utf8'));
const ids=Object.fromEntries(['fase','sub','voce','sal','riga','extra','fat'].map(k=>[k,randomUUID()]));
ids.azi="d3000000-0000-4000-a000-000000000001";ids.ord="96cf1789-28b1-403d-9895-9c8d546d9ac5";
const run=(i,q)=>sql("begin; set local role authenticated; set local request.jwt.claim.sub='d3000000-0000-4000-a000-00000000001"+i+"';"+q.replace(/:'(\w+)'/g,(_,k)=>"'"+ids[k]+"'")+";commit;");
run(0,`
insert into order_work_phases(id,company_id,order_id,name) values(:'fase',:'azi',:'ord','Demo extra');
insert into order_work_subphases(id,phase_id,name,position) values(:'sub',:'fase','Extra posa',1);
insert into order_work_phase_voci(id,company_id,order_id,phase_id,subphase_id,descrizione,origine,origine_id,origine_codice) values(:'voce',:'azi',:'ord',:'fase',:'sub','Extra posa','variante',:'sub',:'extra');`);
const read=i=>JSON.parse(run(i,"select coalesce(json_agg(t),'[]') from extra_sal_fatture(:'azi',:'ord',:'extra',true) t"));
const {outputFiles}=await build({stdin:{contents:`import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {SalExtra} from './src/components/orders/SalExtra';
createRoot(document.body).render(<QueryClientProvider client={new QueryClient()}><SalExtra company="${ids.azi}" order="${ids.ord}" extra="${ids.extra}" fatture={true} apri={a=>document.title=a}/></QueryClientProvider>)`,resolveDir:process.cwd(),loader:"tsx"},
plugins:[{name:"isolated",setup(b){
b.onResolve({filter:/^@\/(integrations\/supabase\/client|lib\/campo\/lingua\/LinguaCampo)$/},a=>({path:a.path,namespace:"qa"}));
b.onLoad({filter:/.*/,namespace:"qa"},()=>({contents:"export const useT=()=>s=>s;export const supabase={rpc:async(name,args)=>({data:await window.read(name,args)})}"}))
}}],alias:{"@":process.cwd()+"/src"},define:{"import.meta.env":"{}","process.env.NODE_ENV":'"production"'},jsx:"automatic",loader:{".css":"empty"},bundle:true,write:false});
const browsers=[];
try{
const pages=await Promise.all([chromium,webkit].map(async(engine,i)=>{
 const b=await engine.launch();browsers.push(b);const page=await b.newPage({serviceWorkers:"block"});
 page.setDefaultTimeout(26000);await page.route("**/*",route=>route.abort());
 await page.exposeFunction("read",(name,a)=>{assert.equal(name,'extra_sal_fatture');assert.deepEqual(a,{p_company:ids.azi,p_order:ids.ord,p_extra:ids.extra,p_fatture:true});return read(i)});
 await page.addScriptTag({content:outputFiles[0].text});await page.locator("summary").click();return page;
}));
const both=async s=>{await Promise.all(pages.map(p=>p.getByText(s,{exact:false}).first().waitFor()));console.log("OK",s)};
await both("Nessun documento");
run(0,`insert into sal_records(id,company_id,order_id,numero_sal,data_emissione,stato,importo_totale) values(:'sal',:'azi',:'ord',1,current_date,'bozza',500);
insert into sal_voci(id,sal_id,fase_id,descrizione,importo_contrattuale,percentuale_avanzamento) values(:'riga',:'sal',:'fase','Extra prova',1000,50);
insert into sal_voci_sottofasi(voce_id,sottofase_id,descrizione,percentuale_avanzamento,importo_contrattuale) values(:'riga',:'sub','Extra posa',40,1000);`);
await both("Voce extra · 40%");
run(1,`insert into documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,righe) values(:'fat',:'azi',:'ord','fattura','bozza','QA-1999',1999,jsonb_build_array(jsonb_build_object('id','sal:'||:'sal'||':0')));`);
await both("Fattura QA-1999");
assert.equal(run(0,"select count(*) from extra_sal_fatture(:'azi',:'ord',:'extra',false) where tipo='fattura'"),'0');
assert.equal(run(1,"select count(*) from extra_sal_fatture(gen_random_uuid(),:'ord',:'extra',true)"),'0');
assert.equal(run(1,"select count(*) from extra_sal_fatture(:'azi',gen_random_uuid(),:'extra',true)"),'0');
run(0,"update documenti_fiscali set stato='annullata' where id=:'fat'");
await Promise.all(pages.map(p=>p.getByText('Fattura QA-1999').waitFor({state:'hidden'})));
console.log("OK annullamento");
await Promise.all(pages.map(async(p,i)=>{await p.getByText(i?'Apri SAL':'Fatture commessa').click();assert.equal(await p.title(),i?'sal':'fatture')}));
console.log("OK navigazione");
run(1,`insert into documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,righe) values(gen_random_uuid(),:'azi',:'ord','fattura','bozza','QA-2999',2999,jsonb_build_array(jsonb_build_object('id','fase:'||:'fase'||':voce:'||:'voce')));`);
assert.equal(read(0).find(r=>r.tipo==="fattura").dettaglio,"Voce extra");
run(1,"update sal_voci_sottofasi set sottofase_id=null where voce_id=:'riga'");
assert.equal(read(0).some(r=>r.tipo==="sal"),false);
console.log("OK fattura diretta, controllo azienda e commessa, SAL senza voce corrispondente");
}finally{await Promise.all(browsers.map(b=>b.close()))}
