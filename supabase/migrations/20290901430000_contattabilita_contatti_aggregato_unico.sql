-- Un solo aggregato, con le RLS di marketing_contacts applicate al chiamante.
BEGIN;
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
SET LOCAL search_path = '';
DO $check$ BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.marketing_contacts'::regclass) THEN
    RAISE EXCEPTION 'marketing_contacts RLS unexpectedly disabled';
  END IF;
  IF to_regprocedure('public.marketing_contatti_contattabilita(uuid,uuid)') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=to_regprocedure('public.marketing_contatti_contattabilita(uuid,uuid)')
      AND md5(prosrc)='3acf6de3e7fe12b7c26607e2fc22f83b' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'Contact reachability function already exists with different definition';
  END IF;
END $check$;
CREATE OR REPLACE FUNCTION public.marketing_contatti_contattabilita(p_company_id uuid, p_assigned_user_id uuid DEFAULT NULL)
RETURNS TABLE(total bigint, "withEmail" bigint, "withPhone" bigint, reachable bigint, unreachable bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $body$
  SELECT count(*) AS total,
    count(*) FILTER (WHERE c.email IS NOT NULL AND c.email <> '') AS "withEmail",
    count(*) FILTER (WHERE c.phone IS NOT NULL AND c.phone <> '') AS "withPhone",
    count(*) FILTER (WHERE (c.email IS NOT NULL AND c.email <> '') OR (c.phone IS NOT NULL AND c.phone <> '')) AS reachable,
    count(*) FILTER (WHERE (c.email IS NULL OR c.email = '') AND (c.phone IS NULL OR c.phone = '')) AS unreachable
  FROM public.marketing_contacts AS c
  WHERE c.company_id = p_company_id AND c.deleted_at IS NULL
    AND (p_assigned_user_id IS NULL OR c.assigned_to = p_assigned_user_id
      OR c.call_center_id = p_assigned_user_id OR c.follower_id = p_assigned_user_id);
$body$;
REVOKE ALL ON FUNCTION public.marketing_contatti_contattabilita(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketing_contatti_contattabilita(uuid,uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.marketing_contatti_contattabilita(uuid,uuid) IS
  'Contatori di contattabilità sulle righe visibili al chiamante. Il filtro assegnatario restringe le RLS, non le sostituisce. Stringhe vuote e NULL non contattabili; spazi invariati rispetto alla UI.';
DO $check$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid='public.marketing_contatti_contattabilita(uuid,uuid)'::regprocedure
    AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""']
    AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN
    RAISE EXCEPTION 'Unexpected contact reachability privileges';
  END IF;
END $check$;
COMMIT;
