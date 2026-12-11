import {readFileSync} from "node:fs";
import {billingHistoryFunction} from "./authorizationBillingCanonicalNative";
import {authorizationBillingStorageFixture} from "./authorizationBillingStorage";
import native from "./authorization-billing-receipt-readers-native.json";
import policies from "./authorization-billing-receipt-policies-native.json";
export const billingReceiptMigration=()=>readFileSync("supabase/migrations/20290913211800_action_permissions_billing_receipt_history.sql","utf8");
/** Both original reader bodies and policies are pinned. The canonical chain
 * supplies real commercial/bank primitives; this local fixture varies them. */
export function authorizationBillingReceiptHistoryBefore(canonical=false){
 const files=[["1043819","incassi_fattura","20281030293000_fattura_incassi_e_banca"],["1044689","pagamenti_fattura_importata","20281030294000_annulla_pagamento_importate"]];
 const definition=(f:typeof native.functions[number])=>{
  const source=files.find(([suffix])=>f.signature.includes("commercial_raw_rpc_"+suffix)||f.signature.includes("commercial_rls_rpc_"+suffix));
  if(!canonical||!source)return f.definition;
  let body=billingHistoryFunction(source[2],source[1]).replace("public."+source[1]+"(",f.signature.startsWith("private.commercial_raw")?"private.commercial_raw_rpc_"+source[0]+"(":"private.commercial_rls_rpc_"+source[0]+"(");
  if(f.signature.startsWith("private.commercial_rls"))body=body.replace("SECURITY DEFINER","SECURITY INVOKER");
  return body;
 };
 const table="TABLE(id uuid, data_movimento date, importo numeric, metodo text, riferimento text, note text, created_at timestamptz, parlante boolean, riconciliazione_id uuid, abbinamento text, bonifico_id uuid, bonifico_data date, bonifico_importo numeric, bonifico_descrizione text)";
 return authorizationBillingStorageFixture()+`
ALTER TABLE public.movimenti_cassa_native ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ADD COLUMN company_id uuid,ADD COLUMN tipo text,ADD COLUMN data_movimento date,ADD COLUMN importo numeric,ADD COLUMN metodo text,ADD COLUMN riferimento text,ADD COLUMN note text,ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE public.invoice_payments ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN created_by uuid;
ALTER TABLE public.bank_reconciliations ADD COLUMN match_type text,ADD COLUMN matched_at timestamptz DEFAULT now();
ALTER TABLE public.bank_transactions ADD COLUMN counterparty_name text,ADD COLUMN debtor_name text;
ALTER TABLE public.movimenti_cassa_native ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.movimenti_cassa_native TO authenticated;
ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_history_bank_source ON public.bank_reconciliations FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission_for_company(auth.uid(),'can_view_tesoreria',company_id));
CREATE POLICY native_history_bank_source ON public.bank_transactions FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND public.has_permission_for_company(auth.uid(),'can_view_tesoreria',company_id));
`+policies.map(p=>`CREATE POLICY "${p.policyname}" ON public.${p.tablename} AS ${p.permissive} FOR ${p.cmd} TO ${p.roles==="{public}"?"PUBLIC":"authenticated"}${p.qual?` USING(${p.qual})`:""}${p.with_check?` WITH CHECK(${p.with_check})`:""};`).join("\n")
 +native.functions.map(f=>definition(f)+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")
 +[["1043819","p_documento_id"],["1044689","p_invoice_id"]].map(([suffix,parameter])=>`CREATE FUNCTION public.commercial_guard_rpc_${suffix}(${parameter} uuid)RETURNS ${table} LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $guard$ BEGIN PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_${suffix}($1);END $guard$;`).join("\n")+`
ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure)RENAME TO billing_previous_receipt_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)RETURNS TABLE(funzione regprocedure,ristretta boolean)LANGUAGE sql AS $$
 SELECT * FROM private.billing_previous_receipt_discovery(rpc)
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.incassi_fattura(uuid)','private.commercial_raw_rpc_1043819(uuid)',false),('public.incassi_fattura(uuid)','private.commercial_rls_rpc_1043819(uuid)',true),
 ('public.pagamenti_fattura_importata(uuid)','private.commercial_raw_rpc_1044689(uuid)',false),('public.pagamenti_fattura_importata(uuid)','private.commercial_rls_rpc_1044689(uuid)',true))f(original,sig,restricted)
 WHERE rpc=f.original::regprocedure$$;
`;
}
export const authorizationBillingReceiptHistoryFixture=()=>authorizationBillingReceiptHistoryBefore()+billingReceiptMigration();
