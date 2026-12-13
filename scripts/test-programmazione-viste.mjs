// Esecuzione locale: node scripts/test-programmazione-viste.mjs file.css [cartella schermate]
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
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import Periodo from "@/components/programmazione/ProgrammazionePeriodo";
import Mappa from "@/components/programmazione/VistaMappa";
import Persone from "@/components/programmazione/VistaPersone";
import Orari from "@/components/programmazione/VistaGiorno";
const giorno="2026-12-14"
const nomi=["Mario Bianchi","Anna Ferri","Paolo Sala","Luisa Conti","Davide Riva","Renzo Verdi"];
const persone=window.persone=nomi.map((n,id)=>({id:String(id),nome:n.split(" ")[0],cognome:n.split(" ")[1],operaio:true,ruolo:"operaio"}));
const personaDi=new Map(persone.map(p=>[p.id,p]));
const squadraDellaPersona=new Map(persone.map((p,k)=>[p.id,{id:k<3?"a":"b",nome:k<3?"Posa":"Finiture"}]));
const nome=["Residenza Tigli","Villa Fontana","Condominio Aurora","Cascina Verde","Via Venezia"];
const mode=location.pathname.slice(1);
const quanti=Number(location.search.slice(1))||5;
const giorni=window.piani={};
for(let d=0;d<18;d++){
 const data="2026-12-"+String(14+d);
 const interventi=Array.from({length:quanti},(_,k)=>({id:"i"+k+"-"+d,orderId:"o"+k,tipo:"commessa",codice:"C-"+(100+k),titolo:nome[k]||"Cantiere "+(k+1),indirizzo:"Via Milano "+(k+1),punto:{lat:45.44+(k%10)*0.004,lng:9.16+Math.floor(k/10)*0.006},inizio:k<3?"08:00":"14:00",fine:k<3?"12:00":"17:00",persone:k===0?["0","1"]:k===1?["2"]:k===2?[]:k===3?["3","4"]:["5"],capoId:null,mezzi:[],note:null})).filter((i,k)=>mode==="mappa"||d===0||((k+d)%3!==0&&d%7<5));
 giorni[data]={giorno:data,interventi,versione:1}
}
const verifica=async gs=>({versioni:Object.fromEntries(gs.map(g=>[g.giorno,giorni[g.giorno]?.versione??0])),precedenti:Object.fromEntries(gs.map(g=>[g.giorno,giorni[g.giorno]??{giorno:g.giorno,interventi:[]}])),problemi:[]})
function App(){
 const [vista,vedi]=useState(mode),[rev,aggiorna]=useState(0);
 window.vedi=vedi;
 const props={companyId:"azienda",giorno,persone,personaDi,squadraDellaPersona,mezzoDi:new Map(),utenteAPersona:new Map(),merce:[],giornata:giorni[giorno],puntoDi:i=>i.punto,onApri:()=>{},onNodoGriglia:()=>{}};
 if(vista==="mappa")return <Mappa {...props}/>;
 if(vista==="persone")return <Persone {...props}/>;
 if(vista==="orari")return <Orari {...props}/>;
 return <Periodo {...props} key={vista} modo={vista} nelDatabase cambiaData={()=>{}} onApriGiorno={()=>{}} onVerificaGiorni={verifica} onSalvaGiorni={async gs=>{
 const versioni={}; for(const g of gs){versioni[g.giorno]=(giorni[g.giorno]?.versione??0)+1;giorni[g.giorno]={...g,versione:versioni[g.giorno]}}
 aggiorna(rev+1);return {versioni}
 }}/>
}
createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>);
`,
  },
  plugins: [
    {
      name: "fixture",
      setup(ctx) {
        ctx.onResolve(
          {
            filter:
              /\/(useCompanyBase|useOperai|useProgrammazioneGiornata|usePermissions|useRisorseMappa|useStradeGiri|AuthContext|LinguaCampo|useCruscottoProgrammazione|caricaSfondo|servizio|supabase\/client)$/,
          },
          (a) => ({ path: a.path, namespace: "mock" }),
        );
        ctx.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
          contents: `
