// Componente reale, dati sintetici e rete disabilitata. Nessuna scrittura.
import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";
import { reteLocale, origin } from "./rete_demo2.mjs";
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const clone=process.argv.includes("--clone") ? JSON.parse(readFileSync(0,"utf8")) : null;
const css = globSync(resolve(process.env.EIC_DIST_CLONE || "dist", "assets-*/index-*.css"));
assert.equal(css.length,1,"Eseguire prima la build locale");
const bundle = await build({
  write:false, loader:{".css":"empty"}, bundle:true, jsx:"automatic", alias:{"@":resolve("src")},
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"scorte-locali",setup(b){
    if (clone) b.onResolve({filter:/^@\/integrations\/supabase\/client$/},a=>({path:a.path,namespace:"clone"}));
    b.onLoad({filter:/.*/,namespace:"clone"},()=>({resolveDir:process.cwd(),contents:`
      import {createClient} from "@supabase/supabase-js";
      export const supabase=createClient("https://demo2.invalid","demo2-local-only",{auth:{persistSession:false,autoRefreshToken:false}});
      window.login=credentials=>supabase.auth.signInWithPassword(credentials).then(r=>{if(r.error) throw r.error});
    `}));
    b.onResolve({filter:/^@\/(lib\/campo\/lingua\/LinguaCampo|integrations\/supabase\/client)$/},a=>({path:a.path,namespace:"test"}));
    b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`
      export const useT=()=> (s,d)=>s.replace(/[{](\\w+)[}]/g,(_,k)=>d[k]);
      export const supabase={from(){return this}, select(){return this},eq(){return this},
        ilike(){return this},order(){return this},range(){return Promise.resolve({data:window.deposito})}};
    `}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {ScortaCondivisa} from "@/components/acquisti/ScortaCondivisa";
    const r={order_item_id:"1",order_id:"a",commessa:"Residenza Via delle Magnolie",name:"QA-Viti",
      unita_misura:"pz",previsto:100,ordinato:20,in_bozza:0,residuo:80,eccedenza:0,stato:"da_ordinare"};
    window.mostra=azienda=>createRoot(document.getElementById("prova")).render(<QueryClientProvider client={new QueryClient()}>
      <ScortaCondivisa azienda={azienda} righe={[r]}/></QueryClientProvider>);
  `},
});
for (const [motore,width] of [[webkit,375],[chromium,360],[chromium,1280]]) {
  const browser=await motore.launch();
  try {
    const page=await browser.newPage({viewport:{width,height:760},hasTouch:true});
    if (clone) {
      await reteLocale(page,clone.name);
      await page.route(origin+"/fixture",route=>route.fulfill({contentType:"text/html",body:"<body></body>"}));
      await page.goto(origin+"/fixture");
    } else await page.route("**/*",route=>route.abort());
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="prova"></div>');
    await page.addStyleTag({path:css[0]});
    if (!clone) await page.evaluate(()=>{
      const stock={name:"Viti",unita_misura:"pz",min_stock_level:10,internal_code:"V01"};
      window.deposito=[
        {...stock,id:"D",quantity_available:50,deposito:{name:"Centrale",linked_order_id:null}},
        {...stock,id:"C",quantity_available:40,deposito:{name:"Esterno",linked_order_id:"b"}},
      ];
    });
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    if (clone) await page.evaluate(credentials=>window.login(credentials),{email:clone.actors[0]+"@local.invalid",password:clone.password});
    await page.evaluate(azienda=>window.mostra(azienda),clone?.azienda||"prova");
    await page.getByRole("button",{name:"Simula ripartizione"}).tap({timeout:5000});
    await page.getByRole("combobox").selectOption(clone?.centrale||"D",{timeout:15000});
    await expect(page.getByText("Da coprire 40 pz")).toBeVisible();
    await page.getByRole("checkbox").tap();
    await expect(page.getByText(/trasferire 30 pz.*acquistare 10 pz/)).toBeVisible();
    await expect(page.getByText("Da coprire 40 pz")).toBeVisible();
    const dialog=page.getByRole("dialog");
    await page.waitForTimeout(300);
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
    console.log("PASS",motore.name(),width,"40 da coprire, 10 se trasferiti 30");
  } finally {await browser.close()}
}
