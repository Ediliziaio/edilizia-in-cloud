import {readFileSync} from "node:fs";
import {authorizationLedgerCanonicalNativeFixture} from "./authorizationLedgerCanonicalNative";
import native from "./authorization-billing-native.json";
import policies from "./authorization-billing-read-policies.json";
import imported from "./authorization-billing-imported-policies.json";
/** Native document policies/helper; source schemas and identity primitives are synthetic. */
export const authorizationBillingFixture=()=>authorizationLedgerCanonicalNativeFixture().replace("ENUM('super_admin','company_admin','company_staff','customer')","ENUM('super_admin','company_admin','company_staff','customer','accountant')")+`
CREATE TABLE public.documenti_fiscali(id uuid PRIMARY KEY,company_id uuid,tipo text,stato text,ordine_id uuid,deleted_at timestamptz,source_denied boolean DEFAULT false);
CREATE TABLE public.fattura_ordine(fattura_id uuid,ordine_id uuid);
ALTER TABLE public.orders ADD COLUMN customer_id uuid;
ALTER TABLE public.invoices ADD COLUMN order_id uuid,ADD COLUMN client_id uuid,ADD COLUMN source_denied boolean DEFAULT false;
CREATE VIEW public.orders_visibili WITH(security_invoker=true) AS SELECT * FROM public.orders WHERE company_id=public.get_my_company_id();
CREATE FUNCTION public.aziende_con_permesso(p text) RETURNS uuid[] LANGUAGE sql STABLE SECURITY INVOKER AS $$SELECT coalesce(array_agg(c.id),'{}'::uuid[]) FROM public.companies c WHERE public.has_permission_for_company(auth.uid(),p,c.id)$$;
CREATE FUNCTION public.aziende_con_uno_dei_permessi(p text[]) RETURNS uuid[] LANGUAGE sql STABLE SECURITY INVOKER AS $$SELECT coalesce(array_agg(DISTINCT id),'{}'::uuid[]) FROM unnest(p) key CROSS JOIN LATERAL unnest(public.aziende_con_permesso(key)) id$$;
GRANT SELECT ON public.companies,public.documenti_fiscali,public.orders_visibili,public.fattura_ordine,public.invoices TO authenticated;
ALTER TABLE public.documenti_fiscali ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
`+native.functions.find(f=>f.signature==="puo_gestire_documento_fiscale(uuid,text)")!.definition+";\n"+
 policies.map(p=>`CREATE POLICY "${p.policyname}" ON public.documenti_fiscali AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual.replaceAll("\\n","\n")})`:""}${p.with_check?` WITH CHECK(${p.with_check.replaceAll("\\n","\n")})`:""};`).join("\n")+
 imported.map(p=>`CREATE POLICY "${p.policyname}" ON public.invoices AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual.replaceAll("\\n","\n")})`:""}${p.with_check?` WITH CHECK(${p.with_check.replaceAll("\\n","\n")})`:""};`).join("\n")+
 readFileSync("supabase/migrations/20290913200000_action_permissions_billing_context.sql","utf8")
 +readFileSync("supabase/migrations/20290913200005_action_permissions_billing_grants.sql","utf8");
