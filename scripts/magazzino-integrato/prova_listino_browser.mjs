// Fixture isolata. La connessione SQL resta al runner Python che valida ogni argomento.
import { build } from "esbuild";
import { chromium, webkit, expect } from "@playwright/test";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { globSync } from "node:fs";
import assert from "node:assert/strict";

const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const leggi = async () => JSON.parse((await input.next()).value);
const fonte = await leggi();
const rpc = async (name, args) => {
  console.log(JSON.stringify({ name, args }));
  return leggi();
};
const css = globSync("dist/assets-*/index-*.css");
assert.equal(css.length, 1, "Eseguire prima la build locale");
const fake = {
  "@/integrations/supabase/client": "export const supabase={rpc:(...a)=>window.provaRpc(...a)}",
  "@/hooks/usePermissions": "export const usePermissions=()=>({canViewCosts:window.ufficio,canEditSettingsPricing:window.ufficio})",
  "@/lib/campo/lingua/LinguaCampo": "export const useT=()=>s=>s",
};
const bundle = await build({
  write:false, bundle:true, jsx:"automatic", alias:{"@":resolve("src")},
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"contesto-locale", setup(b) {
    b.onResolve({filter:/^@\//}, a=>fake[a.path] ? {path:a.path,namespace:"qa"} : undefined);
    b.onLoad({filter:/.*/,namespace:"qa"},a=>({contents:fake[a.path]}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {MaterialeRicevutoListino} from "@/components/listino/MaterialeRicevutoListino";
    const root=createRoot(document.getElementById("prova"));
    const client=new QueryClient();
    window.mostra=(ufficio)=>{ window.ufficio=ufficio;root.render(<QueryClientProvider client={client}>
        <MaterialeRicevutoListino {...window.fonte}/></QueryClientProvider>); };
    window.mostra(true);`},
});
for (const [motore,width] of [[webkit,375],[chromium,1280]]) {
  const browser = await motore.launch({headless:true});
  try {
    const page=await browser.newPage({viewport:{width,height:812},hasTouch:width===375});
    await page.route("**/*",route=>route.abort());
    page.on("pageerror", e=>console.error(e.message));
    await page.exposeFunction("provaRpc",rpc);
    await page.setContent('<meta name="viewport" content="width=device-width"><main id="prova" style="padding:16px;max-width:480px"></main>');
    await page.addStyleTag({path:css[0]});
    await page.evaluate(f=>{window.fonte=f},fonte);
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const verifica=page.getByRole("button",{name:"Verifica nel listino"});
    await expect(verifica).toBeVisible();
    if(width===375) {
      await verifica.tap();
      await expect(page.getByText(/Costo da fattura/)).toBeVisible();
      const aggiungi=page.getByRole("button",{name:"Aggiungi al listino"});
      await expect(aggiungi).toBeDisabled();
      await page.getByRole("checkbox").tap();
      await expect(aggiungi).toBeEnabled();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      await aggiungi.tap();
      await expect(page.getByRole("status")).toHaveText("Listino aggiornato.");
    }
    await verifica.click();
    await expect(page.getByRole("status")).toHaveText("Prodotto già a listino.");
    await page.evaluate(()=>window.mostra(false));
    await expect(verifica).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveCount(0);
    console.error("PASS browser "+motore.name()+" "+width+"px");
  } finally { await browser.close(); }
}
process.stdin.destroy();
