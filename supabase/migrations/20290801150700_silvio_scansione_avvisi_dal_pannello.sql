SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.silvio_rileva_avvisi(p_company_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM public._solo_ufficio();
  PERFORM public.assert_company_access(p_company_id);
  RETURN public.silvio_detect_alerts(p_company_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.silvio_rileva_avvisi(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.silvio_rileva_avvisi(uuid) TO authenticated, service_role;