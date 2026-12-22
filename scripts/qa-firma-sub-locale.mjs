import {build} from "esbuild";
import {chromium,webkit} from "playwright";
import assert from "node:assert/strict";
const {outputFiles}=await build({
 stdin:{contents:`import {createRoot} from "react-dom/client";
 import {MemoryRouter,Routes,Route} from "react-router-dom";
 import Firma from "./src/pages/public/FirmaDocumento";
 createRoot(document.body).render(<MemoryRouter initialEntries={["/firma/qa"]}><Routes><Route path="/firma/:token" element={<Firma/>}/></Routes></MemoryRouter>)`,resolveDir:process.cwd(),loader:"tsx"},
 plugins:[{name:"isolated",setup(b){
 b.onResolve({filter:/^@\/integrations\/supabase\/client$/},()=>({path:"mock",namespace:"qa"}));
 b.onLoad({filter:/.*/,namespace:"qa"},()=>({contents:"export const supabase={functions:{invoke:(name,{body})=>window.invoke(name,body)}}"}))
 }}],alias:{"@":process.cwd()+"/src"},define:{"import.meta.env":"{}","process.env.NODE_ENV":'"production"'},jsx:"automatic",loader:{".css":"empty"},bundle:true,write:false
});
const browsers=[];
try{
 let replays=0,signed=0,used=false,issued=false;
 const pages=[];
 for(const engine of [chromium,webkit]){
 const browser=await engine.launch();browsers.push(browser);
 const page=await browser.newPage({serviceWorkers:"block"});pages.push(page);
 page.setDefaultTimeout(5000);
 await page.route("**/*",route=>route.abort());
 page.on("pageerror",e=>console.log(e.message.slice(0,100)));
 await page.exposeFunction("invoke",(name,body)=>{
 assert.equal(body.token,"qa");
 if(name==="fea-documento-pubblico")return {data:signed?{already_signed:true}:{request_id:"qa",tipo_documento:"subappalto",tipo_firmatario:"b2b",signer_name:"Test Locale",azienda_nome:"Demo",documento_titolo:"Subappalto QA",status:"pending",expires_at:new Date(Date.now()+3600000).toISOString(),signer_email_mascherata:"qa@example.invalid"}};
 if(name==="fea-genera-otp"){issued=true;return {data:{success:true,gia_inviato:pages.length>1}}}
 if(name==="fea-verifica-otp"){
 if(used)replays++;
 if(!issued||used||body.otp!=="654321")return {data:{error:"Codice non valido"}};
 used=true;return {data:{success:true,sessione_firma:"qa-session"}}
 }
 if(name==="fea-completa-firma"&&used&&!signed&&body.sessione_firma==="qa-session"){signed++;return {data:{success:true}}}
 throw Error(name)
 });
 await page.addScriptTag({content:outputFiles[0].text});
 await page.getByLabel(/Ho letto il documento/).click();
 await page.getByText("Accetto e ricevo il codice").click();
 await page.getByLabel("Cifra 1 di 6").waitFor();
 }
 const [a,b]=pages;
 async function enter(p,value){for(const [i,d] of [...value].entries())await p.getByLabel("Cifra "+(i+1)+" di 6").fill(d)}
 await enter(a,"123456");await a.getByText(/Codice non valido/i).first().waitFor();assert.equal(signed,0);
 await enter(b,"654321");await b.getByText("Documento firmato!").waitFor();
 await enter(a,"654321");await a.getByText(/Codice non valido/i).first().waitFor();
 assert.equal(replays,1);assert.equal(signed,1);
 console.log("OK OTP simulato, errore, successo WebKit e riuso Chromium respinto");
}finally{await Promise.all(browsers.map(b=>b.close()))}
