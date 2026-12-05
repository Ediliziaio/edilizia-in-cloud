import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
import {apriFattureCliente,apriFattureClienteDef} from "../../../supabase/functions/whatsapp-ai-processor/tools/ufficio/apri_fatture_cliente";
const rpc=vi.fn<(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>>();
const ctx={user_id:"verified-user",company_id:"verified-company",kind:"ufficio" as const,supabase:{rpc}};
const invoice={id:"visible",origine:"nativa",numero:"FT-1",elenco_cliente:"Synthetic",data_emissione:"2026-01-03",stato:"emessa"};
beforeEach(()=>{rpc.mockReset().mockResolvedValue({data:{actor:ctx.user_id,company:ctx.company_id,invoices:[invoice]},error:null});vi.stubGlobal("Deno",{env:{get:():string|undefined=>undefined}});});
afterEach(()=>vi.unstubAllGlobals());
describe("WA fiscal reading uses the server-verified actor snapshot",()=>{
 it("lets positive1 be evaluated without a stale coarse role-grant and binds identity from context instead of model arguments",async()=>{
  expect(apriFattureClienteDef.requires_grants).toEqual(["fatture.read"]);
  expect(await apriFattureCliente(ctx,{ricerca:"Synthetic",_actor:"forged-user",_company:"forged-company"})).toMatchObject({ok:true,data:{fatture:[{numero:"FT-1",link:"https://app.ediliziaincloud.com/azienda/documenti/visible/dettaglio"}]}});
  expect(rpc).toHaveBeenCalledWith("authorization_billing_whatsapp_invoices",{_company:ctx.company_id,_actor:ctx.user_id,_search:"Synthetic"});
 });
 it("rejects missing identities or an operational-worker role without calling service",async()=>{
  expect(await apriFattureCliente({...ctx,user_id:null},{ricerca:"Synthetic"})).toMatchObject({ok:false});
  expect(await apriFattureCliente({...ctx,kind:"operaio"},{ricerca:"Synthetic"})).toMatchObject({ok:false});expect(rpc).not.toHaveBeenCalled();
 });
 it("fails closed on a denied RPC or mismatched service actor/company receipt",async()=>{
  const responses:Array<{data:unknown;error:unknown}>=[{data:null,error:{code:"42501"}},{data:{actor:"another",company:ctx.company_id,invoices:[invoice]},error:null},{data:{actor:ctx.user_id,company:"foreign",invoices:[invoice]},error:null}];
  for(const response of responses){
   rpc.mockResolvedValue(response);expect(await apriFattureCliente(ctx,{ricerca:"Synthetic"})).toMatchObject({ok:false});
  }
 });
 it("preserves null legacy labels/dates and the imported destination but refuses malformed or duplicated rows",async()=>{
  const receipt=(invoices:unknown[]):{data:{actor:string;company:string;invoices:unknown[]};error:unknown}=>({data:{actor:ctx.user_id,company:ctx.company_id,invoices},error:null});
  rpc.mockResolvedValue(receipt([{...invoice,origine:"importata",numero:null,elenco_cliente:null,data_emissione:null}]));
  expect(await apriFattureCliente(ctx,{ricerca:"Synthetic"})).toMatchObject({ok:true,data:{fatture:[{link:"https://app.ediliziaincloud.com/azienda/documenti/importata/visible"}]}});
  for(const rows of [[invoice,invoice],[{...invoice,origine:"foreign"}],[{...invoice,numero:{raw:"private"}}]]){
   rpc.mockResolvedValue(receipt(rows));expect(await apriFattureCliente(ctx,{ricerca:"Synthetic"})).toMatchObject({ok:false});
  }
 });
});
