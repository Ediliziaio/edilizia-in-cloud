// Componenti reali, dati di esempio, nessun accesso alla rete o alle aziende.
import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";
import { globSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const css = globSync("dist/assets-*/index-*.css");
assert.equal(css.length,1,"Eseguire prima la build locale");
const bundle = await build({
  write:false, loader:{".css":"empty"}, bundle:true, jsx:"automatic",
  alias:{"@":resolve("src")},
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"italiano",setup(b){
    b.onResolve({filter:/^https:.*(pdf-lib|fontkit)@/},a=>b.resolve(a.path.includes("pdf-lib")?"pdf-lib":"fontkit",{kind:a.kind,resolveDir:process.cwd()}));
    b.onResolve({filter:/LinguaCampo$/},a=>({path:a.path,namespace:"test"}));
    b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:'export const useT=()=>s=>s;export const useLinguaCampo=()=>({lingua:{codice:"it"}})'}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {VistaModulo} from "@/components/settings/AnteprimaModuloDialog";
    import {GuidaCampo} from "@/components/settings/GuidaCampo";
    import {SCHEMA_COME_OGGI} from "./supabase/functions/_shared/moduliCantiere";
    const schema={...SCHEMA_COME_OGGI, dal_cantiere:true, titolo:"Collaudo posa",voci:["Controllo guarnizioni"],
      campi:[{chiave:"pezzi",etichetta:"Pezzi posati",tipo:"number",unita:"pz",livello:"rapportino",chi:"tutti",quando:"sempre",stampa:"cliente"}]};
    const root=createRoot(document.getElementById("prova"));
    window.apri=tipo=>root.render(<>
      <GuidaCampo regole={{chiCompila:"ognuno",oreDalle:"capo"}} applica={v=>window.bozza=v} disabled={false} riepilogo={v=>[v.chiCompila,v.oreDalle]}/>
      <VistaModulo key={tipo} schema={schema} tipo={tipo} />
    </>);
    window.apri("rapportino");
  `},
});
for (const [motore,width] of [[chromium,1366],[webkit,375]]) {
  const browser=await motore.launch();
  try {
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<500});
    const errori=[];
    page.on("pageerror",e=>errori.push(e.message));
    await page.route(/^https?:/,route=>{errori.push("Richiesta esterna");return route.abort()});
    await page.setContent('<meta name="viewport" content="width=device-width"><main id="prova" style="padding:12px;max-width:420px"></main>');
    await page.addStyleTag({path:css[0]});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const premi=name=>page.getByRole("button",{name,exact:true}).click({timeout:5000});
    await premi("Configurazione guidata");
    await premi("Il responsabile compila per la squadra");
    await premi("Avanti");
    await premi("Il capo controlla le ore timbrate");
    await premi("Avanti");
    await premi("Applica alla bozza");
    assert.deepEqual(await page.evaluate(()=>window.bozza),{chiCompila:"capo",oreDalle:"timbrature"});
    await page.getByRole("spinbutton").fill("42");
    await premi("In ufficio");
    await expect(page.getByText(/42 pz/)).toBeVisible();
    for(const tipo of ["rapportino","verbale"]){
      if(tipo==="verbale"){
        await page.evaluate(()=>window.apri("verbale"));
        await expect(page.getByText("Controllo guarnizioni")).toBeVisible();
        await expect(page.getByText("Ore",{exact:true})).toHaveCount(0);
      }
      await premi("Nel PDF");
      const link=page.getByRole("link",{name:"Scarica PDF di prova"});
      await expect(link).toBeVisible({timeout:15000});
      assert.equal(await link.evaluate(async a=>(await (await fetch(a.href)).blob()).slice(0,5).text()),"%PDF-");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    assert.deepEqual(errori,[]);
    console.log("OK",motore.name(),width,"guida, 42 pz, ufficio, due PDF, larghezza, zero richieste esterne");
  } finally {await browser.close()}
}
