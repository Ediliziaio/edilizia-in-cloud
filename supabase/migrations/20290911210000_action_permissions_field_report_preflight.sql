-- Assignment eligibility is a minimal write preflight, not a site-list read
-- grant. Header visibility cannot implicitly revoke an otherwise valid draft.
-- Native report RLS, payload guards, receipts and triggers remain authoritative.
-- No report grant, storage change, binding activation or actor parameter.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_field_report_preflight(_company uuid,_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();policy jsonb;assigned boolean:=false;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _order IS NULL THEN RAISE EXCEPTION 'Contesto rapportino non valido.' USING ERRCODE='22023';END IF;
 IF NOT private.authorization_target_in_company(_company,actor)
 OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=actor AND NOT coalesce(p.is_blocked,false))
 OR NOT (CASE WHEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=actor AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 THEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=actor AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())
  AND m.access_role::text IN('company_admin','company_staff','employee','subcontractor','salesperson','call_center'))
 ELSE EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=actor AND p.company_id=_company
  AND r.role::text IN('company_admin','company_staff','employee','subcontractor','salesperson','call_center','super_admin')) END) THEN
  RAISE EXCEPTION 'Contesto aziendale non autorizzato.' USING ERRCODE='42501';END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company;
 IF NOT private.authorization_target_is_administrator(_company,actor) AND EXISTS(
  SELECT 1 FROM unnest(ARRAY['trasversale.5.2','trasversale.5.3']) a
  WHERE coalesce(policy->a->>'decision','inherit')<>'inherit') THEN
  -- Same authoritative assignment primitive as the report payload fence.
  assigned:=coalesce((private.authorization_field_assignment(_company,actor,_order)->>'assigned')::boolean,false);
 ELSE
  -- Preserve the former additive assignment sources, including legacy
  -- materialized access and planned end dates that were not expirations.
  -- Only own identity/assignment existence is returned; never an order row.
  SELECT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=_order AND o.company_id=_company AND o.deleted_at IS NULL AND(
   EXISTS(SELECT 1 FROM public.order_campo_assignments a WHERE a.company_id=_company AND a.order_id=o.id AND a.user_id=actor)
   OR EXISTS(SELECT 1 FROM public.order_employees a JOIN public.employees e ON e.id=a.employee_id
    WHERE a.order_id=o.id AND e.company_id=_company AND e.user_id=actor)
   OR EXISTS(SELECT 1 FROM public.contratti_subappalto c
    JOIN public.subappaltatori_sicurezza ss ON ss.id=c.subappaltatore_id AND ss.company_id=_company
    JOIN public.subappaltatori s ON s.id=ss.campo_subappaltatore_id AND s.company_id=_company
    WHERE c.company_id=_company AND c.order_id=o.id AND c.stato='attivo' AND s.user_id=actor)
   OR EXISTS(SELECT 1 FROM public.order_external_teams a JOIN public.external_teams t ON t.id=a.external_team_id AND t.company_id=_company
    JOIN public.subappaltatori s ON s.id=t.subappaltatore_id AND s.company_id=_company WHERE a.order_id=o.id AND s.user_id=actor)
   OR EXISTS(SELECT 1 FROM private.programmazione_incarichi_utenti(o.id,(now() AT TIME ZONE 'Europe/Rome')::date)i
    WHERE i.user_id=actor AND i.company_id=_company)
  )) INTO assigned;
 END IF;
 RETURN jsonb_build_object('actor',actor,'company',_company,'order',_order,'assigned',assigned);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_report_preflight(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_report_preflight(uuid,uuid) TO authenticated;
COMMIT;
