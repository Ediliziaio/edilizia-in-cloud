import { build } from "esbuild";
import { chromium } from "playwright";
import { globSync } from "node:fs";
import assert from "node:assert/strict";

// Solo componenti locali. Dati e autenticazione sono fittizi, nessuna richiesta di rete.
const stub = {
  "@/contexts/AuthContext": 'export const useAuth=()=>({effectiveCompany:{id:"test"}})',
  "@/lib/campo/lingua/LinguaCampo": 'export const useT=()=>s=>s',
  "@/lib/commercial/visibility": 'export const CommercialPortalConcealment=({children})=>children',
  "@/integrations/supabase/client": `export const supabase={from:()=>{const q={select:()=>q,eq:()=>q,
    order:()=>q,limit:async()=>({data:[{id:"ordine",order_code:"ODA-01",name:"Fornitore"}]})};return q}}`,
};
const app = await build({
  write:false, bundle:true, jsx:"automatic", alias:{"@":"./src"}, loader:{".css":"empty"},
  define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"fixture",setup(b){
    b.onResolve({filter:/^@\//},({path})=>stub[path]?{path,namespace:"stub"}:undefined);
    b.onLoad({filter:/.*/,namespace:"stub"},({path})=>({contents:stub[path]}));
  }}],
  stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import Dialog from "./src/components/scadenzario/NewScadenzaDialog";
    window.esiti=[];
    createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}>
      <Dialog open isPending={false} onOpenChange={()=>{}} onConfirm={x=>window.esiti.push(x)}/>
    </QueryClientProvider>);`},
});
const css = globSync("dist/assets*/index-*.css");
assert.equal(css.length,1,"Occorre una build locale con un solo CSS principale");
const browser = await chromium.launch({headless:true});
try {
  for (const [width,height] of [[320,568],[390,844],[1280,720]]) {
    const page = await browser.newPage({viewport:{width,height},locale:"it-IT",hasTouch:width<600});
    page.setDefaultTimeout(5000);
    await page.route("**/*",route=>route.abort());
    page.on("pageerror",err=>console.error(err.message));
    await page.setContent('<html lang="it"><body><main></main></body></html>');
    await page.addStyleTag({path:css[0]});
    await page.addScriptTag({content:app.outputFiles[0].text});
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.locator("#nuova-scadenza-ordine").click();
    await page.getByText("ODA-01",{exact:true}).click();
    await page.getByRole("combobox",{name:"Tipo",exact:true}).click();
    await page.getByRole("option",{name:"Pagamento fornitore"}).click();
    await page.getByLabel("Descrizione",{exact:true}).fill("Acconto di prova");
    await page.getByLabel("Scadenza",{exact:true}).fill("2026-12-30");
    await page.getByLabel("Alert (giorni prima)").fill("0");
    const amount = page.getByLabel("Importo (€)");
    const submit = page.getByRole("button",{name:"Crea Scadenza"});
    await amount.fill("12.345");
    assert.ok(await submit.isDisabled());
    await amount.fill("12.34");
    assert.ok(await dialog.evaluate(el=>el.scrollWidth <= el.clientWidth + 1), "Scorrimento orizzontale a "+width);
    await submit.focus();
    await page.keyboard.press("Enter");
    const result = await page.evaluate(()=>window.esiti);
    assert.equal(result.length,1);
    assert.equal(result[0].order_id,null);
    assert.equal(result[0].alert_days_before,0);
    assert.equal(result[0].amount,12.34);
    console.log("OK",width,height);
    await page.close();
  }
} finally { await browser.close(); }
