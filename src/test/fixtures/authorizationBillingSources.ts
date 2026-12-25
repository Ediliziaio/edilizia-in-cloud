import {readFileSync} from "node:fs";
import {authorizationBillingDeleteFixture} from "./authorizationBillingDelete";
import {billingHistoryFunction} from "./authorizationBillingCanonicalNative";
import native from "./authorization-billing-source-commands.json";
/** Actual source constructors and VAT arithmetic; source membership and RLS
 * are synthetic here and run against the real graph in the full replay. */
export function authorizationBillingSourcesFixture(){
 const history=readFileSync("supabase/migrations/20291231210000_manutenzioni_contratto_unico.sql","utf8");
 const helper=history.match(/create or replace function private\.manutenzione_libera_canone\([\s\S]*?grant execute on function private\.manutenzione_libera_canone\(uuid, date, date\) to authenticated;/i);
 if(!helper)throw Error("Missing canonical period check");
 return authorizationBillingDeleteFixture()+`
ALTER TABLE public.fattura_ordine ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT ON public.fattura_ordine TO authenticated;
CREATE POLICY native_invoice_order ON public.fattura_ordine FOR INSERT TO authenticated WITH CHECK(public.has_permission(auth.uid(),'can_view_billing'));
CREATE TABLE public.tickets(id uuid PRIMARY KEY,company_id uuid,documento_fiscale_id uuid,scadenza_id uuid,pagato boolean,a_pagamento boolean,order_id uuid);
CREATE TABLE public.contratti_manutenzione(id uuid PRIMARY KEY,company_id uuid,data_inizio date,data_scadenza date);
CREATE TABLE public.manutenzione_fatture_canone(company_id uuid,contratto_id uuid,documento_id uuid,periodo_dal date,periodo_al date,UNIQUE(contratto_id,periodo_dal,periodo_al));
${helper[0]}
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contratti_manutenzione ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manutenzione_fatture_canone ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_ticket ON public.tickets TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_edit_tickets'))WITH CHECK(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_edit_tickets'));
CREATE POLICY native_contract ON public.contratti_manutenzione TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_view_manutenzione'))WITH CHECK(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_view_manutenzione'));
CREATE POLICY native_contract_invoice ON public.manutenzione_fatture_canone TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_view_manutenzione'))WITH CHECK(company_id=public.get_my_company_id()AND public.has_permission(auth.uid(),'can_view_manutenzione'));
GRANT SELECT,INSERT,UPDATE ON public.tickets,public.contratti_manutenzione,public.manutenzione_fatture_canone TO authenticated;
`+billingHistoryFunction("20290808090000_ddt_fatturazione_cumulativa","ddt_righe_fattura")
 +native.functions.map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")+`
ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure) RENAME TO billing_remove_native_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)RETURNS TABLE(funzione regprocedure,ristretta boolean)LANGUAGE sql AS $$
 SELECT * FROM private.billing_remove_native_discovery(rpc)
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('private.commercial_raw_rpc_1377789(uuid,uuid,jsonb)',false),('private.commercial_rls_rpc_1377789(uuid,uuid,jsonb)',true))f(sig,restricted)
 WHERE rpc='public.documento_fattura_da_ddt(uuid,uuid,jsonb)'::regprocedure$$;
`+readFileSync("supabase/migrations/20290913205000_action_permissions_billing_source_constructors.sql","utf8")
 +readFileSync("supabase/migrations/20290913205500_action_permissions_billing_conversion_command.sql","utf8");
}