export const useGiornatePreparate=(_,giorni)=>giorni.map(giorno=>({giorno,giornata:window.piani[giorno]??null,versione:window.piani[giorno]?.versione??0})),
usePermissions=()=>({canViewOrders:true,canEditOrders:true,canViewCalendar:true,canViewPersone:true,canViewAllTeamCalendar:true}),
useAuth=()=>({user:{id:"u"},effectiveCompany:{id:"azienda"}}),useCompanyBase=()=>null,oggiRoma=()=>"2026-12-13",
useRisorseMappa=()=>({persone:window.persone,mezzi:[],personePronte:true,mezziPronti:true}),
useStradeGiri=()=>[],useCruscottoProgrammazione=()=>({isError:true}),supabase={},useT=()=>s=>s,
preparaSfondoMappa=()=>{},caricaSfondoVettoriale=()=>{},fonteCartografica="leaflet",stileMappa=null,tilesMappa=null,servizioMappa=async()=>{throw Error("Cartografia disattivata nella simulazione")};
`,
        }));
      },
    },
  ],
});
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch({ timeout: 18000 });
  try {
    for (const width of engine === chromium ? [375, 1280] : [375]) {
      const page = await browser.newPage({
        locale: "it-IT",
        viewport: { width, height: 900 },
      });
      const errors = [];
      page.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      page.setDefaultTimeout(5000);
      await page.route("**/*", (route) =>
        route.request().isNavigationRequest()
          ? route.fulfill({
              contentType: "text/html",
              body: "<!doctype html><main style='padding:10px'></main>",
            })
          : route.abort(),
      );
      async function apri(nome) {
        await page.goto("http://localhost/" + nome);
        await page.addStyleTag({ content: css });
        for (const f of bundle.outputFiles)
          if (f.path.endsWith(".css"))
            await page.addStyleTag({ content: f.text });
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        await page.locator("main > *").first().waitFor();
      }
      async function prova(nome) {
        await page.waitForTimeout(300);
        assert.ok(
          await page.evaluate(() => document.body.innerText.trim().length > 20),
          nome,
        );
        const extra = await page.evaluate(
          () => document.body.scrollWidth - innerWidth,
        );
        console.log(engine.name(), width, nome, "overflow", extra);
        if (out && engine === chromium)
          await page.screenshot({
            path: out + "/" + nome + "-" + width + ".png",
            fullPage: true,
          });
        assert.ok(extra <= 1, nome);
      }
      await apri("settimana");
      await prova("settimana");
      if (width === 1280) {
        await page
          .getByLabel("Residenza Tigli 2026-12-14 08:00")
          .dragTo(page.getByRole("button", { name: "Mer 16" }));
        await page.getByText(/La destinazione contiene già questa attività/).waitFor();
        assert.equal(await page.getByRole("dialog").count(), 0);
        assert.equal(await page.evaluate(() => window.piani["2026-12-14"].versione), 1);
        await page
          .getByLabel("Residenza Tigli 2026-12-14 08:00")
          .dragTo(page.getByRole("button", { name: "Gio 17" }));
        await page.getByRole("dialog").waitFor();
        await page.getByText("Annulla", { exact: true }).click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(
          await page.evaluate(() => window.piani["2026-12-14"].versione),
          1,
        );
      }
      await page.getByLabel("Residenza Tigli 2026-12-14 08:00").click();
      await page.getByLabel("Cosa spostare").selectOption("0");
      await page.getByLabel("Villa Fontana 2026-12-14 08:00").click();
      await page.getByText("Conferma operazione del periodo").click();
      await page.getByText("Annulla ultima operazione del periodo").waitFor();
      assert.deepEqual(
        await page.evaluate(() =>
          window.piani["2026-12-14"].interventi
            .slice(0, 2)
            .map((i) => i.persone),
        ),
        [["1"], ["2", "0"]],
      );
      await page.getByLabel("Righe della settimana").selectOption("squadre");
      await prova("squadre");
      await page.getByLabel("Righe della settimana").selectOption("persone");
      await prova("persone-settimana");
      for (const v of ["persone", "orari", "mese", "mappa"]) {
        await page.evaluate((v) => window.vedi(v), v);
        await prova(v);
        if (v === "persone" && width === 375) {
          const scheda = page
            .getByText("Mario Bianchi", { exact: true })
            .locator("../../..");
          await scheda
            .getByText("Villa Fontana", { exact: true })
            .first()
            .waitFor();
        }
        if (v === "mappa") {
          await page.getByLabel("Cerca tappe sulla mappa").fill("Fontana");
          await page
            .getByTitle(/Mario Bianchi/)
            .first()
            .waitFor({ state: "attached" });
        }
      }
      for (const n of [10, 50, 100]) {
        await apri("mappa?" + n);
        await page.locator(".leaflet-container").waitFor();
        await prova("mappa" + n);
        await page.getByLabel("Cerca tappe sulla mappa").fill("Fontana");
        await page
          .getByRole("region", { name: "Cantieri e tappe della mappa" })
          .getByRole("button", { name: /Villa Fontana/ })
          .waitFor();
        assert.equal(
          await page.getByRole("button", { name: /Residenza Tigli/ }).count(),
          0,
        );
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
