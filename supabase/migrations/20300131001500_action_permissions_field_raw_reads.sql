-- Restrictive field scopes on the original physical readers. No positive raw
-- grant: the native company/source RLS still has to permit every returned row.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION private.authorization_field_office_reader(_company uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT private.authorization_target_is_administrator(_company,_actor) OR(private.authorization_target_in_company(_company,_actor) AND
  CASE WHEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
   AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
  THEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
   AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text IN('company_admin','company_staff','salesperson','call_center'))
  ELSE EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=_actor AND p.company_id=_company
   AND r.role::text IN('company_admin','company_staff','salesperson','call_center','super_admin')) END
  AND(public.has_permission_for_company(_actor,'can_view_orders',_company) OR public.has_permission_for_company(_actor,'can_edit_orders',_company)));
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_office_reader(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_field_table_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();snapshot jsonb;entry record;company uuid;parent_rule jsonb;child_rule jsonb;
 parent_active boolean;child_active boolean;parent_allowed boolean;child_allowed boolean;
 order_batch uuid[];phase_map jsonb;batch_map jsonb;result jsonb:='{}'::jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ?| ARRAY['trasversale.5.2','trasversale.5.3']) THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 FOR entry IN SELECT s.company_id,s.action_permissions FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ?| ARRAY['trasversale.5.2','trasversale.5.3'] LOOP
  company:=entry.company_id;
  parent_rule:=entry.action_permissions->'actions'->'trasversale.5.2';child_rule:=entry.action_permissions->'actions'->'trasversale.5.3';
  parent_active:=parent_rule IS NOT NULL AND parent_rule->>'decision' IS DISTINCT FROM 'inherit';
  child_active:=child_rule IS NOT NULL AND child_rule->>'decision' IS DISTINCT FROM 'inherit';
  IF NOT coalesce(parent_active,false) AND NOT coalesce(child_active,false) THEN CONTINUE;END IF;
  -- Office reads have a distinct authority. A field denial must not remove
  -- the administrator/office's independent native order-view alternative.
  IF private.authorization_field_office_reader(company,actor) THEN CONTINUE;END IF;
  parent_allowed:=NOT coalesce(parent_active,false) OR public.authorization_allowed(snapshot,'trasversale.5.2',company,false,
   private.authorization_field_entry_eligible(company,actor,parent_rule->>'scope'),false,NULL,ARRAY[actor]);
  child_allowed:=NOT coalesce(child_active,false) OR public.authorization_allowed(snapshot,'trasversale.5.3',company,false,
   private.authorization_field_entry_eligible(company,actor,child_rule->>'scope'),false,NULL,ARRAY[actor]);
  phase_map:='{}'::jsonb;
  IF(parent_active AND parent_allowed) OR(child_active AND child_allowed AND parent_allowed) THEN
   -- One assignment batch per 200 candidate orders, never one snapshot/HR
   -- traversal for every row of a physical phase or child reader.
   FOR order_batch IN SELECT array_agg(candidate.id ORDER BY candidate.id) FROM(
    SELECT o.id,((row_number() OVER(ORDER BY o.id)-1)/200)::bigint AS batch FROM public.orders o
    WHERE o.company_id=company AND o.deleted_at IS NULL) candidate GROUP BY candidate.batch ORDER BY candidate.batch LOOP
    SELECT coalesce(jsonb_object_agg(f.id::text,true),'{}'::jsonb) INTO batch_map
    FROM private.authorization_field_assignments(company,actor,order_batch) a
    JOIN public.order_work_phases f ON f.order_id=a.order_id AND f.company_id=company
    WHERE coalesce((a.context->>'assigned')::boolean,false)
    AND(coalesce((a.context->>'whole_order')::boolean,false) OR a.context->'phase_ids' ? f.id::text);
    phase_map:=phase_map||batch_map;
   END LOOP;
  END IF;
  result:=result||jsonb_build_object(company::text,jsonb_build_object('parent_active',coalesce(parent_active,false),'child_active',coalesce(child_active,false),
   'parent_allowed',coalesce(parent_allowed,false),'child_allowed',coalesce(child_allowed,false),'phases',phase_map));
 END LOOP;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_table_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_table_context() TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_table_overlay(_context jsonb,_company uuid,_phase uuid,_child boolean)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $function$
 SELECT CASE WHEN _context->_company::text IS NULL THEN true ELSE
  (NOT coalesce((_context->_company::text->>'parent_active')::boolean,false) OR
   (coalesce((_context->_company::text->>'parent_allowed')::boolean,false) AND coalesce(_context->_company::text->'phases' ? _phase::text,false)))
  AND(NOT coalesce(_child,false) OR NOT coalesce((_context->_company::text->>'child_active')::boolean,false) OR
   (coalesce((_context->_company::text->>'child_allowed')::boolean,false) AND coalesce(_context->_company::text->'phases' ? _phase::text,false))) END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_table_overlay(jsonb,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_table_overlay(jsonb,uuid,uuid,boolean) TO authenticated;

DROP POLICY IF EXISTS authorization_field_phase_read ON public.order_work_phases;
CREATE POLICY authorization_field_phase_read ON public.order_work_phases AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_field_table_overlay((SELECT public.authorization_field_table_context()),company_id,id,false));
DROP POLICY IF EXISTS authorization_field_child_read ON public.order_work_subphases;
CREATE POLICY authorization_field_child_read ON public.order_work_subphases AS RESTRICTIVE FOR SELECT TO authenticated
 USING((SELECT public.authorization_field_table_context())='{}'::jsonb OR EXISTS(SELECT 1 FROM public.order_work_phases f WHERE f.id=order_work_subphases.phase_id
  AND public.authorization_field_table_overlay((SELECT public.authorization_field_table_context()),f.company_id,f.id,true)));
COMMIT;
