// Componente reale, risultati di ricerca sintetici, nessuna richiesta esterna.
import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";
import { resolve } from "node:path";
import { globSync } from "node:fs";
import assert from "node:assert/strict";

const css = globSync(resolve(process.env.EIC_DIST_CLONE || "dist", "assets-*/index-*.css"));
assert.equal(css.length, 1);
const mock = {
  "@/hooks/useConsumiMateriali": `
    const saldi = new Map(Array.from({length:20},(_,i)=>[String(i),{riga:String(i),disponibili:i===19?-8:null}]));
    export const useConsumiMateriali=()=>({data:{saldi}});`,
  "./OrderDocumentiFornitore": "export const useFattureFornitoriCommessa=()=>({data:[]})",
  "@/integrations/supabase/client": `
    export const supabase = {from(table) {
      if (table !== "warehouse_stock") throw Error(table);
      return {
        select(s){if(s.includes('cost')) throw Error(s);return this},
        eq(){return this},ilike(){return this},order(){return this},
        limit(){return {data: [
          {id:"a", name:"Tasselli", internal_code:"TAS01", unita_misura:"conf.", quantity_available:15, warehouses:{name:"Centrale"}},
          {id:"b", name:"Tasselli", unita_misura:"pz", quantity_available:50, warehouses:{name:"Deposito B"}}
        ]}}
      }
    }};`,
  "@/lib/campo/lingua/LinguaCampo": "export const useT=()=>s=>s",
};
const bundle = await build({
  write:false, bundle:true, jsx:"automatic", alias:{"@":resolve("src")},
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"contesto",setup(b) {
    b.onResolve({filter:/^(@\/|\.\/OrderDocumentiFornitore$)/}, a=>mock[a.path] ? {path:a.path,namespace:"qa"} : undefined);
    b.onLoad({filter:/.*/,namespace:"qa"},a=>({contents:mock[a.path]}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {useState} from "react";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {PrelievoRendiconto} from "@/components/orders/PrelievoRendiconto";
    import {payloadSalva} from "@/lib/rendiconti/rendicontiGiornalieri";
    import {VerificaChiusuraCommessa} from "@/components/orders/VerificaChiusuraCommessa";
    function Prova(){
      const [riga, set] = useState({categoria:'materiale',descrizione:'Tasselli',quantita:16,unita:'confezioni'});
      window.riga = payloadSalva({righe:[riga]}).righe[0];
      return <PrelievoRendiconto riga={riga} azienda="a" confermato={false} abilitato={true}
        aggiorna={patch=>set({...riga,...patch})}/>;
    }
    createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}><Prova/>
      <VerificaChiusuraCommessa orderId="ordine" magazzino costi={false} apri={tab=>window.tab=tab}
        articoli={[{id:"19", name:"Tasselli da cantiere", unita_misura:"pz"}]}/>
      </QueryClientProvider>);
  `},
});
for (const [motore,width] of [[webkit,375],[chromium,360],[chromium,1280]]) {
  const browser = await motore.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height:812},hasTouch:width<500});
    await page.route("**/*",route=>route.request().url()==="https://test.invalid/" ?
      route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><main style="max-width:320px;padding:12px"></main>'}) : route.abort());
    await page.goto("https://test.invalid/");
    page.on("pageerror", e=>console.error(e.message));
    await page.addStyleTag({path:css[0]});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const pulsante=name=>page.getByRole("button",{name});
    await pulsante("Scarica dal magazzino").click();
    await page.getByLabel("Cerca materiale").fill("Tasselli");
    await expect(pulsante(/Deposito B/)).toBeDisabled();
    await pulsante(/Centrale/).click();
    await expect(page.getByText(/Scarico alla conferma/)).toBeVisible();
    await expect(page.getByText(/TAS01/)).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("16 confezioni > 15 conf.");
    const r=await page.evaluate(()=>window.riga);
    assert.equal(r.prelievo_stock_id,"a");
    assert.match(r.consumo_id,/^[0-9a-f-]{36}$/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await pulsante("Rimuovi collegamento").click();
    await expect(pulsante("Scarica dal magazzino")).toBeVisible();
    assert.equal(await page.evaluate(()=>window.riga.consumo_id),undefined);
    const righe = page.getByRole("listitem");
    await expect(righe).toHaveCount(20);
    await expect(righe.first()).toContainText("8 pz da riconciliare");
    await righe.last().scrollIntoViewIfNeeded();
    await expect(righe.last()).toBeInViewport();
    await pulsante("Controlla i materiali").click();
    assert.equal(await page.evaluate(()=>window.tab),"articoli");
    console.log("PASS chiusura, saldo negativo prioritario e 20 righe navigabili",motore.name(),width);
    console.log("PASS prelievo, confezioni, unità incompatibile, rimozione",motore.name(),width);
  } finally { await browser.close(); }
}
