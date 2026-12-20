import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { verifica } from "./verifica-browser.mjs";
import { readFileSync, readdirSync } from "node:fs";

const cartella = "work/local-build-dist/assets-cb3";
const css = readFileSync(
  cartella + "/" + readdirSync(cartella).find((k) => /^index-.*\.css$/.test(k)),
  "utf8",
);
const moduli = {
  useConfrontoSubappalto: `export function useConfrontoSubappalto(){
    return {query:{data:{contratto:{importo_contrattuale:18000},storico:[{versione:1,budget:16500,offerta:17200,motivo:"Computo e offerta 31",inserito_il:"2026-02-01"}],
      sal:[{id:"s1",numero_sal:1,importo_lordo:5400,importo_netto:5400,pagato_registrato:2000,stato:"verificato",data_emissione:"2026-03-15"}],
      misure:[{id:"M",voce_id:"P",quadro_id:"Q",quantita_dichiarata:320,quantita_riconosciuta:300,importo_riconosciuto:5400,sal_id:"s1",stato:"riconosciuta",riferimento:"Libretto 1",data_rilievo:"2026-03-12"}],
      fatture:[{id:"F",numero_fattura:"FT-14",imponibile_totale:4000,sal_subappaltatore_id:"s1"}],ritenute:[],
      varianti:[{id:"v",importo_prima:17500,importo_dopo:18000,motivo:"Posa soglie",created_at:"2026-02-20"}],
      quadri:[{id:"Q",revisione:1,voci:[{id:"P",descrizione:"Pavimenti in gres",quantita:1000,unita:"m²",prezzo:18,base:"misura"}]}]}},salva:{mutate:r=>window.ultima=r}}}`,
  LinguaCampo: "export const useT=()=>s=>s",
  visibility: "export const CommercialPortalConcealment=({children})=>children",
};
const result = await build({
  stdin: {
    contents: `import {createRoot} from "react-dom/client";
import {ConfrontoSubappalto} from "./src/components/orders/ConfrontoSubappalto";
createRoot(document.getElementById("root")).render(<ConfrontoSubappalto titolo="Ristrutturazione completa · Posa pavimenti" modifica chiudi={()=>window.chiuso=true}/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  jsx: "automatic",
  write: false,
  outdir: "work/ce-preview",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "dati-sintetici",
      setup(b) {
        b.onResolve(
          { filter: /\/(useConfrontoSubappalto|LinguaCampo|visibility)$/ },
          (args) => ({
            path: args.path.split("/").pop(),
            namespace: "fixture",
          }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
          contents: moduli[args.path],
        }));
      },
    },
  ],
});
const fixture = {
  css,
  result: {
    outputFiles: result.outputFiles.map(({ path, text }) => ({ path, text })),
  },
};
if (process.env.CE_BUNDLE)
  writeFileSync(process.env.CE_BUNDLE, JSON.stringify(fixture));
else await verifica(fixture);
