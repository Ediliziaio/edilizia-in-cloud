import {readFileSync} from "node:fs";
import {authorizationBillingFixture} from "./authorizationBilling";
import commands from "./authorization-billing-native-commands.json";
import native from "./authorization-billing-native.json";
import profile from "./authorization-billing-profile-native.json";
import numbering from "./authorization-billing-numbering-native.json";
/** Original business bodies; controlled source schema, without replacing the
 * candidate APIs or their permission/grant/delegation providers. */
export function authorizationBillingCommandsFixture(){
 const types=readFileSync("src/integrations/supabase/types.ts","utf8");const start=types.indexOf("      documenti_fiscali: {\n        Row: {");
 if(start<0)throw Error("Fiscal row schema unavailable");const block=types.slice(start,types.indexOf("        Insert:",start));
 const existing=new Set(["id","company_id","tipo","stato","ordine_id","deleted_at","source_denied"]);
 const extra=[...block.matchAll(/^ {10}(\w+): (.+)$/gm)].filter(([,name])=>!existing.has(name)).map(([,name,ts])=>{
  const type=ts.includes("Json")?"jsonb":ts.includes("number")?"numeric":ts.includes("boolean")?"boolean":name.endsWith("_id")||name.endsWith("_by")?"uuid":name==="data_emissione"?"date":name.endsWith("_at")?"timestamptz":"text";
  return `ADD COLUMN "${name}" ${type}`;
 });
 const functions=commands.functions.filter(f=>/625683|1377966/.test(f.signature));
 const anaStart=types.indexOf("      anagrafica_azienda: {\n        Row: {");const anaBlock=types.slice(anaStart,types.indexOf("        Insert:",anaStart));
 const anaColumns=[...anaBlock.matchAll(/^ {10}(\w+): (.+)$/gm)].map(([,name,ts])=>{
  const type=ts.includes("Json")?"jsonb":ts.includes("number")?"numeric":ts.includes("boolean")?"boolean":name==="id"||name.endsWith("_id")?"uuid":name.endsWith("_at")?"timestamptz":"text";
  return `"${name}" ${type}${name==="id"?" PRIMARY KEY DEFAULT gen_random_uuid()":name==="company_id"?" UNIQUE NOT NULL":name.startsWith("ultimo_numero_")?" DEFAULT 0":""}`;
 });
 return authorizationBillingFixture()+`
ALTER TABLE public.companies ADD COLUMN name text DEFAULT 'Synthetic company',ADD COLUMN vat_number text,ADD COLUMN fiscal_code text,ADD COLUMN legal_address text,ADD COLUMN legal_city text,ADD COLUMN legal_province text,ADD COLUMN legal_postal_code text,ADD COLUMN pec text,ADD COLUMN sdi_code text;
CREATE TABLE public.anagrafica_azienda(${anaColumns.join(",")});
ALTER TABLE public.anagrafica_azienda ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.anagrafica_azienda TO authenticated;
CREATE FUNCTION public.e_solo_campo() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role IN('employee','subcontractor')) AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role IN('company_admin','company_staff','super_admin','salesperson','call_center'))$$;
ALTER TABLE public.documenti_fiscali ${extra.join(",")};
GRANT SELECT,INSERT,UPDATE,DELETE ON public.documenti_fiscali TO authenticated;
CREATE TABLE private.documento_copie_richieste(company_id uuid,autore_id uuid,richiesta_id uuid,origine_id uuid,copia_id uuid,PRIMARY KEY(company_id,autore_id,richiesta_id));
ALTER TABLE private.documento_copie_richieste ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.documento_copie_richieste FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.orders ADD COLUMN source_private boolean DEFAULT false;
CREATE OR REPLACE VIEW public.orders_visibili WITH(security_invoker=true) AS SELECT * FROM public.orders WHERE company_id=public.get_my_company_id() AND NOT source_private;
`+profile.policies.map(p=>`CREATE POLICY "${p.policyname}" ON public.anagrafica_azienda AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual})`:""}${p.with_check?` WITH CHECK(${p.with_check})`:""};`).join("\n")
 +profile.functions.map(f=>f.definition+";").join("\n")+numbering.functions.filter(f=>f.signature.startsWith("genera_numero_documento_native(")).map(f=>f.definition+";").join("\n")
 +functions.map(f=>f.definition+`;REVOKE ALL ON FUNCTION ${f.signature} FROM PUBLIC,anon,authenticated,service_role;${f.proacl?.includes("authenticated=X")?`GRANT EXECUTE ON FUNCTION ${f.signature} TO authenticated;`:""}`).join("\n")+
 native.functions.filter(f=>/^(documento_crea|documento_duplica_bozza)\(/.test(f.signature)).map(f=>f.definition+`;REVOKE ALL ON FUNCTION public.${f.signature} FROM PUBLIC,anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION public.${f.signature} TO authenticated;`).join("\n")+`
CREATE OR REPLACE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure) RETURNS TABLE(funzione regprocedure,ristretta boolean) LANGUAGE sql AS $$
 SELECT f.sig::regprocedure,f.restricted FROM(VALUES
 ('public.documento_crea(uuid,jsonb)','private.commercial_raw_rpc_625683(uuid,jsonb)',false),
 ('public.documento_crea(uuid,jsonb)','private.commercial_rls_rpc_625683(uuid,jsonb)',true),
 ('public.documento_duplica_bozza(uuid,uuid,uuid,jsonb)','private.commercial_raw_rpc_1377966(uuid,uuid,uuid,jsonb)',false),
 ('public.documento_duplica_bozza(uuid,uuid,uuid,jsonb)','private.commercial_rls_rpc_1377966(uuid,uuid,uuid,jsonb)',true)
 ) f(original,sig,restricted) WHERE f.original::regprocedure=rpc$$;
`+readFileSync("supabase/migrations/20290810201000_action_permissions_billing_create.sql","utf8");
}
