import {usePermissions} from "@/hooks/usePermissions";
import {useEffectiveCompanyId} from "@/hooks/useEffectiveCompanyId";
import {supabase} from "@/integrations/supabase/client";
type HistoryRpc=(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:{message?:string}|null}>;
/** Source reads are independent from permission to register or reverse money. */
export function useInvoiceReceiptHistoryRpc():HistoryRpc{
 const p=usePermissions();const company=useEffectiveCompanyId();
 const actions=p.actionPolicy?.actions;
 const scoped=!!p.actionPolicyInvalid||actions?.['can_view_billing.1']?.decision==='allow';
 return(name,args)=>{
  if(scoped&&['incassi_fattura','pagamenti_fattura_importata'].includes(name))return supabase.rpc('authorization_billing_receipt_history' as never,{c:company,kind:name==='incassi_fattura'?'fiscal':'invoice',source:args.p_documento_id??args.p_invoice_id} as never) as never;
  return supabase.rpc(name as never,args as never) as never;
 };
}
