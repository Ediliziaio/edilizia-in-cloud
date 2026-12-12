import { build } from "esbuild";
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

// Compila l'handler effettivo, sostituendo solo gli adattatori di servizio.
const servizi = {
  auth: ["requireAuth","requireCompanyAccess"],
  permessoAzienda: ["verificaPermessoAzienda"],
  accessoAnalisiDocumentale: ["bloccoScritturaAnalisiDocumentale"],
  requirePaymentMethod: ["gateAiPayment"],
  headers: ["getCorsHeaders","errorResponse","jsonResponse"],
  aiRouter: ["aiRouterComplete"],
  rimborsoAi: ["rimborsaAddebitoAi"],
  directAiLedger: ["buildStableAiIdempotencyKey"],
  commessaFatturaRegole: ["commessaDaRegole"],
  esitoLavoroAi: ["esitoDaRisultatoRouter","registraEsitoLavoroAi"],
};
const bundle = await build({
  entryPoints:["supabase/functions/ai-fattura-classify/index.ts"],bundle:true,write:false,format:"iife",
  plugins:[{name:"servizi",setup(b){
    b.onResolve({filter:/_shared\//},({path})=>{
      const key = path.split("/").pop().replace(/\.ts$/,"");
      return servizi[key] ? {path:key,namespace:"stub"} : undefined;
    });
    b.onLoad({filter:/.*/,namespace:"stub"},({path})=>({
      contents:servizi[path].map(k=>"export const "+k+" = api."+k+";").join("\n"),
    }));
  }}],
});
const id = "00000000-0000-0000-0000-000000000001";
async function prova({solaLettura=false, documenti=true, costi=true, categoria=null, erroreCoda=false,
  modifica=false, risposta='{"categoria_ai":"carburante","confidenza":0.95}'}={}) {
  const fattura={id,company_id:"a",categoria_ai:null,updated_at:null,ai_classificata_at:null,
    conto_costo_origine:null,order_id_suggerito:null,company_cost_id:"c",righe:[]};
  const costo={id:"c",company_id:"a",category:categoria};
  const stats={ai:0,rimborsi:0,gate:0};
  const db={from(tabella){
    const row=tabella==="fatture_ricevute"?fattura:tabella==="company_costs"?costo:null;
    const filtri=[];
    let patch;
    const rispostaDb=()=>{
      if (!row || !filtri.every(fn=>fn(row))) return null;
      if(patch) Object.assign(row,patch);
      return {...row};
    };
    const q={
      select(){return q},order(){return q},limit(){return q},
      eq(k,v){filtri.push(x=>x[k]===v);return q},is(k,v){return q.eq(k,v)},
      in(k,v){filtri.push(x=>v.includes(x[k]));return q},
      update(p){patch=p;return q},
      single(){const data=rispostaDb();return {data,error:data?null:{message:"conflitto"}}},
      maybeSingle(){return {data:rispostaDb()}},
      then(ok){const data=rispostaDb();ok({data:data?[data]:[],error:erroreCoda?{}:null})},
    };
    return q;
  }};
  let handler;
  const api={
    requireAuth:()=>({userId:"u",supabaseAdmin:db}), requireCompanyAccess:()=>{},
    verificaPermessoAzienda:async(_db,_u,_a,p)=>{if(!(p.includes("can_view_billing")?documenti:costi)) throw Error("negato")},
    bloccoScritturaAnalisiDocumentale:()=>solaLettura?new Response(null,{status:403}):null,
    gateAiPayment:()=>{stats.gate++}, getCorsHeaders:()=>({}),
    errorResponse:(error,status)=>Response.json({error},{status}),jsonResponse:data=>Response.json(data),
    aiRouterComplete:()=>{stats.ai++;if(modifica) fattura.categoria_ai="manuale";
      return {content:risposta,totalTokens:1,costRealEur:0.01,ledgerId:"prova"}},
    rimborsaAddebitoAi:()=>{stats.rimborsi++},buildStableAiIdempotencyKey:()=>"test",
    commessaDaRegole:async()=>({}),esitoDaRisultatoRouter:()=>"con_ai",registraEsitoLavoroAi:()=>{},
  };
  runInNewContext(bundle.outputFiles[0].text,{api,Deno:{serve:h=>{handler=h}},Response,console,TextDecoder,TextEncoder});
  const res=await handler(new Request("https://example.invalid",{method:"POST",
    body:JSON.stringify({company_id:"a",classify_unclassified:true})}));
  return {stats,fattura,costo,status:res.status,result:res.status===200?(await res.json()).classified[0]:null};
}
test("sola lettura e permesso mancante bloccano prima della spesa",async()=>{
  for(const opt of [{solaLettura:true},{documenti:false}]){
    const r=await prova(opt);assert.equal(r.status,403);assert.equal(r.stats.gate,0);assert.equal(r.stats.ai,0);
  }
});
test("errore di lettura non equivale a coda esaurita",async()=>{
  const r=await prova({erroreCoda:true});assert.equal(r.status,500);assert.equal(r.stats.ai,0);
});
test("salva solo sui costi vuoti e autorizzati",async()=>{
  for(const opt of [{},{costi:false},{categoria:"manuale"}]){
    const r=await prova(opt);
    assert.equal(r.result?.error,undefined);
    assert.equal(r.fattura.categoria_ai,"carburante");
    assert.equal(r.costo.category,opt.costi===false?null:opt.categoria??"carburante");
    assert.equal(r.result.costo_da_verificare,!!opt.categoria||opt.costi===false);
  }
});
test("modifica concorrente e risposta inutilizzabile richiedono un solo rimborso",async()=>{
  for(const opt of [{modifica:true},{risposta:"null"},{risposta:"{}"},{risposta:"{"}]){
    const r=await prova(opt);assert.equal(r.stats.ai,1);assert.equal(r.stats.rimborsi,1);
    assert.ok(r.result.error);assert.equal(r.costo.category,null);
    assert.equal(r.fattura.categoria_ai,opt.modifica?"manuale":null);
  }
});
