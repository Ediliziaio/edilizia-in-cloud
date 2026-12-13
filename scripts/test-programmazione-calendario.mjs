// Esecuzione locale: node scripts/test-programmazione-calendario.mjs file.css [cartella schermate]
import { chromium, webkit } from "@playwright/test";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(process.argv[2], "utf8");
const out = process.argv[3];
const bundle = await build({
  bundle: true,
  write: false,
  outfile: "planner.js",
  loader: { ".png": "dataurl" },
  jsx: "automatic",
  alias: { "@": process.cwd() + "/src" },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env": "{}",
    "import.meta.hot": "false",
  },
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import {createRoot} from "react-dom/client";
import {useState} from "react";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {ProgrammazioneCalendarioContext, useRiepilogoProgrammazione} from "@/hooks/useProgrammazioneCalendario";
import {ProgrammaDelGiorno, StatoProgrammazione, StrisciaProgrammazione} from "@/components/programmazione/ProgrammazioneNelCalendario";
const day = new Date(2026,11,14,12);
function Test(){
  const [scope,setScope]=useState("team");
  const q=useRiepilogoProgrammazione("a","2026-01-01","2026-12-31",true,scope);
  return <ProgrammazioneCalendarioContext.Provider value={q.data??null}>
    <button className="mb-3 min-h-11 rounded border px-3" onClick={()=>setScope("personal")}>Il mio calendario</button>
    <StatoProgrammazione stato={q}/>
    <StrisciaProgrammazione giorno={day}/>
    <div className="mt-4"><ProgrammaDelGiorno giorno={day}/></div>
  </ProgrammazioneCalendarioContext.Provider>;
}
createRoot(document.querySelector("main")).render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><Test/></QueryClientProvider></MemoryRouter>);
`,
  },
  plugins: [{
    name:"dati-locali",
    setup(ctx){
      ctx.onResolve({filter:/\/(AuthContext|usePermissions|supabase\/client)$/},a=>({path:a.path,namespace:"mock"}));
      ctx.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
        export const useAuth=()=>({user:{id:"u"},effectiveCompany:{id:"a"}}),
        usePermissions=()=>({canViewOrders:true,canViewAllTeamCalendar:true,canViewCalendar:true});
        let offline=true;
        const interventi=["Villa Fontana","Residenza Tigli"].map((titolo,id)=>({titolo,id,inizio:"08:00",fine:"12:00",persone:["Mario Rossi"],esterni:[],mezzi:[]}));
        export const supabase={rpc:(name,p)=>({setHeader:()=>({abortSignal:async()=>{
          if(offline){offline=false;return {error:{code:"offline"}}}
          if(p.p_al!=="2026-12-31")return {data:[]};
          return {data:[{giorno:"2026-12-14",stato:"pubblicata",numeroPersone:p.p_personale?1:2,interventi:p.p_personale?interventi.slice(0,1):interventi}]};
        }})})};
      `}));
    },
  }],
});
for(const engine of [chromium,webkit]){
  const browser=await engine.launch({timeout:20000});
  try {
    for(const width of [375,1280]){
      const page=await browser.newPage({viewport:{width,height:800},locale:"it-IT"});
      page.setDefaultTimeout(9000);
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.route("**/*",route=>route.request().isNavigationRequest()
        ?route.fulfill({contentType:"text/html",body:"<!doctype html><main style='padding:12px'></main>"})
        :route.abort());
      await page.goto("http://localhost/calendario");
      await page.addStyleTag({content:css});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      async function verifica(stato){
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        if(out && engine===chromium) await page.locator("main").screenshot({path:out+"/"+stato+"-"+width+".png"});
      }
      await page.getByRole("alert").waitFor();
      assert.equal(await page.getByText(/nessun intervento/i).count(),0);
      await verifica("errore");
      await page.getByText("Riprova").click();
      await page.getByText(/2 persone/).waitFor();
      await page.getByText("Residenza Tigli").waitFor();
      await verifica("squadra");
      await page.getByText("Il mio calendario").click();
      await page.getByText("Villa Fontana").waitFor();
      assert.equal(await page.getByText("Residenza Tigli").count(),0);
      assert.match(await page.getByText("Apri la programmazione",{exact:true}).getAttribute("href"),/giorno=2026-12-14/);
      await verifica("personale");
      assert.deepEqual(errors,[]);
      console.log(engine.name(),width,"errore, riprova, squadra e personale OK");
      await page.close();
    }
  } finally {await browser.close()}
}
