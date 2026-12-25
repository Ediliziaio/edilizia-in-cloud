// Bundle dei soli costruttori del wizard. Esclude il caricatore browser
// dell’archivio condizioni, consultato dal gestionale in fase di stampa.
import { build } from "./pacchetti-generati.mjs";
import { resolve } from "node:path";
const costruttori = { bagni:"Bgn", ristrutturazione:"Rst", tetti:"Tetti", climatizzazione:"Clm",
  elettrico:"Elt", termoidraulico:"Idr", pavimenti:"Pav", piscine:"Psc", serramenti:"Serramenti" };
const archivi={...costruttori,fotovoltaico:"Fv"};
const lettori=Object.entries(archivi).map(([nome,k]) =>
  `import {local${k}TemplateKey as key_${nome},loadLocal${k}Template as load_${nome}} from "@/lib/moduli-vendita/local${k}Templates"`).join("\n");
const contents = lettori+"\n"+Object.entries(costruttori).map(([nome,k]) =>
  `import {createFull${k}Template as ${nome}} from "@/lib/moduli-vendita/full${k}Modules"`).join("\n") + `
import { SALES_AREAS } from "@/lib/moduli-vendita/areas";
import { creaModelloPreventivo, TIPO_INTERVENTO_DEL_MODELLO } from "@/lib/moduli/modelloPreventivo";
import { makeTetQuoteModel } from "@/lib/tetti/quoteModel";
import { TET_INTERVENTION_TYPES } from "@/lib/tetti/intervention";
import { makeSrQuoteModelSnapshot,srModelProjectDefaults } from "@/lib/serramenti/quoteModel";
const lettori={${Object.keys(archivi).map(n=>n+":[key_"+n+",load_"+n+"]").join(",")}};
export function chiaveModello(i,cid){return lettori[i.modulo][0](cid,i.id)}
export function modelloSincronizzato(modulo,cid,id,copia){
  const record=lettori[modulo][1](cid,id,{getItem:()=>JSON.stringify(copia)});
  if(!record)throw Error("Personalizzazione mancante");
  return record.template;
}
const crea={${Object.keys(costruttori).join(",")}};
export const catalogoInterventi=SALES_AREAS.flatMap(area=>area.interventions.map(i=>({
  chiave:area.id+"/"+i.id,modulo:area.sourceModule,area:area.title,id:i.id,nome:i.title,descrizione:i.summary,dati:i.fields
})));
export function preparaIntervento(chiave,companyId,base,copia) {
  const item=catalogoInterventi.find(i=>i.chiave===chiave);
  if(!item||!Object.hasOwn(crea,item.modulo))throw Error("Intervento non disponibile");
  const {modulo,id}=item;
  const t=copia===undefined?crea[modulo]({...base,company_id:companyId},id):modelloSincronizzato(modulo,companyId,id,copia);
  if(modulo==="serramenti"){
    const snapshot=makeSrQuoteModelSnapshot(companyId,id,t);
    return {snapshot,defaults:srModelProjectDefaults(snapshot)};
  }
  if(!t?.pdf_ordine_capitoli?.length || t.pdf_blocchi?.modulo_intervento!==id)
    throw Error("Documento incompleto");
  const snapshot=modulo==="tetti"?makeTetQuoteModel(companyId,id,t):creaModelloPreventivo(modulo,companyId,id,t);
  const tipo=(modulo==="tetti"?TET_INTERVENTION_TYPES:TIPO_INTERVENTO_DEL_MODELLO[modulo])[id];
  return {snapshot,tipo};
}
`;
// Le raccolte di lavorazioni sono indipendenti dall'impaginazione del PDF.
const computi=`
    import {modelli,misura} from "@/lib/preventivi/modelliLavoro";
    import {ripristinaModello} from "@/lib/preventivi/libreriaModelli";
    export const nomiComputi=modelli.map(m=>m.nome);
    export function righeComputo(nome,contenuto,misure) {
      const modello=contenuto===undefined?modelli.find(m=>m.nome===nome):ripristinaModello(nome,contenuto);
      if(!modello)throw Error("Modello di lavoro non disponibile");
      return modello.righe.map(r=>{
        const q=misure?misura(misure,r):null;
        if(q!==null&&!Number.isFinite(q))throw Error("Misure incoerenti");
        return {descrizione:r.nome,unita:r.um,regola:r.regola,inclusa:r.inclusa,quantita:q,
          quantita_proposta:r.regola==="manuale"?r.q:null,
          prezzo_vendita_salvato:contenuto!==undefined?r.vendita??null:null,prezzo_listino_archiviato:contenuto!==undefined?r.venditaAziendale??null:null};
      });
    }
    export {calcolaVoce,arrotondaDecimale} from "@/lib/computo/editorNativo";
    export {preparaComputoMcp} from "@/lib/computo/bozzaDaAssistente";
    export {dettaglioComputoMcp,revisioneComputoMcp} from "@/lib/computo/revisioneDaAssistente";
    export {percorsoComputoNativo} from "@/lib/computo/percorsiComputo";
`;
await build({
  preserveSymlinks:true,
  stdin:{contents:contents+computi,resolveDir:process.cwd(),loader:"ts"},
  alias:{"@":resolve("src")},plugins:[{name:"solo-snapshot",setup(b){
    // Lo storage di lettura viene sempre passato esplicitamente dal server.
    b.onResolve({filter:/archivioModelli$/},args=>({path:args.path,namespace:"archivio"}));
    b.onLoad({filter:/.*/,namespace:"archivio"},()=>({contents:"export const archivioModelliAzienda=undefined;"}));
    b.onResolve({filter:/archivioNelModello$/},args=>({path:args.path,external:true,sideEffects:false}));
  }}],
  outfile:"supabase/functions/platform-mcp/modelliVendita.mjs",platform:"neutral",bundle:true,format:"esm",
  banner:{js:"// Generato da scripts/build-mcp-modelli.mjs con il catalogo e i modelli del gestionale."},
});
