import {readFileSync} from "node:fs";
import {authorizationBillingEmitFixture} from "./authorizationBillingEmit";
import commands from "./authorization-billing-native-commands.json";
import edit from "./authorization-billing-edit-native.json";
import native from "./authorization-billing-native.json";
import guards from "./authorization-billing-guards-native.json";
/** Pinned removal, restore and evidence predicates plus actual fiscal triggers.
 * Source identity/RLS primitives stay synthetic; the full replay supplies them. */
export function authorizationBillingDeleteFixture(){
 const functions=commands.functions.filter(f=>f.signature.includes("774742")).concat(edit.functions.filter(f=>f.signature.includes("1153026")));
 return authorizationBillingEmitFixture()+`
CREATE TABLE public.movimenti_cassa_native(documento_id uuid);
ALTER TABLE public.order_installments ADD COLUMN documento_fiscale_id uuid;
CREATE TABLE public.appalto_sal(documento_fiscale_id uuid);
CREATE TABLE public.generale_fatture(documento_id uuid);
ALTER TABLE public.ritenute_bonifici ADD COLUMN documento_id uuid;
CREATE TABLE public.archivio_sostitutivo(documento_id uuid);
`+functions.map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")
 +native.functions.filter(f=>f.signature.startsWith("documento_elimina_bozza(")).concat(guards.functions.filter(f=>f.signature.startsWith("documento_fattura_mai_uscita("))).map(f=>f.definition+";").join("\n")
 +edit.functions.filter(f=>f.signature.startsWith("documento_ripristina(")).map(f=>f.definition+";").join("\n")
 +guards.functions.filter(f=>f.signature.includes("commercial_rls_rpc_1425278")).map(f=>f.definition+";").join("\n")+`
CREATE TABLE private.commercial_rpc_versions(signature text PRIMARY KEY,implementation text,original_definition text);
INSERT INTO private.commercial_rpc_versions SELECT 'documento_fattura_mai_uscita(documenti_fiscali)','conditional_invoker',replace(pg_get_functiondef('private.commercial_raw_rpc_1425278(public.documenti_fiscali)'::regprocedure),'FUNCTION private.commercial_raw_rpc_1425278(','FUNCTION public.documento_fattura_mai_uscita(');
CREATE FUNCTION public.commercial_guard_rpc_1425278(p_doc public.documenti_fiscali)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $guard$
BEGIN PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]);RETURN private.commercial_raw_rpc_1425278($1);END $guard$;

ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure) RENAME TO billing_emit_native_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)RETURNS TABLE(funzione regprocedure,ristretta boolean)LANGUAGE sql AS $$
 SELECT * FROM private.billing_emit_native_discovery(rpc)
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.documento_elimina_bozza(uuid)','private.commercial_raw_rpc_774742(uuid)',false),('public.documento_elimina_bozza(uuid)','private.commercial_rls_rpc_774742(uuid)',true),
 ('public.documento_ripristina(uuid)','private.commercial_raw_rpc_1153026(uuid)',false),('public.documento_ripristina(uuid)','private.commercial_rls_rpc_1153026(uuid)',true),
 ('public.documento_fattura_mai_uscita(public.documenti_fiscali)','private.commercial_raw_rpc_1425278(public.documenti_fiscali)',false))f(original,sig,restricted)
 WHERE rpc=f.original::regprocedure$$;
`+readFileSync("supabase/migrations/20290810204000_action_permissions_billing_delete_commands.sql","utf8");
}
