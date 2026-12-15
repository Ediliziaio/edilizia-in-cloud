import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { catalogoInterventi, preparaIntervento } from "../supabase/functions/platform-mcp/modelliVendita.mjs";
import { renderConSessione } from "../supabase/functions/platform-mcp/renderModelli.mjs";
import assert from "node:assert/strict";
const out=process.argv[2];
if(out) await mkdir(out,{recursive:true});
const cid="10000000-0000-4000-8000-000000000001";
const seen=new Set();
globalThis.fetch=async url=>{
  const file=resolve("public", "."+new URL(url).pathname);
  assert(file.startsWith(resolve("public")+"/"));
  return new Response(await readFile(file));
};
const query=new Proxy({}, {get:(_,key)=>key==="then"?resolve=>resolve({data:null,error:null}):()=>query});
const db={auth:{getUser:async()=>({data:{user:null}})},from:()=>query};
for(const i of catalogoInterventi){
  if(["fotovoltaico"].includes(i.modulo)||(!process.env.TUTTI&&seen.has(i.modulo)))continue;
  const {snapshot,tipo}=preparaIntervento(i.chiave,cid,{});
  const input={progetto:{id:crypto.randomUUID(),company_id:cid,modello_snapshot:snapshot,code:"TEST-01",stato:"bozza",cliente_nome:"Cliente Test",cantiere_indirizzo:"Via Test 1",tipo_intervento:tipo,iva_pct:22,detrazione_pct:0,totale_imponibile:200,totale:244,created_at:new Date().toISOString()},
    computo:[{id:crypto.randomUUID(),descrizione:"Fornitura di prova",capitolo_nome:"Forniture",unita_misura:"pz",quantita:2,prezzo_unitario:100,importo:200,ordine:1}],
    media:[],company:{name:"Impresa Demo",ragione_sociale:"Impresa Demo"}};
  if(i.modulo==="serramenti"){
    Object.assign(input.progetto,preparaIntervento(i.chiave,cid,{}).defaults,{totale_min:244,totale_max:244,iva_percentuale:22,iva_inclusa:false,cliente_cognome:"Prova"});
    input.detail={serramenti:[{id:crypto.randomUUID(),tipologia:"personalizzata",tipologia_label:"Fornitura di prova",quantita:2,larghezza_mm:800,altezza_mm:1000,prezzo_totale:200,prezzo_unitario:100}],accessori:[],servizi:[],risparmio:null};
  }
  const bytes=await renderConSessione(db,i.modulo,input);
  assert.equal(new TextDecoder().decode(bytes.slice(0,5)),"%PDF-");
  if(out) await writeFile(resolve(out,i.chiave.replaceAll("/","-")+".pdf"),bytes);
  console.log(i.chiave,bytes.length);
  seen.add(i.modulo);
}
assert.equal(seen.size,9);
