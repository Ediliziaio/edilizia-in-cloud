import {beforeEach,expect,it,vi} from "vitest";
import {renderHook,waitFor} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import type {ReactNode} from "react";
import {useIncassiFattura,usePagamentiFatturaImportata,useAnnullaIncasso} from "@/hooks/useIncassiFattura";
type Policy={version:1;actions:Record<string,{decision:'allow'|'deny';scope:'company'}>};
const m=vi.hoisted(()=>({policy:null as Policy|null,invalid:false,rpc:vi.fn()}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({actionPolicy:m.policy,actionPolicyInvalid:m.invalid})}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>"company-a"}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(...args:unknown[])=>m.rpc(...args)}}));
function wrapper({children}:{children:ReactNode}){return <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}})}>{children}</QueryClientProvider>;}
beforeEach(()=>{m.policy=null;m.invalid=false;vi.clearAllMocks();m.rpc.mockResolvedValue({data:[{id:'receipt',importo:'12.50',bonifico_importo:null}],error:null});});
it('keeps both inherited read RPCs unchanged',async()=>{
 const fiscal=renderHook(()=>useIncassiFattura('fiscal-a'),{wrapper});await waitFor(()=>expect(fiscal.result.current.isSuccess).toBe(true));expect(m.rpc).toHaveBeenCalledWith('incassi_fattura',{p_documento_id:'fiscal-a'});
 const imported=renderHook(()=>usePagamentiFatturaImportata('invoice-a'),{wrapper});await waitFor(()=>expect(imported.result.current.isSuccess).toBe(true));expect(m.rpc).toHaveBeenCalledWith('pagamenti_fattura_importata',{p_invoice_id:'invoice-a'});
});
it('uses finite source history for positive Billing1 without a money grant',async()=>{
 m.policy={version:1,actions:{'can_view_billing.1':{decision:'allow',scope:'company'}}};
 const fiscal=renderHook(()=>useIncassiFattura('fiscal-a'),{wrapper});await waitFor(()=>expect(fiscal.result.current.isSuccess).toBe(true));expect(fiscal.result.current.data?.[0].importo).toBe(12.5);expect(m.rpc).toHaveBeenCalledWith('authorization_billing_receipt_history',{c:'company-a',kind:'fiscal',source:'fiscal-a'});
 const imported=renderHook(()=>usePagamentiFatturaImportata('invoice-a'),{wrapper});await waitFor(()=>expect(imported.result.current.isSuccess).toBe(true));expect(m.rpc).toHaveBeenCalledWith('authorization_billing_receipt_history',{c:'company-a',kind:'invoice',source:'invoice-a'});
});
it('keeps deny1 on the original reader, whose server overlay checks native independent rights',async()=>{
 m.policy={version:1,actions:{'can_view_billing.1':{decision:'deny',scope:'company'}}};
 m.rpc.mockResolvedValue({data:null,error:{message:'Invoice receipt source unavailable'}});
 const fiscal=renderHook(()=>useIncassiFattura('fiscal-a'),{wrapper});await waitFor(()=>expect(fiscal.result.current.isError).toBe(true));expect(m.rpc).toHaveBeenCalledWith('incassi_fattura',{p_documento_id:'fiscal-a'});
});
it('propagates an invalid policy rejection; money reversals close until the policy is readable, then stay native',async()=>{
 m.invalid=true;m.rpc.mockResolvedValueOnce({data:null,error:{message:'Invoice receipt source unavailable'}});
 const fiscal=renderHook(()=>useIncassiFattura('fiscal-a'),{wrapper});await waitFor(()=>expect(fiscal.result.current.isError).toBe(true));expect(m.rpc).toHaveBeenCalledWith('authorization_billing_receipt_history',{c:'company-a',kind:'fiscal',source:'fiscal-a'});
 // Le mutazioni di denaro sono del modulo Pagamenti: con una politica che non si
 // sa leggere il client non tenta lo storno (chiude, non allarga), e il server resta
 // comunque l'autorità. Con nessuna politica, invece, lo storno resta nativo.
 const reversal=renderHook(()=>useAnnullaIncasso(),{wrapper});await expect(reversal.result.current.mutateAsync('receipt-a')).rejects.toThrow();expect(m.rpc).not.toHaveBeenCalledWith('storna_incasso_atomico',expect.anything());
 m.invalid=false;const inherited=renderHook(()=>useAnnullaIncasso(),{wrapper});await inherited.result.current.mutateAsync('receipt-a');expect(m.rpc).toHaveBeenCalledWith('storna_incasso_atomico',{p_company_id:'company-a',p_movimento_id:'receipt-a'});
});
