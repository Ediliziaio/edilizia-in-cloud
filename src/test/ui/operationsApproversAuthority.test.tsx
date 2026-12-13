import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useOperationsApprovers } from "@/hooks/useOperationsApprovers";
const m = vi.hoisted(() => ({
  auth: { user: {id:"actor"}, effectiveCompany:{id:"company"}, isLoading:false, role:"admin",viewAsUserId:null as string|null,viewAsRole:null as string | null },
  perms: {canViewMarketingAutomations:true,isLoading:false,loadError:null as string|null},
  response: {schema_version:1,approvers:[{id:"d2000000-0000-4000-a000-000000000010",name:"Admin sintetico"}]} as unknown,
  error:false,hold:null as Promise<void>|null,calls:[] as {company?:string;signal?:AbortSignal;args:unknown}[],
}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>m.auth}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>m.perms}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(_name:string,args:unknown)=>{
 const call:{company?:string;signal?:AbortSignal;args:unknown}={args};
 const q={setHeader:(_key:string,value:string)=>{call.company=value;return q;},abortSignal:(signal:AbortSignal)=>{call.signal=signal;return q;},then:async(resolve:(v:unknown)=>unknown)=>{m.calls.push(call);if(m.hold)await m.hold;return resolve({data:m.response,error:m.error?{message:"offline"}:null});}};return q;
}}}));
let client:QueryClient;
function wrapper({children}:{children:React.ReactNode}){return <QueryClientProvider client={client}>{children}</QueryClientProvider>;}
beforeEach(()=>{client=new QueryClient({defaultOptions:{queries:{retry:false}}});m.auth.user.id="actor";m.auth.effectiveCompany.id="company";m.auth.viewAsUserId=null;m.perms.canViewMarketingAutomations=true;m.perms.loadError=null;m.response={schema_version:1,approvers:[{id:"d2000000-0000-4000-a000-000000000010",name:"Admin sintetico"}]};m.error=false;m.hold=null;m.calls=[];});
afterEach(()=>{cleanup();client.clear();});
it("does not query without a verified server capability",async()=>{renderHook(()=>useOperationsApprovers("company","flow",false),{wrapper});await act(async()=>{});expect(m.calls).toHaveLength(0);});
it("uses exact company/flow, tenant header and AbortSignal",async()=>{const{result}=renderHook(()=>useOperationsApprovers("company","flow",true),{wrapper});await waitFor(()=>expect(result.current.ready).toBe(true));expect(m.calls[0]).toMatchObject({args:{p_company:"company",p_flow:"flow"},company:"company",signal:expect.any(AbortSignal)});});
it("masks names immediately on permission revocation",async()=>{const{result,rerender}=renderHook(()=>useOperationsApprovers("company","flow",true),{wrapper});await waitFor(()=>expect(result.current.ready).toBe(true));m.perms.canViewMarketingAutomations=false;rerender();expect(result.current.data).toBeUndefined();expect(result.current.ready).toBe(false);});
it("masks names during current-authority revalidation",async()=>{const{result}=renderHook(()=>useOperationsApprovers("company","flow",true),{wrapper});await waitFor(()=>expect(result.current.ready).toBe(true));let release!:()=>void;m.hold=new Promise(resolve=>{release=resolve;});act(()=>{void result.current.refetch();});await waitFor(()=>expect(result.current.isFetching).toBe(true));expect(result.current.data).toBeUndefined();await act(async()=>{release();});});
it("does not reuse names across view-as authority",async()=>{const{result,rerender}=renderHook(()=>useOperationsApprovers("company","flow",true),{wrapper});await waitFor(()=>expect(result.current.ready).toBe(true));m.hold=new Promise(()=>{});m.auth.viewAsUserId="other";rerender();expect(result.current.data).toBeUndefined();});
it.each([{schema_version:0,approvers:[]},{schema_version:1,approvers:[{id:"bad",name:"Name"}]},{schema_version:1,approvers:[{id:"d2000000-0000-4000-a000-000000000010",name:"Name"},{id:"D2000000-0000-4000-A000-000000000010",name:"Duplicate"}]}])("rejects malformed or duplicate directory response",async(response)=>{m.response=response;const{result}=renderHook(()=>useOperationsApprovers("company","flow",true),{wrapper});await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();});
it("does not read under a mismatched tenant",async()=>{const{result}=renderHook(()=>useOperationsApprovers("other-company","flow",true),{wrapper});await act(async()=>{});expect(result.current.ready).toBe(false);expect(m.calls).toHaveLength(0);});
