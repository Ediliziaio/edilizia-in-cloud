import { readFileSync } from "node:fs";

/** Only synthetic operational tables; no payroll, real accounts or CRM rows. */
export const authorizationFieldFixture = `
CREATE TABLE IF NOT EXISTS public.orders(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id));
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS deleted_at timestamptz,ADD COLUMN IF NOT EXISTS status text DEFAULT 'confermato',ADD COLUMN IF NOT EXISTS current_status_id uuid,ADD COLUMN IF NOT EXISTS fulfillment_status text;
CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,order_id uuid REFERENCES orders(id),company_id uuid REFERENCES companies(id),end_date date);
ALTER TABLE public.order_work_phases ADD COLUMN name text NOT NULL DEFAULT 'Fase operativa',ADD COLUMN status text NOT NULL DEFAULT 'da_iniziare',ADD COLUMN percentuale integer NOT NULL DEFAULT 0,ADD COLUMN position integer NOT NULL DEFAULT 0,ADD COLUMN importo_venduto numeric,ADD COLUMN start_date date,ADD COLUMN notes text,ADD COLUMN foto_urls jsonb DEFAULT '[]'::jsonb,ADD COLUMN completata_il timestamptz;
CREATE TABLE public.order_work_subphases(id uuid PRIMARY KEY,phase_id uuid REFERENCES order_work_phases(id),name text DEFAULT '',position integer DEFAULT 0,peso integer DEFAULT 1,fatta boolean DEFAULT false,fatta_il timestamptz,percentuale integer DEFAULT 0,quantita_fatta numeric,data_inizio date,data_fine date,giorni integer,in_parallelo boolean DEFAULT false,risorse integer,iniziata_il date,giorni_lavorati integer DEFAULT 0,internal_secret text DEFAULT 'must-not-leak');
CREATE TABLE public.order_work_phase_voci(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,phase_id uuid,subphase_id uuid,quantita numeric,unita text,costo_materiali numeric DEFAULT 999,costo_manodopera numeric DEFAULT 888,importo numeric DEFAULT 777);
CREATE TABLE public.employees(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),user_id uuid REFERENCES profiles(id),is_active boolean DEFAULT true);
CREATE TABLE public.order_campo_assignments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,user_id uuid,is_capocantiere boolean DEFAULT false,da_lavori boolean DEFAULT false,da_squadra_id uuid,da_programmazione boolean DEFAULT false,data_inizio date,data_fine_prevista date);
CREATE TABLE public.order_employees(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,employee_id uuid,phase_id uuid);
CREATE TABLE public.order_phase_assignments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,phase_id uuid,employee_id uuid,external_team_id uuid);
CREATE TABLE public.external_teams(id uuid PRIMARY KEY,company_id uuid,is_active boolean DEFAULT true,kind text,leader_user_id uuid,subappaltatore_id uuid,responsabile_hr_profilo_id uuid);
CREATE TABLE public.squadre_componenti(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,squadra_id uuid,hr_profilo_id uuid);
CREATE TABLE public.squadre_commesse(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,squadra_id uuid,order_id uuid,phase_id uuid,dal date,al date,capocantiere boolean DEFAULT false);
CREATE TABLE public.subappaltatori(id uuid PRIMARY KEY,company_id uuid,user_id uuid,is_active boolean DEFAULT true);
CREATE TABLE public.subappaltatori_sicurezza(id uuid PRIMARY KEY,company_id uuid,campo_subappaltatore_id uuid);
CREATE TABLE public.contratti_subappalto(id uuid PRIMARY KEY,company_id uuid,order_id uuid,subappaltatore_id uuid,stato text DEFAULT 'attivo',data_inizio date,data_fine_prevista date);
CREATE TABLE public.order_external_teams(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,external_team_id uuid,phase_id uuid);
CREATE TABLE public.programmazione_incarichi_cantiere(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,hr_profilo_id uuid,squadra_id uuid,ruolo text,dal date,al date,attivo boolean DEFAULT true,fino_chiusura boolean DEFAULT false);
CREATE TABLE public.programmazione_giornate(id uuid PRIMARY KEY,company_id uuid,giorno date,stato text DEFAULT 'bozza');
CREATE TABLE public.programmazione_interventi(id uuid PRIMARY KEY,company_id uuid,giornata_id uuid,order_id uuid,fase_id uuid,capo_hr_profilo_id uuid);
CREATE TABLE public.programmazione_persone(intervento_id uuid,company_id uuid,hr_profilo_id uuid);
CREATE FUNCTION public.commessa_aperta(uuid,uuid,text,text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce($3 NOT IN ('completato','archiviato'),true)$$;
CREATE FUNCTION private.programmazione_ruolo_base(uuid,text) RETURNS text LANGUAGE sql STABLE AS $$SELECT CASE $2 WHEN 'responsabile_personalizzato' THEN 'responsabile' ELSE $2 END$$;
`;

