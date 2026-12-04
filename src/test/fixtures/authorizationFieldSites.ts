import { readFileSync } from "node:fs";
const source = readFileSync(
  "supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql",
  "utf8",
);
const native = source.match(
  /create or replace function public\.programmazione_miei_cantieri\(p_giorno date default null\)[\s\S]*?\nend \$\$;/i,
)?.[0];
if (!native) throw Error("Missing native scheduling site reader.");
/** Controlled operational source visibility. No production policies or data.
 * The full-history fixture also exercises the facade with the native sources. */
export const authorizationFieldSitesFixture = `
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_code text,ADD COLUMN IF NOT EXISTS description text,
 ADD COLUMN IF NOT EXISTS indirizzo_lavori text,ADD COLUMN IF NOT EXISTS percentuale_avanzamento integer,
 ADD COLUMN IF NOT EXISTS work_start_date date,ADD COLUMN IF NOT EXISTS work_end_date date,
 ADD COLUMN IF NOT EXISTS work_start_time time,ADD COLUMN IF NOT EXISTS work_end_time time,
 ADD COLUMN IF NOT EXISTS work_address text,ADD COLUMN IF NOT EXISTS work_lat double precision,ADD COLUMN IF NOT EXISTS work_lng double precision,
 ADD COLUMN IF NOT EXISTS reserved_amount numeric DEFAULT 987654;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.orders,public.order_campo_assignments,public.employees,public.subappaltatori,
 public.order_employees,public.subappaltatori_sicurezza,public.contratti_subappalto,public.external_teams,public.order_external_teams TO authenticated;
CREATE POLICY field_site_native ON public.orders FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_bloccato());
-- The live commercial source policies are restrictive. Keep that independent
-- fence even if another legitimate native alternative permits the row.
CREATE POLICY field_site_source ON public.orders AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_test_source_visible(company_id));
CREATE TABLE private.authorization_test_site_ongoing(actor uuid,company_id uuid,rows jsonb);
CREATE FUNCTION public.get_effective_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT public.get_my_company_id()$$;
CREATE FUNCTION private.programmazione_incarichi_utenti(p_order uuid,p_giorno date) RETURNS TABLE(user_id uuid,company_id uuid,ruolo text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (r->>'user_id')::uuid,(r->>'company_id')::uuid,CASE WHEN coalesce((r->>'is_capocantiere')::boolean,false) THEN 'responsabile' ELSE 'esecutore' END
 FROM private.authorization_test_site_ongoing s CROSS JOIN LATERAL jsonb_array_elements(s.rows)r
 WHERE s.actor=auth.uid() AND s.company_id=public.get_my_company_id() AND(r->>'id')::uuid=p_order
$$;
REVOKE ALL ON FUNCTION private.programmazione_incarichi_utenti(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
${native}
REVOKE ALL ON FUNCTION public.programmazione_miei_cantieri(date) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.programmazione_miei_cantieri(date) TO authenticated;
`;
