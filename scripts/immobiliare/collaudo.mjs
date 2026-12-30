// Dalla radice del progetto. Componenti reali, dati sintetici e servizi isolati.
import { build } from "esbuild";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
const out = resolve(process.argv[2] || "tmp/collaudo-immobiliare");
mkdirSync(out,{recursive:true});
const demo = execFileSync(process.execPath,["scripts/immobiliare/anteprima.mjs"],{encoding:"utf8"});
writeFileSync(out+"/Simulazione.html",demo);
const servizi = {
  useGeneraleInvestitori:`const fonti=[{id:"b",tipo:"prestito",nome:"Prestito demo",dataInizio:"2027-01-01",scadenza:"2027-09-10",impegno:500000,tassoPct:10,speseIniziali:1200}];
  export const useGeneraleInvestitori=()=>({...globalThis.controlli,fonti,movimenti:[],verifichePiano:[],oggi:"2026-12-30",pianoInBozza:true}),useFontiGenerale=()=>({data:fonti}),useMovimentiFonti=()=>({data:[]})`,
  useGeneraleUnita:'export const useUnitaGenerale=()=>({data:{permessi:{importi:true},unita:[{orderId:"A3",stato:"libera",mq:100,tipologia:"Alloggio"}]}})',

  LinguaCampo:'export const intlCampo=()=>"it-IT", useT=()=> (s,p)=>s.replace(/{(.*?)}/g,(_,k)=>p?.[k]??k)',
  SuperficieAMano:'export const SuperficieAMano=()=>null',
  useGeneralePiano:'export const useModificaVoce=()=>({})',
  useColonneTabella:'export const useColonneTabella=(_,colonne)=>({colonne})',
  SceltaColonne:'export const SceltaColonne=()=>null',
  AuthContext:'export const useAuth=()=>({user:{id:"me"}})',
  usePermissions:'export const usePermissions=()=>({canEditOrders:true})',
  LinkedTasks:'export const LinkedTasks=()=>null',
  TaskDialog:'export const TaskDialog=p=><output>{p.anomaliaCommessa.titolo} · {p.anomaliaCommessa.scadenza} · {p.defaultOrderId} · {p.defaultAssignedTo}</output>',
};
const bundle = await build({bundle:true,write:false,outdir:out,jsx:"automatic",alias:{"@":resolve("src")},
 define:{"process.env.NODE_ENV":'"production"'},
 plugins:[{name:"offline",setup(b){
 b.onResolve({filter:/.*/},a=>{const path=a.path.split("/").pop();if(Object.hasOwn(servizi,path))return {path,namespace:"demo"}});
 b.onLoad({filter:/.*/,namespace:"demo"},a=>({contents:servizi[a.path],loader:"jsx",resolveDir:process.cwd()}));
 }}],
 stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
import ControlliSviluppo from "@/components/orders/generali/ControlliSviluppo";
import {ProvaCopertura} from "@/components/orders/generali/piano/ProvaCopertura";
import {createRoot} from "react-dom/client";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {QuadroPrevisionale} from "@/components/orders/generali/design/QuadroPrevisionale";
import {CollegaVarianti} from "@/components/orders/generali/piano/CollegaVarianti";
import "@/components/orders/generali/piano/direzione.css";
import {CoperturaPiano} from "@/components/orders/generali/piano/CoperturaPiano";
import {CassaIndicatori} from "@/components/orders/generali/piano/CassaIndicatori";
import AttivitaVerifica from "@/components/orders/generali/AttivitaVerifica";
import {numeriOperazione} from "@/lib/orders/generali/numeriOperazione";
import {riconciliaExtra} from "@/lib/orders/generali/collegamentiVarianti";
import {calcolaPianoEconomico} from "@/lib/orders/generali/pianoConti";
const titolo="Riscaldamento a pavimento";
const dati={permessi:{importi:true,costi:true},varianti:[{id:"v1",titolo,orderId:"A3",importo:50000,costoPrevisto:30000,stato:"accettata"}]};
const base={tipo:"costo",categoria:"costruzione",mese:"2027-01",durataMesi:1,figliaId:null,categorieCosto:[],aFinire:null,nota:null,ordine:0,origineId:null};
const voci=[{...base,id:"a",descrizione:"Costruzione",importo:800000},{...base,id:"b",tipo:"ricavo",categoria:"vendite",mese:"2027-12",descrizione:"Vendite",importo:1000000},
 {...base,id:"c",descrizione:titolo,figliaId:"A3",importo:30000},{...base,id:"d",tipo:"ricavo",categoria:"vendite",mese:"2027-12",descrizione:titolo,figliaId:"A3",importo:50000}];
const riscontro=riconciliaExtra(dati,voci,[{id:"f",rifId:"f",tipo:"costo",fonte:"spesa",chiave:"f",orderId:"A3",categoria:null,data:"2027-01-03",descrizione:titolo,importo:20000,voceId:null}]);
const piano=calcolaPianoEconomico({oggi:"2027-02-01",generaleId:"G",immobiliare:true,figlie:[{id:"A3",nome:"A3",importo:null}],voci,righe:riscontro.righe,incassi:[],pagamenti:[{rigaId:"f",data:"2027-01-15",importo:8000,fonte:"spesa",tipo:"costo"}],dateUscite:{movimenti:new Map(),scadenze:new Map([["f",[{mese:"2027-03",peso:1}]]])}});
const n=numeriOperazione({venditaPrevista:1050000,costiPrevisti:830000,venduto:250000,speso:20000,superficie:{mq:400,fonte:"unita",unitaContate:4},sviluppo:{mqConfermati:100,pianoCompleto:true}});
globalThis.controlli={controlloPiano:{piano,voci,reale:{permessi:{costi:true,importi:true}},inVista:{numero:1}}};
createRoot(document.querySelector("main")).render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
<h1 className="text-xl font-semibold">Residenza · Collaudo locale</h1>
<QuadroPrevisionale n={n} sviluppo incassato={50000} etichettaVendita="Confermate" pagatiCosti={8000}/>
<ControlliSviluppo r={{generale:{id:"G"}}} telefono={innerWidth<600} modifica/>
<CollegaVarianti {...{dati,voci,piano,riscontro}} modifica generale="G" versione="1"/>
<AttivitaVerifica generale={{id:"G"}} anomalie={["A3 · verificare saldo rogito"]} oggi="2026-12-30"/>
<ProvaCopertura id="G" piano={piano}/>
{innerWidth<600 ? <CoperturaPiano piano={piano}/> : <CassaIndicatori piano={piano} conUnita scenario={{prezzoPct:0,costiPct:0,ritardoMesi:0}} onScenario={()=>{}}/>}
</QueryClientProvider></MemoryRouter>);
`}});
const css=execFileSync("node_modules/.bin/tailwindcss",["--content","src/components/orders/generali/**/*.tsx","-i","-"],{input:"@tailwind base;@tailwind components;@tailwind utilities;",encoding:"utf8"});
for(const [engine,width] of [[chromium,1440],[webkit,375],[chromium,768],[chromium,1920]]){
 const browser=await engine.launch();
 try {
 const page=await browser.newPage({viewport:{width,height:900},isMobile:width===375,hasTouch:width===375});
 page.on("pageerror",e=>console.error(e.message));
 page.setDefaultTimeout(30000);
 await page.route("**/*",route=>route.abort());
 await page.setContent(demo);
 for(let i=0;i<4;i++){
 await page.locator('label[for="s'+i+'"]').click();
 const panel=page.locator("#p"+i);
 assert(await panel.isVisible());
 await panel.locator("summary").first().click();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><main class="generale-design space-y-4 max-w-6xl mx-auto p-4"></main>');
 await page.addStyleTag({content:css+readFileSync("src/components/orders/generali/design/commessa-generale.css","utf8")+bundle.outputFiles.find(f=>f.path.endsWith(".css")).text+
 "body{font-family:system-ui,sans-serif}:root{--input:214 32% 80%;--border:214 32% 91%;--primary:214 70% 30%;--primary-foreground:0 0% 100%;--muted-foreground:215 20% 40%;--foreground:215 60% 19%;--muted:214 32% 94%;--background:0 0% 100%;--card:0 0% 100%}"});
 await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js")).text});
 const apri=page.getByText(/Varianti e calendario/);
 assert.equal(await apri.evaluate(el=>getComputedStyle(el).listStyleType),"none");
 await apri.focus();
 await page.keyboard.press("Enter");
 assert(await apri.evaluate(el=>el.parentElement.open));
 await page.keyboard.press("Space");
 assert(await apri.evaluate(el=>!el.parentElement.open));
 await apri.click();
 await page.getByText(/Registrazioni · 1/).click();
 const testo=await page.locator("main").innerText();
 assert(testo.includes("4 unità")&&testo.includes("8.000")&&testo.includes("10.000")&&testo.includes("220.000"),testo.slice(0,800));
 const btn=page.getByRole("button",{name:"Assegna e fissa scadenza"});
 assert(await btn.isDisabled());
 await page.locator("select").first().selectOption({index:1});
 await btn.click();
 assert((await page.locator("output").first().innerText()).includes("2027-01-02 · G · me"));
 const capitale=page.getByLabel(/Capitale iniziale disponibile/);
 await capitale.fill("-1");
 assert.equal(await capitale.getAttribute("aria-invalid"),"true");
 await capitale.fill("100000");
 assert.equal(await capitale.getAttribute("aria-invalid"),"false");
 assert((await page.locator("section.uv-direzione").innerText()).includes("730.000"));
 await page.getByText(/verifiche · Verifica il rimborso/).click();
 assert((await page.locator("main").innerText()).includes("10/09/2027"));
 await page.getByLabel(/Simula anche gli impegni/).check();
 await page.getByLabel(/Ricalcola interessi/).check();
 await page.getByLabel(/Interessi residui/).selectOption("trimestrale");
 assert((await page.locator("main").innerText()).includes("Variazione costi"));
 await page.getByLabel(/Ritarda tutte/).selectOption("3");
 await page.getByText(/Controlla i saldi mensili/).click();
 assert((await page.locator("main").innerText()).includes("mar 2028"));
 if(width===375) assert(await page.getByText(/Flusso di piano/).first().isVisible());
 await page.screenshot({path:out+"/"+width+".png",fullPage:true});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), "Overflow "+width);
 console.log(engine.name(),width,"OK");
 }finally{await browser.close()}
}
