import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {act,renderHook} from "@testing-library/react";
import {beforeEach,describe,it,expect,vi} from "vitest";
import {useUpdateDocumento} from "@/hooks/useDocumentiFiscali";
import {useEditorState} from "@/pages/azienda/fatturazione/editor/useEditorState";
import type {DocumentoFiscale} from "@/types/fatturazione";
const m=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),billing:{scoped:true,edit:true}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:m.rpc,from:m.from}}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"company"}));
vi.mock("@/hooks/useBillingAuthorization",()=>({useBillingAuthorization:()=>m.billing}));
vi.mock("@/lib/orders/financialRefresh",()=>({refreshFinancialQueries:vi.fn()}));
vi.mock("sonner",()=>({toast:{success:vi.fn(),error:vi.fn(),info:vi.fn()}}));
const wrapper=({children}:{children:React.ReactNode})=><QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const doc={id:"document",company_id:"company",tipo:"fattura",stato:"bozza",version:2,righe:[],riepilogo_iva:[]} as DocumentoFiscale;
beforeEach(()=>{vi.clearAllMocks();m.billing.scoped=true;m.billing.edit=true;m.rpc.mockResolvedValue({data:{saved:true,document:{...doc,version:3,note_documento:"Saved"}},error:null});});
describe("fiscal edit UI and server share the finite capability",()=>{
 it("binds document, company and version without raw REST or serialization of the original",async()=>{
  const {result}=renderHook(()=>useUpdateDocumento(),{wrapper});
  await act(async()=>{expect(await result.current.mutateAsync({id:doc.id,version:2,originale:doc,note_documento:"Saved"})).toMatchObject({version:3,note_documento:"Saved"});});
  expect(m.rpc).toHaveBeenCalledWith("authorization_billing_edit",{c:"company",d:"document",expected:2,patch:{note_documento:"Saved"}});expect(m.from).not.toHaveBeenCalled();
 });
 it("rechecks a revoked edit capability before saving",async()=>{
  const view=renderHook(()=>useUpdateDocumento(),{wrapper});m.billing.edit=false;view.rerender();
  await act(async()=>{await expect(view.result.current.mutateAsync({id:doc.id,version:2,note_documento:"Denied"})).rejects.toThrow("Non hai il permesso");});
  expect(m.rpc).not.toHaveBeenCalled();
 });
 it("surfaces the actual native fiscal refusal instead of claiming the edit saved",async()=>{
  m.rpc.mockResolvedValue({data:{saved:false,motivo:"Fattura trasmessa: contenuto immutabile"},error:null});
  const {result}=renderHook(()=>useUpdateDocumento(),{wrapper});
  await act(async()=>{await expect(result.current.mutateAsync({id:doc.id,version:2,note_documento:"Denied"})).rejects.toThrow("contenuto immutabile");});
 });
 it("turns off both manual saving and autosave when the editor capability is revoked",async()=>{
  const view=renderHook(({allowed})=>useEditorState(doc,allowed),{initialProps:{allowed:true},wrapper});
  expect(view.result.current.puoSalvare).toBe(true);view.rerender({allowed:false});
  expect(view.result.current.puoSalvare).toBe(false);await act(async()=>{await view.result.current.saveNow();});expect(m.rpc).not.toHaveBeenCalled();
 });
});
