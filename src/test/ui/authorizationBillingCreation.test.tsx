import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {act,renderHook} from "@testing-library/react";
import {beforeEach,describe,it,expect,vi} from "vitest";
import {useDuplicaDocumentoBozza} from "@/hooks/useDocumentiFiscali";
const m=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),billing:{scoped:true,create:true,credit:true}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:m.rpc,from:m.from}}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"company"}));
vi.mock("@/hooks/useBillingAuthorization",()=>({useBillingAuthorization:()=>m.billing}));
vi.mock("@/lib/orders/financialRefresh",()=>({refreshFinancialQueries:vi.fn()}));
vi.mock("sonner",()=>({toast:{success:vi.fn(),error:vi.fn(),info:vi.fn()}}));
const draw=()=>renderHook(()=>useDuplicaDocumentoBozza(),{wrapper:({children})=><QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>});
const input={dati:{tipo:"fattura" as const},richiesta:{origineId:"source",id:"request"}};
beforeEach(()=>{vi.clearAllMocks();m.billing.scoped=true;m.billing.create=true;m.billing.credit=true;m.rpc.mockResolvedValue({data:{id:"draft",riutilizzata:false},error:null});});
describe("scoped draft/copy UI uses the verified native command",()=>{
 it("binds company, original and retry key without writing company settings from the browser",async()=>{
  const {result}=draw();await act(async()=>{expect(await result.current.mutateAsync(input)).toMatchObject({id:"draft"});});
  expect(m.rpc).toHaveBeenCalledWith("authorization_billing_create",{_company:"company",_data:{tipo:"fattura"},_origin:"source",_request:"request"});
  expect(m.from).not.toHaveBeenCalled();
 });
 it("rechecks a revoked create permission before invoking the server",async()=>{
  const view=draw();m.billing.create=false;view.rerender();
  await act(async()=>{await expect(view.result.current.mutateAsync(input)).rejects.toThrow("Non hai il permesso");});
  expect(m.rpc).not.toHaveBeenCalled();expect(m.from).not.toHaveBeenCalled();
 });
 it("allows a credit draft under7 without deriving it from2",async()=>{
  m.billing.create=false;const {result}=draw();
  await act(async()=>{await result.current.mutateAsync({...input,dati:{tipo:"nota_credito"}});});
  expect(m.rpc).toHaveBeenCalledWith("authorization_billing_create",expect.objectContaining({_data:{tipo:"nota_credito"}}));
 });
});
