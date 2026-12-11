import {readFileSync} from "node:fs";
import {authorizationBillingArtifactsFixture} from "./authorizationBillingArtifacts";
import policies from "./authorization-billing-storage-native.json";
/** Native financial file clauses and the exact parsed shared-original
 * comparator. Identity/finance primitives use the synthetic actor's row. */
export function authorizationBillingStorageFixture(){
 const original=readFileSync("supabase/migrations/20290803092200_originali_xml_emesse_visibilita_storage.sql","utf8");
 const guard=original.slice(original.indexOf("create schema fattura_xml_storage_interno;"),original.indexOf("create policy originale_xml_emessa_visibile"));
 return authorizationBillingArtifactsFixture()+`
ALTER TABLE public.invoices ADD COLUMN external_xml_url text;
CREATE TABLE public.fatture_ricevute(id uuid PRIMARY KEY,company_id uuid,xml_url text);
CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA storage TO authenticated;
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
CREATE FUNCTION storage.foldername(text)RETURNS text[] LANGUAGE sql IMMUTABLE AS $$SELECT string_to_array($1,'/')$$;
CREATE FUNCTION public.utente_super_admin()RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_role(auth.uid(),'super_admin')$$;
CREATE FUNCTION public.azienda_del_percorso(text)RETURNS uuid LANGUAGE sql IMMUTABLE AS $$SELECT split_part($1,'/',1)::uuid$$;
CREATE FUNCTION public.aziende_area(text[])RETURNS uuid[] LANGUAGE sql STABLE AS $$SELECT public.aziende_con_uno_dei_permessi($1)$$;
CREATE FUNCTION public.file_ordine_di_mia_commessa(text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
ALTER TABLE public.invoice_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY native_line_source ON public.invoice_lines FOR SELECT TO authenticated USING(company_id=public.get_my_company_id()AND NOT source_private);
GRANT SELECT ON public.invoice_lines TO authenticated;
`+guard+policies.map(p=>`CREATE POLICY "${p.policyname}" ON storage.objects AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual})`:""}${p.with_check?` WITH CHECK(${p.with_check})`:""};`).join("\n")
 +readFileSync("supabase/migrations/20290913200010_action_permissions_billing_storage.sql","utf8")
 +readFileSync("supabase/migrations/20290913207000_action_permissions_billing_artifact_storage.sql","utf8");
}
