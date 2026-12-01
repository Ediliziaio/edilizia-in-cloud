import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts",()=>({checkPaymentMethod:async()=>({allowed:true})}));
vi.mock("../../../supabase/functions/_shared/allarmeAI.ts",()=>({segnalaErroreAI:vi.fn()}));
import { aiOcrComplete, MODELLO_OCR } from "../../../supabase/functions/_shared/modelloOcr";
function db(block=false) {
  return {from:()=>({insert:async()=>({error:null as null})}),rpc:async(name:string)=>{
    if(name==="get_ai_router_config")return{data:{primary_model:"google/gemini-2.5-flash",fallback_models:["openai/gpt-4o-mini"],default_params:{temperature:.2},tier_key:"test"}};
    if(name==="precheck_ai_credit")return{data:{ok:true}};
    if(name==="check_company_budget_v2")return{data:{cap_status:block?"soft_cap":"ok",on_soft_cap:"downgrade_models",effective_usage_pct:95}};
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
it("il router reale rispetta soft cap senza sostituire Haiku con Gemini/GPT",async()=>{
  const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
  await expect(aiOcrComplete({supabase:db(true) as never,taskKey:"pdf_vision_extract",companyId:"company",userId:"user",messages:[]})).rejects.toThrow(/budget/i);
  expect(fetcher).not.toHaveBeenCalled();
});
