import {invoke,code,verify} from "./qa-edge-sub-locale.mjs";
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

 const pages=[];
 for(const engine of [chromium,webkit]){
 const browser=await engine.launch();browsers.push(browser);
 const page=await browser.newPage({serviceWorkers:"block"});pages.push(page);
 page.setDefaultTimeout(20000);
 await page.route("**/*",route=>route.abort());
 page.on("pageerror",e=>console.log(e.message.slice(0,100)));
 await page.exposeFunction("invoke",invoke);
 await page.addScriptTag({content:outputFiles[0].text});
 await page.getByLabel(/Ho letto il documento/).click();
 await page.getByText("Accetto e ricevo il codice").click();
 await page.getByLabel("Cifra 1 di 6").waitFor();
 }
 const [a,b]=pages;
 async function enter(p,value){for(const [i,d] of [...value].entries())await p.getByLabel("Cifra "+(i+1)+" di 6").fill(d)}
 await enter(a,code()==="123456"?"123455":"123456");await a.getByText(/codice (non|errato)|tentativ/i).first().waitFor();
 await enter(b,code());await b.getByText("Documento firmato!").waitFor();
 await verify();
 assert.ok((await invoke("fea-verifica-otp",{otp:code()})).data.error);
}finally{await Promise.all(browsers.map(b=>b.close()))}
