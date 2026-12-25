import {readFileSync} from "node:fs";
import {authorizationBillingDeleteFixture} from "./authorizationBillingDelete";
import lines from "./authorization-billing-line-policies.json";
/** Real runtime and fiscal commands; commercial graph primitives and view
 * labels are synthetic. Full-history artifacts-chain supplies the real graph. */
export function authorizationBillingArtifactsFixture(){
 const member=readFileSync("supabase/migrations/20290801123100_commercial_resource_access.sql","utf8").match(/CREATE FUNCTION private\.commercial_member[\s\S]*?\n\$\$;/)?.[0];
 if(!member)throw Error("Native membership source missing");
 const imported=readFileSync("supabase/migrations/20290913290000_action_permissions_scadenze_policy_contract.sql","utf8").match(/DO \$imported\$[\s\S]*?END \$imported\$;/);
 if(!imported)throw Error("Missing canonical imported invoice policies");
 return authorizationBillingDeleteFixture()+member+`
CREATE FUNCTION private.commercial_ancestor_allowed(actor uuid,c uuid,r jsonb,a text,depth integer DEFAULT 0,seen text[] DEFAULT '{}')
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT private.commercial_member(actor,c) AND NOT coalesce((r->>'source_denied')::boolean,false) AND NOT coalesce((r->>'source_private')::boolean,false)$$;
ALTER TABLE public.invoices ADD COLUMN invoice_number text,ADD COLUMN client_company_name text,ADD COLUMN issue_date date,ADD COLUMN deleted_at timestamptz;
ALTER TABLE public.orders ADD COLUMN deleted_at timestamptz;
CREATE TABLE public.invoice_lines(id uuid PRIMARY KEY,invoice_id uuid,company_id uuid,source_private boolean DEFAULT false);
ALTER TABLE public.invoice_lines ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.invoice_lines TO authenticated;
CREATE VIEW public.documenti_fiscali_elenco_con_importate WITH(security_invoker=true) AS
 SELECT id,company_id,'nativa'::text origine,tipo,stato,numero,cliente_snapshot->>'ragione_sociale' elenco_cliente,data_emissione,deleted_at FROM public.documenti_fiscali
 UNION ALL SELECT id,company_id,'importata','fattura','emessa',invoice_number,client_company_name,issue_date,deleted_at FROM public.invoices;
`+lines.map(p=>`CREATE POLICY "${p.policyname}" ON public.invoice_lines AS ${p.permissive} FOR ${p.cmd} TO authenticated${p.qual?` USING(${p.qual.replaceAll("\\n","\n")})`:""}${p.with_check?` WITH CHECK(${p.with_check.replaceAll("\\n","\n")})`:""};`).join("\n")
 +readFileSync("supabase/migrations/20290913206000_action_permissions_billing_artifact_and_service_reads.sql","utf8")+"\n"+imported[0];
}
