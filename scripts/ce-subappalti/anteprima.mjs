import { build } from "esbuild";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
const dir = "work/local-build-dist/assets-cb3";
const css = readFileSync(
  dir + "/" + readdirSync(dir).find((x) => /^index-.*\.css$/.test(x)),
  "utf8",
);
const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {QuadroCantiere,TabellaLotti} from './src/components/orders/QuadroCantiere'
import {ConfrontoSubappalto} from './src/components/orders/ConfrontoSubappalto'
import {lotti,conto} from './work/ce22.json'
function App(){
 const [attivo,set]=useState(null)
 const [quota,cambia]=useState('8500')
 const valore=quota.trim()!==''&&Number(quota)>=0?Number(quota):null
 return <main><header><span>Edilizia<b>InCloud</b></span> / Cantieri / CE22 <em>Demo locale</em></header>
 <h1>Ristrutturazione completa</h1>
 <div className="descr">Conto economico · 6 subappalti · Dati di prova <label>Struttura simulata (€) <input aria-label="Quota struttura" type="number" min="0" value={quota} onChange={e=>cambia(e.target.value)}/></label></div>
 <QuadroCantiere key={quota} conto={{...conto,haPreventivo:true,costiPreventivo:lotti.reduce((a,b)=>a+b.budget,0),struttura:{...conto.struttura,consuntivo:valore}}} base={conto.ricavi} etichetta="Su contratto · nessun SAL cliente" preferenze="demo">
 <TabellaLotti lotti={lotti} apri={set} preferenze="demo"/>
 </QuadroCantiere>
 {attivo&&<ConfrontoSubappalto titolo={attivo.nome} contrattoId={attivo.id} modifica={false} chiudi={()=>set(null)}/>}
 </main>
}
createRoot(document.getElementById('root')).render(<App/>)
`,
  },
  outdir: "work/ce23",
  write: false,
  jsx: "automatic",
  bundle: true,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "offline",
      setup(b) {
        b.onResolve(
          { filter: /\/(useConfrontoSubappalto|LinguaCampo|visibility)$/ },
          (args) => ({ path: args.path.split("/").pop(), namespace: "demo" }),
        );
        b.onLoad({ filter: /.*/, namespace: "demo" }, ({ path }) => ({
          resolveDir: process.cwd(),
          contents: {
            useConfrontoSubappalto:
              'import {schede} from "./work/ce22.json";export function useConfrontoSubappalto(p){return {query:{data:schede[p.contrattoId]},salva:{}}}',
            LinguaCampo: "export const useT=()=>s=>s",
            visibility:
              "export const CommercialPortalConcealment=({children})=>children",
          }[path],
        }));
      },
    },
  ],
});
const file = resolve("work/Conto-cantiere.html");
const part = (ext) => result.outputFiles.find((f) => f.path.endsWith(ext)).text;
writeFileSync(
  file,
  `<!doctype html><html lang="it"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:"><title>CE22 · Conto economico</title><style>${css}${part(".css")}
body{background:#f4f7fb;color:#142e50;font-family:system-ui,sans-serif}main{max-width:1392px;padding:0 3vw;margin:auto}header,.descr{display:flex;align-items:center;gap:12px;flex-wrap:wrap;color:#526885;font-size:14px;padding:16px 0}header{border-bottom:1px solid #dae2ec}header span{font-size:19px;color:#153454;font-weight:700}header b{color:#ef7916}header em{margin-left:auto;font-style:normal;color:#09675d;background:#dcf4ee;padding:4px 10px;border-radius:12px;font-size:12px}h1{font-size:clamp(23px,3vw,30px);margin-top:20px;letter-spacing:-.7px;font-weight:700}.descr{padding-top:4px}.descr label{margin-left:auto}.descr input{border:1px solid #d5deeb;background:white;padding:6px;border-radius:6px;width:95px}
</style><div id="root"></div><script>${part(".js").replace(/<\/script/gi, "<\\/script")}</script></html>`,
);
console.log(file);
