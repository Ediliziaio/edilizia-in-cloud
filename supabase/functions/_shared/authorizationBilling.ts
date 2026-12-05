import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fiscalDocumentAction,fiscalExportAction,type FiscalDocumentAction } from "./authorizationBillingDecision.ts";
export function authorizeFiscalDocumentAction(token: string,company: string,document: string,action: FiscalDocumentAction,native: boolean,companyHeader?: string|null) {
 const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{
  global:{headers:{Authorization:`Bearer ${token}`,...(companyHeader?{"x-azienda-scheda":companyHeader}:{})}},auth:{persistSession:false},
 });
 return fiscalDocumentAction((c,d,a)=>client.rpc("authorization_billing_document_check",{_company:c,_document:d,_action:a}),company,document,action,native);
}
interface ServiceBillingClient {rpc(name:string,args:Record<string,unknown>):PromiseLike<{data:unknown;error:unknown}>}
/** actor comes only from auth.getUser(token), never the request body. This
 * service-only endpoint validates the persisted document and native ancestry. */
export function authorizeFiscalExport(client:ServiceBillingClient,actor:string,company:string,document:string,kind:"fiscal"|"invoice",native:boolean,upload=false){
 return fiscalExportAction(()=>client.rpc("authorization_billing_export_check",{
  _company:company,_actor:actor,_kind:kind,_document:document,_native:native,_upload:upload,
 }),native);
}
