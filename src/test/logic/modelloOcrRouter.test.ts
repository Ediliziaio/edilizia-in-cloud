import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts",()=>({checkPaymentMethod:async()=>({allowed:true})}));
vi.mock("../../../supabase/functions/_shared/allarmeAI.ts",()=>({segnalaErroreAI:vi.fn()}));
import { aiOcrComplete, MODELLO_OCR } from "../../../supabase/functions/_shared/modelloOcr";
function db(cap="ok") {
  return {from:()=>({insert:async()=>({error:null as null})}),rpc:async(name:string)=>{
    if(name==="get_ai_router_config")return{data:{primary_model:"google/gemini-2.5-flash",fallback_models:["openai/gpt-4o-mini"],default_params:{temperature:.2},tier_key:"test"}};
    if(name==="precheck_ai_credit")return{data:{ok:true}};
    if(name==="check_company_budget_v2")return{data:{cap_status:cap,on_soft_cap:"downgrade_models",effective_usage_pct:95}};
    if(name==="charge_ai_call")return{data:{success:true,ledger_id:"ledger",cost_billed_eur:.01}};
    return{data:null};
  }};
}
beforeEach(()=>vi.stubGlobal("Deno",{env:{get:(key:string)=>key==="OPENROUTER_API_KEY"?"fake-key-test":undefined}}));
afterEach(()=>vi.unstubAllGlobals());
it("il router reale invia Haiku con schema JSON e capacità corrette invece del modello globale del task",async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({id:"fake-generation",choices:[{message:{content:"{}"},finish_reason:"stop"}],usage:{prompt_tokens:100,completion_tokens:10,cost:0.001}}),{headers:{"Content-Type":"application/json"}}));
  vi.stubGlobal("fetch",fetcher);
  const result=await aiOcrComplete({supabase:db() as never,taskKey:"pdf_vision_extract",companyId:"company",userId:"user",messages:[{role:"user",content:"documento"}],responseFormat:{type:"json_object"},params:{max_tokens:800}});
  const body=JSON.parse((fetcher.mock.calls as unknown as Array<[unknown,{body:string}]>)[0][1].body);
  expect(body.model).toBe(MODELLO_OCR);expect(body.response_format).toEqual({type:"json_object"});
  expect(body.temperature).toBeUndefined();expect(body.top_p).toBeUndefined();expect(result.modelUsed).toBe(MODELLO_OCR);
});
// Fino al 25/12/2026 qui la lettura si fermava. Haiku è già il modello economico: si continua, senza passare a Gemini/GPT.
it("budget quasi finito: il router reale continua con Haiku; al tetto vero si ferma prima del provider",async()=>{
  const chiama=(cap:string)=>aiOcrComplete({supabase:db(cap) as never,taskKey:"pdf_vision_extract",companyId:"company",userId:"user",messages:[{role:"user",content:"documento"}]});
  const fetcher=vi.fn(async(_u:unknown,_i:{body:string})=>new Response(JSON.stringify({choices:[{message:{content:"{}"},finish_reason:"stop"}],usage:{prompt_tokens:1,completion_tokens:1,cost:0.001}}),{headers:{"Content-Type":"application/json"}}));
  vi.stubGlobal("fetch",fetcher);
  expect((await chiama("soft_cap")).modelUsed).toBe(MODELLO_OCR);
  expect(fetcher.mock.calls.map(([,i])=>JSON.parse(i.body).model)).toEqual([MODELLO_OCR]);
  await expect(chiama("hard_cap")).rejects.toThrow(/budget/i);
  expect(fetcher).toHaveBeenCalledOnce();
});
