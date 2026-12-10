import {beforeEach,describe,expect,it,vi} from "vitest";
const state=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),ids:[] as string[]}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:state.rpc,from:state.from}}));
import {fetchTaskPage,fetchTaskRows}from "@/lib/attivita/serverPage";
beforeEach(()=>{state.ids=[];state.rpc.mockReset();state.from.mockReset();state.from.mockImplementation(()=>{const q:any={};q.select=()=>q;q.eq=()=>q;q.in=(_k:string,v:string[])=>{state.ids=v;return q};q.then=(resolve:any)=>resolve({data:[{id:"second",created_by:null,order:null},{id:"first",created_by:null,order:null}],error:null});return q});});
describe("server page read boundary",()=>{
 it("fails closed when the local backend RPC is missing, never full scans",async()=>{state.rpc.mockResolvedValue({data:null,error:new Error("RPC missing")});await expect(fetchTaskPage("company",true,{},0,"2026-12-04")).rejects.toThrow("RPC missing");expect(state.from).not.toHaveBeenCalled()});
 it("rejects oversized ID payload before row reads",async()=>{state.rpc.mockResolvedValue({data:{ids:Array(51).fill("id"),total:51,filtered_total:51},error:null});await expect(fetchTaskPage("company",true,{},0,"2026-12-04")).rejects.toThrow("Risposta attività non valida");expect(state.from).not.toHaveBeenCalled()});
 it("retains server sort and drops rows revoked before second RLS read",async()=>{const rows=await fetchTaskRows("company",["first","revoked","second"],true);expect(rows.map(row=>row!.id)).toEqual(["first","second"]);expect(state.ids).toEqual(["first","revoked","second"])});
 it("does not issue an unbounded rows read for an empty page",async()=>{expect(await fetchTaskRows("company",[],true)).toEqual([]);expect(state.from).not.toHaveBeenCalled()});
});
