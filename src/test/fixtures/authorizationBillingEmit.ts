import {readFileSync} from "node:fs";
import {authorizationBillingEditFixture} from "./authorizationBillingEdit";
import {billingHistoryFunction,billingEmissionCanonicalSetup} from "./authorizationBillingCanonicalNative";
import native from "./authorization-billing-native.json";
import numbering from "./authorization-billing-numbering-native.json";
import credits from "./authorization-ledger-source-credit-native.json";
/** Pinned actual numbering, dates, validation and emit bodies. Source graph
 * primitives remain synthetic here; the canonical chain supplies the real graph. */
export function authorizationBillingEmitFixture(canonical=false){
 const functions=numbering.functions.filter(f=>f.signature.startsWith("private.")&&/728597|768851/.test(f.signature)||f.signature.startsWith("documento_numero_nella_serie(")||f.signature.startsWith("documento_emetti(")||f.signature.startsWith("documento_assegna_numero("));
 return authorizationBillingEditFixture()+`
ALTER TABLE public.fattura_ordine ADD COLUMN company_id uuid;
CREATE TABLE private.fattura_commessa_quote(company_id uuid,fattura_id uuid,ordine_id uuid);
CREATE FUNCTION private.fattura_riga_commerciale_visibile(c uuid,r jsonb)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.commercial_ancestor_access(c,r,'view')$$;
CREATE FUNCTION private.office_visible_order(uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
CREATE FUNCTION private.fattura_commessa_commerciale_visibile(uuid,uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
CREATE FUNCTION private.office_order_rights(uuid)RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT '{"amounts":true}'::jsonb$$;
`+billingHistoryFunction("20280904075000_validatori_piva_codice_fiscale","codice_fiscale_valido")
 +credits.map(f=>f.definition.replace(f.signature.startsWith("private.")?"private.fattura_nc_native_verifica(":"public.documento_stornato_totale(",f.signature.startsWith("private.")?"private.authorization_ledger_credit_sources_native(":"private.authorization_ledger_credit_native(")+";").join("\n")+`
REVOKE ALL ON FUNCTION private.authorization_ledger_credit_sources_native(uuid,uuid),private.authorization_ledger_credit_native(uuid) FROM PUBLIC,anon,authenticated,service_role;
`+functions.map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")
 +native.functions.filter(f=>f.signature.startsWith("documento_emetti_in_data(")||f.signature.startsWith("documento_emetti_oggi(")).map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`).join("\n")+`
`+(canonical?billingEmissionCanonicalSetup()+`
DO $canonical_factory$DECLARE s record;d text;mode text;BEGIN
 FOR s IN SELECT * FROM(VALUES('public.documento_emetti(uuid)','728597'),('public.documento_assegna_numero(uuid,integer)','768851'))x(sig,suffix) LOOP
 d:=pg_get_functiondef(s.sig::regprocedure);
 EXECUTE regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_'||s.suffix);
 d:=replace(d,'SECURITY DEFINER','SECURITY INVOKER');
 EXECUTE regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_'||s.suffix);
 END LOOP;END $canonical_factory$;
`+numbering.functions.filter(f=>f.signature.startsWith("documento_emetti(")||f.signature.startsWith("documento_assegna_numero(")).map(f=>f.definition+";").join("\n"):"")+`
ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure) RENAME TO billing_edit_native_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)RETURNS TABLE(funzione regprocedure,ristretta boolean)LANGUAGE sql AS $$
 SELECT * FROM private.billing_edit_native_discovery(rpc)
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.documento_emetti(uuid)','private.commercial_raw_rpc_728597(uuid)',false),('public.documento_emetti(uuid)','private.commercial_rls_rpc_728597(uuid)',true),
 ('public.documento_assegna_numero(uuid,integer)','private.commercial_raw_rpc_768851(uuid,integer)',false),('public.documento_assegna_numero(uuid,integer)','private.commercial_rls_rpc_768851(uuid,integer)',true))f(original,sig,restricted)
 WHERE rpc=f.original::regprocedure$$;
`+readFileSync("supabase/migrations/20290810203000_action_permissions_billing_emit.sql","utf8");
}
