import {describe,it,expect,vi} from "vitest";
import {prepareOperationsApproval,claimOperationsApproval,finishOperationsApproval,assertOperationsSendApproval,assertOperationsApproval} from "../../../supabase/functions/_shared/operationsApprovals";
describe("Native operations approval adapter",()=>{
 it("requires a typed persisted proposal response",async()=>{
  for(const data of [null,{}, {state:"anything"}])await expect(prepareOperationsApproval({rpc:async()=>({data})},"company","queue")).rejects.toThrow("non verificabile");
  const rpc=vi.fn(async()=>({data:{state:"pending",proposal_id:"p",hash:"frozen"}}));
  expect((await prepareOperationsApproval({rpc},"company","queue")).state).toBe("pending");
  expect(rpc).toHaveBeenCalledWith("operations_approval_prepare",{p_company:"company",p_queue:"queue"});
 });
 it("never accepts a payload boolean or claimed receipt without frozen source/config",async()=>{
  for(const data of [null,{claimed:"true"},{claimed:true},{claimed:true,snapshot:{source:{}}}])await expect(claimOperationsApproval({rpc:async()=>({data})},"c","q","token")).rejects.toThrow();
  expect((await claimOperationsApproval({rpc:async()=>({data:{claimed:false,state:"claimed"}})},"c","q","token")).claimed).toBe(false);
 });
 it("revalidates persisted policy at the final send boundary and preserves legacy without new receipt RPC",async()=>{
  const database=(config:unknown,data:unknown=true)=>{const rpc=vi.fn(async()=>({data}));return {rpc,from:(table:string)=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==="automation_queue"?{flow_id:"f"}:{config_json:config}})};return q;}};};
  const legacy=database({});await assertOperationsSendApproval(legacy,"c","q",undefined,{to:"39333"});expect(legacy.rpc).toHaveBeenCalledWith("operations_approval_verify",expect.objectContaining({p_token:"00000000-0000-0000-0000-000000000000"}));
  const governed=database({operations_policy:{mode:"approval"}},false);await expect(assertOperationsSendApproval(governed,"c","q","token",{to:"39333",text:"changed"})).rejects.toThrow("revocata");
  expect(governed.rpc).toHaveBeenCalledWith("operations_approval_verify",expect.objectContaining({p_token:"token",p_send:{to:"39333",text:"changed"}}));
  await expect(assertOperationsApproval({rpc:async()=>({data:null as unknown,error:null as Error | null})},"c","q","token")).rejects.toThrow();
 });
 it("never skips native receipt validation when today's policy was removed, with or without a token",async()=>{
  const from=vi.fn(()=>{throw Error("must not inspect config before native provenance guard")});
  for(const token of ["claimed-token",undefined])await expect(assertOperationsSendApproval({from,rpc:async()=>({data:false})},"c","q",token,{text:"body"})).rejects.toThrow("revocata");
  expect(from).not.toHaveBeenCalled();
 });
 it("permits legacy compatibility only for an uninstalled RPC, never a transient database failure",async()=>{
  const database=(error:unknown)=>({rpc:async()=>({error}),from:(table:string)=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==="automation_queue"?{flow_id:"f"}:{config_json:{}}})};return q;}});
  await expect(assertOperationsSendApproval(database({code:"PGRST202"}),"c","q",undefined,{})).resolves.toBeUndefined();
  await expect(assertOperationsSendApproval(database({code:"PGRST202"}),"c","q","claimed-token",{})).rejects.toThrow();
  await expect(assertOperationsSendApproval(database({code:"08006"}),"c","q",undefined,{})).rejects.toThrow();
 });
 it("records result under the server claim token and refuses unknown completion",async()=>{
  const rpc=vi.fn(async()=>({data:true}));await finishOperationsApproval({rpc},"c","q","token",{success:true,output:{receipt:"synthetic"}});
  expect(rpc).toHaveBeenCalledWith("operations_approval_finish",expect.objectContaining({p_token:"token",p_success:true}));
  await expect(finishOperationsApproval({rpc:async()=>({data:false})},"c","q","token",{success:false})).rejects.toThrow("non reinviare");
 });
});
