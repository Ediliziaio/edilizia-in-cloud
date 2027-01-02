// node scripts/silvio/verifica-tour.mjs
// Test isolato del componente reale, con controlli di prova e rete disabilitata.
import { build } from "esbuild";
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const output = mkdtempSync(join(tmpdir(),"eic-tour-"));
execFileSync("node_modules/.bin/tailwindcss",["-i","src/index.css","-o",join(output,"tour.css"),"--content","src/components/silvio/*.tsx","--minify"]);
const js = (await build({stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {createRoot} from "react-dom/client";
import {AssistenteVisivo} from "@/components/silvio/AssistenteVisivo";
const root=createRoot(document.getElementById("root"));
window.ritardo=(pagina,pronta)=>root.render(<><main>
  <h1>Pagina di prova</h1>
  {pronta && <><input type="search"/><table style={{height:3200}}><tbody><tr><td>Riga</td></tr></tbody></table></>}
</main><AssistenteVisivo key={pagina} disponibile pagina={pagina}/></>);
window.fattura=()=>root.render(<><main>
  <DropdownMenu modal={false}>
    <DropdownMenuTrigger data-silvio-passo="nuovo-documento">Nuovo documento</DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuItem data-silvio-passo="nuova-fattura" onSelect={()=>window.bozza=true}>Fattura (TD01)</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</main><AssistenteVisivo key="fattura" disponibile pagina="/azienda/documenti"/></>);
window.mostra=(pagina)=>root.render(<><main>
  <h1>Pagina di prova</h1>
  <input type="search" defaultValue="Dato da non ripetere"/>
  <select><option>Opzione 1</option><option>Opzione 2</option></select>
  <input type="date"/>
  <table><thead><tr><th>Risultati</th></tr></thead></table>
  <form><input type="password"/><button>Invia</button></form>
</main><AssistenteVisivo key={pagina} disponibile pagina={pagina}/></>);`},
jsx:"automatic",bundle:true,write:false,define:{"process.env.NODE_ENV":'"production"'}})).outputFiles[0].text;
const paths = ["/azienda/ordini","/azienda/magazzino","/azienda/clienti/nuovo","/azienda/impostazioni","/azienda/cruscotto","/azienda/documenti","/admin/aziende","/agenzia/clienti","/campo/calendario","/tecnico/agenda","/cliente/ordini","/partner","/produttore","/dipendente","/commercialista"];
const browser = await chromium.launch();
try {
  for (const width of [1280,390]) {
    const page = await browser.newPage({viewport:{width,height:820}});
    const errori=[];
    page.on("pageerror",e=>{errori.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(4000);
    await page.route("**/*",r=>r.abort());
    await page.route("https://tour.invalid/",r=>r.fulfill({contentType:"text/html",body:'<!doctype html><div id="root"></div>'}));
    await page.goto("https://tour.invalid/");
    await page.addStyleTag({content:readFileSync(join(output,"tour.css"),"utf8")+
      'main{padding:80px 20px;max-width:680px}main>*{display:block;width:100%;margin-bottom:20px;min-height:44px;border:1px solid grey}'});
    await page.addScriptTag({content:js});
    for (const path of paths) {
      await page.evaluate(p=>window.mostra(p),path);
      await page.getByRole("button",{name:"Guida interattiva"}).click();
      await page.getByRole("button",{name:/Esplora la pagina/}).click();
      const pannello=page.getByRole("complementary");
      for(let n=1;n<=5;n++){
        await pannello.getByText("Passo "+n+" di 5",{exact:true}).waitFor();
        await page.locator("[data-silvio-luce]").waitFor();
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
        const esito=await page.evaluate(()=>{
          const panel=document.querySelector("aside[data-silvio-ui]");
          const b=panel.getBoundingClientRect();
          const t=document.querySelector("[data-silvio-luce]").getBoundingClientRect();
          return b.left>=0 && b.right<=innerWidth && b.bottom<=innerHeight+1 && b.top>=0 &&
            (b.left>=t.right || b.right<=t.left || b.top>=t.bottom || b.bottom<=t.top) &&
            !panel.textContent.includes("Dato da non ripetere");
        });
        assert.ok(esito,path+" "+width+" passo "+n);
        await pannello.getByText(n===5?"Fine":"Avanti",{exact:true}).click();
      }
      assert.equal(await page.locator("[data-silvio-luce]").count(),0);
    }
    for (const path of ["/azienda/clienti", ...["sicurezza-privacy","calendari-lavori","categorie-costi","fornitori"].map(p=>"/azienda/impostazioni/"+p)]) {
      await page.evaluate(p=>window.ritardo(p,false),path);
      await page.getByRole("button",{name:"Guida interattiva"}).click();
      await page.getByText("1 passo",{exact:true}).waitFor();
      await page.evaluate(p=>window.ritardo(p,true),path);
      await page.getByText("3 passi",{exact:true}).waitFor();
      await page.getByRole("button",{name:/Esplora la pagina/}).click();
      for (let i=1;i<=3;i++) {
        const card = page.getByRole("complementary");
        await card.getByText("Passo "+i+" di 3").waitFor();
        await page.locator("[data-silvio-luce]").waitFor();
        // Misura pannello ed evidenza nello stesso fotogramma, dopo il riposizionamento.
        const [a,b]=await page.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return ["aside[data-silvio-ui]", "[data-silvio-luce]"].map(selector =>
            document.querySelector(selector)?.getBoundingClientRect().toJSON());
        });
        assert.ok(a && b && (a.x+a.width<=b.x || a.x>=b.x+b.width || a.y+a.height<=b.y || a.y>=b.y+b.height),path+" "+width+" "+i);
        await card.getByText(i===3?"Fine":"Avanti",{exact:true}).click();
      }
    }
    await page.evaluate(()=>window.fattura());
    await page.getByRole("button",{name:"Guida interattiva"}).click();
    await page.getByRole("button",{name:"Creare una fattura"}).click();
    const card = page.getByRole("complementary");
    assert.equal(await card.getByRole("button",{name:"Avanti",exact:true}).count(),0);
    await page.getByRole("button",{name:"Nuovo documento"}).click();
    await card.getByText("Passo 2 di 2").waitFor();
    await page.getByRole("menuitem",{name:"Fattura (TD01)"}).waitFor();
    await card.getByText("Fine",{exact:true}).click();
    await card.waitFor({state:"detached"});
    await page.getByRole("menuitem").waitFor({state:"hidden"});
    assert.equal(await page.evaluate(()=>!!window.bozza),false);
    assert.deepEqual(errori,[]);
    console.log(width,paths.length,"pagine di prova",paths.length*5,"passaggi, 5 caricamenti differiti, 1 menu TD01");
    await page.close();
  }
} finally { await browser.close(); }
