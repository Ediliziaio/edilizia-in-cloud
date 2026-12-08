import {readFileSync} from "node:fs";
import {authorizationBillingStorageFixture} from "./authorizationBillingStorage";
import {billingHistoryFunction} from "./authorizationBillingCanonicalNative";
import policies from "./authorization-billing-attachment-policies.json";
export function authorizationBillingAttachmentsFixture(){
 return authorizationBillingStorageFixture()+`
CREATE TABLE public.fattura_allegati(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,documento_fiscale_id uuid REFERENCES public.documenti_fiscali(id),invoice_id uuid REFERENCES public.invoices(id),fattura_ricevuta_id uuid,company_cost_id uuid,f24_entry_id uuid,bank_transaction_id uuid,storage_path text NOT NULL,file_name text NOT NULL DEFAULT 'file.pdf',tipo text DEFAULT 'altro',includi_nell_invio boolean DEFAULT false,created_by uuid DEFAULT auth.uid(),source_denied boolean DEFAULT false,
 CHECK(num_nonnulls(documento_fiscale_id,invoice_id,fattura_ricevuta_id,company_cost_id,f24_entry_id,bank_transaction_id)=1),CHECK(storage_path LIKE company_id::text||'/%' AND storage_path NOT LIKE '%..%'));
ALTER TABLE public.fattura_allegati ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fattura_allegati TO authenticated;
CREATE FUNCTION public.e_super_admin_dentro(c uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_role(auth.uid(),'super_admin')AND c=public.get_my_company_id()$$;
`+billingHistoryFunction("20281030250000_fattura_allegati","fattura_allegati_stessa_azienda")+`
CREATE TRIGGER fattura_allegati_stessa_azienda BEFORE INSERT OR UPDATE OF company_id,invoice_id,documento_fiscale_id,fattura_ricevuta_id ON public.fattura_allegati FOR EACH ROW EXECUTE FUNCTION public.fattura_allegati_stessa_azienda();
`+policies.map(p=>`CREATE POLICY "${p.policyname}" ON ${p.tablename==="objects"?"storage.objects":"public.fattura_allegati"} AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual})`:""}${p.with_check?` WITH CHECK(${p.with_check})`:""};`).join("\n")
 +readFileSync("supabase/migrations/20290903208000_action_permissions_billing_attachment_access.sql","utf8");
}