/** A controlled RLS source boundary for projection/role tests, not live policies. */
export const authorizationFieldReadFixture = `
CREATE TABLE private.authorization_test_field_source(company_id uuid PRIMARY KEY,visible boolean,children_visible boolean DEFAULT true);
CREATE FUNCTION public.authorization_test_source_visible(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT s.visible FROM private.authorization_test_field_source s WHERE s.company_id=$1),false)$$;
ALTER TABLE public.order_work_phases ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.order_work_phases TO authenticated;
CREATE POLICY field_legacy_read ON public.order_work_phases FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND(public.has_permission_for_company(auth.uid(),'can_view_orders',company_id) OR EXISTS(SELECT 1 FROM public.order_campo_assignments a WHERE a.order_id=order_work_phases.order_id AND a.user_id=auth.uid())));
GRANT SELECT ON public.order_campo_assignments TO authenticated;
CREATE POLICY field_legacy_source ON public.order_work_phases AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_test_source_visible(company_id));
CREATE FUNCTION public.authorization_test_children_visible(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT s.children_visible FROM private.authorization_test_field_source s WHERE s.company_id=$1),false)$$;
ALTER TABLE public.order_work_subphases ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.order_work_subphases TO authenticated;
CREATE POLICY field_child_legacy ON public.order_work_subphases FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=order_work_subphases.phase_id AND public.authorization_test_children_visible(f.company_id)));
CREATE FUNCTION public.user_assigned_to_order(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.order_campo_assignments a WHERE a.order_id=$1 AND a.user_id=auth.uid())$$;
${historicalQuantityReader()}

`;

/** The native quantity contract before the commercial wrapper, byte-extracted
 * from repository history. Wrapper/source behavior needs separate full replay. */
function historicalQuantityReader(): string {
  const sql = readFileSync(
    "supabase/migrations/20281213150000_rapportino_revoca_sicura.sql",
    "utf8",
  );
  const start = sql.indexOf(
    "create or replace function public.campo_quantita_sottofasi(p_order_id uuid)",
  );
  const end = sql.indexOf(
    "grant execute on function public.campo_quantita_sottofasi(uuid) to authenticated, service_role;",
    start,
  );
  if (start < 0 || end < 0)
    throw new Error("Historical quantity contract missing");
  return (
    sql.slice(start, end) +
    "grant execute on function public.campo_quantita_sottofasi(uuid) to authenticated, service_role;"
  );
}
/** Exact normalized public dispatcher frame; controlled legacy readers keep
 * the fixture's native RLS. No production raw function is invoked here. */
export const authorizationFieldLegacyPhaseReaderFixture = String.raw`
GRANT USAGE ON SCHEMA private TO authenticated,service_role;
-- Matches the live role metadata; this is only the isolated fixture.
GRANT USAGE ON SCHEMA auth TO service_role;
GRANT SELECT ON public.order_work_phases TO service_role;
CREATE FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('authorization.test_restricted',true),'')::boolean,false)
$$;
GRANT EXECUTE ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) TO authenticated,service_role;
CREATE FUNCTION public.commercial_guard_rpc_770001(p_order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'nome',f.name,'dal',f.start_date,'al',f.end_date,'tu',false,'squadra','Legacy team') ORDER BY f.position,f.id),'[]'::jsonb) FROM public.order_work_phases f WHERE f.order_id=p_order_id
$$;
REVOKE ALL ON FUNCTION public.commercial_guard_rpc_770001(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_guard_rpc_770001(uuid) TO authenticated,service_role;
CREATE FUNCTION private.commercial_rls_rpc_770001(p_order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER AS $$SELECT public.commercial_guard_rpc_770001(p_order_id)$$;
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_770001(uuid) TO authenticated,service_role;
CREATE FUNCTION public.campo_mie_fasi(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_770001($1); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_770001($1); ELSE RETURN public.commercial_guard_rpc_770001($1); END IF;END $function$;
REVOKE ALL ON FUNCTION public.campo_mie_fasi(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.campo_mie_fasi(uuid) TO authenticated,service_role;
`;

/** Same normalized public quantity frame as production; native aggregation is
 * extracted from history and confined to this synthetic database. */
export const authorizationFieldLegacyQuantityReaderFixture = String.raw`
${historicalQuantityReader().replaceAll("public.campo_quantita_sottofasi", "public.commercial_guard_rpc_770002")}
CREATE FUNCTION private.commercial_rls_rpc_770002(p_order_id uuid) RETURNS TABLE(subphase_id uuid,quantita numeric,unita text) LANGUAGE sql STABLE SECURITY INVOKER AS $$SELECT * FROM public.commercial_guard_rpc_770002(p_order_id)$$;
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_770002(uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.campo_quantita_sottofasi(p_order_id uuid) RETURNS TABLE(subphase_id uuid,quantita numeric,unita text) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_770002($1);RETURN; END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_770002($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_770002($1);RETURN; END IF;END $function$;
REVOKE ALL ON FUNCTION public.campo_quantita_sottofasi(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.campo_quantita_sottofasi(uuid) TO authenticated,service_role;
`;

/** Controlled inherited role source, keeping the real public dispatcher frame. */
export const authorizationFieldLegacyRoleReaderFixture = String.raw`
CREATE FUNCTION public.commercial_guard_rpc_770003(p_order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER AS $$
 SELECT jsonb_build_object('capocantiere',false,'esiste_capo',true,'caposquadra',false) WHERE EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.order_id=p_order_id)
$$;
REVOKE ALL ON FUNCTION public.commercial_guard_rpc_770003(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_guard_rpc_770003(uuid) TO authenticated,service_role;
CREATE FUNCTION private.commercial_rls_rpc_770003(p_order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER AS $$SELECT public.commercial_guard_rpc_770003(p_order_id)$$;
GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_770003(uuid) TO authenticated,service_role;
CREATE FUNCTION public.campo_mio_ruolo(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_770003($1); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_770003($1); ELSE RETURN public.commercial_guard_rpc_770003($1); END IF;END $function$;
REVOKE ALL ON FUNCTION public.campo_mio_ruolo(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.campo_mio_ruolo(uuid) TO authenticated,service_role;
`;
