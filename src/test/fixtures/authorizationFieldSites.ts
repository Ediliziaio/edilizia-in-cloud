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
CREATE POLICY field_site_native ON public.orders FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND public.authorization_test_source_visible(company_id));
CREATE TABLE private.authorization_test_site_ongoing(actor uuid,company_id uuid,rows jsonb);
CREATE FUNCTION public.programmazione_miei_cantieri(p_giorno date DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT s.rows FROM private.authorization_test_site_ongoing s WHERE s.actor=auth.uid() AND s.company_id=public.get_my_company_id()),'[]'::jsonb)
$$;
REVOKE ALL ON FUNCTION public.programmazione_miei_cantieri(date) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.programmazione_miei_cantieri(date) TO authenticated;
`;
