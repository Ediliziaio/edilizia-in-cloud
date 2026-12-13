// Portale senza rete. Adapter di lettura sintetico, componenti e CSS applicativi.
import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";
import { resolve } from "node:path";
import { globSync } from "node:fs";
import assert from "node:assert/strict";
const css=globSync(resolve(process.env.EIC_DIST_CLONE || "dist","assets-*/index-*.css"));
assert.equal(css.length,1);
const mock={
  "@/contexts/AuthContext":'export const useAuth=()=>({user:{id:"u"},profile:{company_id:"a"},effectiveCompany:{id:"a"}})',
  "@/hooks/useTimbratura":'export const useMyHrProfilo=()=>({data:{id:"p",employee_id:"e"}})',
  "@/lib/campo/lingua/LinguaCampo":'export const useT=()=>s=>s;export const dateFnsCampo=()=>undefined;',
  "@/integrations/supabase/client":`
    window.letture=[];
    export const supabase={
      from(n){window.letture.push(n);return {data:[],select(){return this},eq(){return this},gte(){return this},lte(){return this},lt(){return this},order(){return this}}},
      async rpc(n,{p_mese}){window.letture.push(n);return {data:{mese:p_mese.slice(0,7),totale_approvate:4,totale_da_approvare:4,
        giorni:[{giorno:p_mese,approvate:4,da_approvare:4,respinte:0,cantieri:["Milano","Rossi"]}]}}}
    };`
};
const bundle=await build({
  write:false,bundle:true,jsx:"automatic",alias:{"@":resolve("src")},
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"contesto",setup(b){
    b.onResolve({filter:/^@\//},a=>mock[a.path]?{path:a.path,namespace:"qa"}:undefined);
    b.onLoad({filter:/.*/,namespace:"qa"},a=>({contents:mock[a.path]}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import CampoPresenze from "@/pages/campo/CampoPresenze";
    createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}><CampoPresenze/></QueryClientProvider>);
  `}
});
for(const [motore,width] of [[webkit,375],[chromium,360],[chromium,768],[chromium,1280]]){
  const browser=await motore.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height:812},hasTouch:width<1000});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",route=>route.request().url()==="https://test.invalid/" ?
      route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><main style="padding:12px"></main>'}) : route.abort());
    await page.goto("https://test.invalid/");
    await page.addStyleTag({path:css[0]});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await expect(page.getByText("Milano, Rossi")).toBeVisible();
    assert.equal(await page.evaluate(()=>window.letture.length),4);
    await page.getByRole("button",{name:/Presente.*8/}).click();
    await expect(page.getByText(/dal rapportino/)).toBeVisible();
    await expect(page.getByRole("listitem").first()).toHaveAttribute("aria-current","date");
    const calendario = await page.getByText("Seleziona un giorno per vedere il dettaglio").boundingBox();
    const registro = await page.getByText("Le mie ore del mese").boundingBox();
    assert(calendario && registro);
    if (width >= 1024) assert(registro.x > calendario.x + calendario.width);
    else assert(registro.y > calendario.y);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole("button",{name:"Mese successivo"}).click();
    await expect(page.getByText(/dal rapportino/)).toHaveCount(0);
    await page.waitForFunction(()=>window.letture.length===8);
    assert.deepEqual(errors,[]);
    console.log("PASS presenze, dettaglio, cambio mese, quattro letture per mese",motore.name(),width);
  } finally {await browser.close()}
}
