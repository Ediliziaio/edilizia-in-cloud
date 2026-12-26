import { readFileSync } from "node:fs";

const migration = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8");
const original = migration("20281018200000_campo_giorni_e_correzioni_timbrature");
const start = original.indexOf("create or replace function public.campo_rapportino_verifica_flusso()");
if (start < 0) throw Error("Missing native report flow");
let flow = original.slice(start, original.indexOf("end $$;", start) + 7);
for (const name of ["20281019220000_settimo_controllo", "20281019250000_nono_controllo", "20281019280000_dodicesimo_controllo"]) {
  const source = migration(name);
  const offset = source.indexOf("select pg_temp.correggi('public.campo_rapportino_verifica_flusso()'");
  if (offset < 0) throw Error("Missing report flow patch " + name);
  const call = source.slice(offset), pattern = call.match(/\$re\$([\s\S]*?)\$re\$/)?.[1], replacement = call.match(/\$to\$([\s\S]*?)\$to\$/)?.[1];
  if (!pattern || !replacement || !new RegExp(pattern).test(flow)) throw Error("Changed native report flow anchor " + name);
  flow = flow.replace(new RegExp(pattern), (...args: unknown[]) => replacement.replace(/\\([0-9]+)/g, (_match, n: string) => String(args[Number(n)])));
}
const thirteenth = migration("20281019300000_tredicesimo_controllo");
for (const match of thirteenth.matchAll(/select pg_temp\.sostituisci\('public\.campo_rapportino_verifica_flusso\(\)',\s*\$v\$([\s\S]*?)\$v\$,\s*\$n\$([\s\S]*?)\$n\$\);/g)) {
  if (!flow.includes(match[1])) throw Error("Changed native self-decision anchor");
  flow = flow.replace(match[1], match[2]);
}
const cancellation = migration("20290422150100_rapportini_annullo_proprio_ufficio"), old = cancellation.match(/\$old\$([\s\S]*?)\$old\$/)?.[1], next = cancellation.match(/\$new\$([\s\S]*?)\$new\$/)?.[1];
if (!old || !next || !flow.includes(old)) throw Error("Changed native report cancellation anchor");
flow = flow.replace(old, next);
if (!flow.includes("non il proprio") || !flow.includes("new.annullato_da = v_uid")) throw Error("Native report flow reconstruction incomplete");

/** Real flow body and all subsequent patches; controlled source schema/RLS.
 * Economic effects and the commercial factory are proved by the full chain. */
const whatsappSource=migration("20290422230000_whatsapp_rapportini_squadra"), whatsappStart=whatsappSource.indexOf("create or replace function public.whatsapp_contesto_rapportino(");
if(whatsappStart<0)throw Error("Missing native WhatsApp report context");
const whatsapp=whatsappSource.slice(whatsappStart,whatsappSource.indexOf("$$;",whatsappStart)+3);
export const authorizationWorkReportsFixture = `
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated')$$;
ALTER TABLE public.campo_rapportini ADD COLUMN approvato boolean DEFAULT false,ADD COLUMN approvato_da uuid,ADD COLUMN approvato_at timestamptz,
 ADD COLUMN motivo_rifiuto text,ADD COLUMN presenze jsonb DEFAULT '[]',ADD COLUMN foto_urls jsonb DEFAULT '[]',ADD COLUMN ore_straordinario numeric,
 ADD COLUMN lavoro_completato boolean DEFAULT false,ADD COLUMN firma_cliente_url text,ADD COLUMN firma_cliente_nome text,
 ADD COLUMN costo_manodopera numeric,ADD COLUMN costo_registrato_at timestamptz,ADD COLUMN presenze_registrate jsonb,
 ADD COLUMN ufficio_employee_id uuid,ADD COLUMN ufficio_created_by uuid,ADD COLUMN annullato_da uuid;
CREATE TABLE public.giornale_lavori(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,stato text DEFAULT 'bozza',source_rapportini_ids uuid[]);
ALTER TABLE public.giornale_lavori ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.giornale_lavori TO authenticated;
CREATE POLICY native_journal_read ON public.giornale_lavori FOR SELECT TO authenticated USING(company_id=public.get_my_company_id());
CREATE TABLE public.appalto_rendiconto_righe(stato text,rapportino_id uuid,voce_libera_id uuid);
CREATE TABLE public.rapportino_voci_libere(id uuid,rapportino_id uuid);
CREATE TABLE public.campo_regole_azienda(company_id uuid PRIMARY KEY,chi_compila text DEFAULT 'ognuno',giorni_indietro_rapportino integer DEFAULT 1);
CREATE FUNCTION public.campo_primo_giorno_ammesso(uuid) RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT current_date-coalesce((SELECT r.giorni_indietro_rapportino FROM public.campo_regole_azienda r WHERE r.company_id=$1),1)$$;
CREATE FUNCTION public.campo_lavoro_su_commessa(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((private.authorization_field_assignment(public.get_order_company_id($1),auth.uid(),$1)->>'assigned')::boolean,false)$$;
CREATE FUNCTION public.campo_e_ufficio(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=auth.uid() AND p.company_id=$1 AND r.role IN('company_staff','company_admin','super_admin'))$$;
CREATE FUNCTION public.puo_vedere_commessa(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=$1 AND o.company_id=public.get_my_company_id())$$;
CREATE FUNCTION public.user_can_access_company(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT private.authorization_target_in_company($1,auth.uid())$$;
CREATE FUNCTION public.utente_sola_lettura(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.company_id=$1 AND s.user_id=auth.uid()),false)$$;
CREATE FUNCTION public.campo_regole_per_ordine(uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT jsonb_build_object('chi_compila','ognuno','giorni_indietro_rapportino',7)$$;
CREATE FUNCTION public.campo_squadra_rapportino(uuid,date) RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT '[]'::jsonb$$;
${whatsapp}
REVOKE ALL ON FUNCTION public.whatsapp_contesto_rapportino(uuid,uuid,uuid,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_contesto_rapportino(uuid,uuid,uuid,date) TO service_role;
${flow}
REVOKE ALL ON FUNCTION public.campo_rapportino_verifica_flusso() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_campo_rapportino_verifica_flusso BEFORE INSERT OR UPDATE ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION public.campo_rapportino_verifica_flusso();
CREATE POLICY native_report_office ON public.campo_rapportini FOR ALL TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id));
CREATE POLICY native_report_office_read ON public.campo_rapportini FOR SELECT TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_view_orders',company_id));
`;
