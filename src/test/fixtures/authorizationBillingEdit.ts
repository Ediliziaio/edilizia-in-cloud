import {readFileSync} from "node:fs";
import {authorizationBillingCommandsFixture} from "./authorizationBillingCommands";
import edit from "./authorization-billing-edit-native.json";
import guards from "./authorization-billing-guards-native.json";
import triggers from "./authorization-billing-triggers-native.json";
/** Actual editing, immutability and version triggers; no replacement business
 * predicates. Empty evidence tables are synthetic and tested independently. */
export function authorizationBillingEditFixture(){
 const functions=edit.functions.filter(f=>f.signature.includes("600538"));
 const version=triggers.find(f=>f.signature==="versione_riga()")!;
 return authorizationBillingCommandsFixture()+`
ALTER TABLE public.documenti_fiscali ALTER COLUMN version SET DEFAULT 1;
CREATE TABLE public.documenti_fiscali_storico(documento_id uuid,company_id uuid,operazione text,esito text,stato_prima text,stato_dopo text,campi text[],differenze jsonb,motivo text);
ALTER TABLE public.documenti_fiscali_storico ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.documenti_fiscali_storico FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE public.billing_sync_log(company_id uuid,provider text,status text,documento_fiscale_id uuid,invoice_id uuid);
CREATE TABLE public.email_delivery_log(company_id uuid,template_type text,metadata jsonb,status text);
CREATE TABLE private.documento_email_richieste(company_id uuid,documento_id uuid,stato text);
CREATE FUNCTION auth.role()RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated')$$;
`+guards.functions.filter(f=>!f.signature.startsWith("documento_fattura_mai_uscita(")&&!f.signature.includes("commercial_rls_")).map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;`).join("\n")
 +version.definition+`;CREATE TRIGGER trg_doc_proteggi_emessi BEFORE UPDATE OR DELETE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION public.documenti_fiscali_proteggi_emessi();
CREATE TRIGGER trg_versione_riga BEFORE UPDATE ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION public.versione_riga();
`+functions.map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")
 +edit.functions.filter(f=>f.signature.startsWith("documento_fiscale_aggiorna(")).map(f=>f.definition+";").join("\n")+`
ALTER FUNCTION private.fattura_rpc_implementazioni(regprocedure) RENAME TO billing_create_native_discovery;
CREATE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure) RETURNS TABLE(funzione regprocedure,ristretta boolean) LANGUAGE sql AS $$
 SELECT * FROM private.billing_create_native_discovery(rpc)
 UNION ALL SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('private.commercial_raw_rpc_600538(uuid,jsonb)',false),('private.commercial_rls_rpc_600538(uuid,jsonb)',true))f(sig,restricted)
 WHERE rpc='public.documento_fiscale_aggiorna(uuid,jsonb)'::regprocedure$$;
`+readFileSync("supabase/migrations/20290903202000_action_permissions_billing_edit.sql","utf8");
}
