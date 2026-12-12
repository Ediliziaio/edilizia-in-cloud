-- Minimal labels for already requested operational sites. Inheritance keeps
-- the original protected view/RLS, including independent office visibility.
-- A positive assigned rule exposes only four header fields, never CRM/money.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_field_site_headers_override(_company uuid,_orders uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();rule jsonb;snapshot jsonb;result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _orders IS NULL OR cardinality(_orders)>1000 OR array_position(_orders,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Elenco intestazioni non valido.' USING ERRCODE='22023';END IF;
 IF private.authorization_target_is_administrator(_company,actor) THEN RETURN NULL;END IF;
 SELECT s.action_permissions->'actions'->'trasversale.5.1' INTO rule FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company;
 IF rule IS NULL OR rule->>'decision'='inherit' THEN RETURN NULL;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF NOT public.authorization_allowed(snapshot,'trasversale.5.1',_company,false,
  private.authorization_field_entry_eligible(_company,actor,rule->>'scope'),false,NULL,ARRAY[actor]) THEN
  RAISE EXCEPTION 'Non puoi consultare questi cantieri operativi.' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'order_code',o.order_code,'description',o.description,'indirizzo_lavori',o.indirizzo_lavori) ORDER BY o.id),'[]'::jsonb) INTO result
 FROM private.authorization_field_assignment_rows(_company,actor,_orders,(now() AT TIME ZONE 'Europe/Rome')::date,false)a
 JOIN public.orders o ON o.id=a.order_id AND o.company_id=_company AND o.deleted_at IS NULL
 WHERE coalesce((a.context->>'assigned')::boolean,false);
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_site_headers_override(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_site_headers_override(uuid,uuid[]) TO authenticated;

CREATE FUNCTION public.authorization_field_site_headers(_company uuid,_orders uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE overridden jsonb;result jsonb;
BEGIN
 -- The directly callable helper repeats every bound and action check.
 overridden:=public.authorization_field_site_headers_override(_company,_orders);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'order_code',o.order_code,'description',o.description,'indirizzo_lavori',o.indirizzo_lavori) ORDER BY o.id),'[]'::jsonb) INTO result
 FROM public.orders_visibili o WHERE o.id=ANY(_orders) AND o.company_id=_company AND o.deleted_at IS NULL;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_site_headers(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_site_headers(uuid,uuid[]) TO authenticated;
COMMIT;
