-- Minimal operational read facade. Bindings remain NOT ready until every
-- old reader, report write and storage path in the field contract is closed.
-- An inherited call uses the original table RLS in an invoker function.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_field_entry_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT _scope='assigned' AND private.authorization_target_in_company(_company,_actor)
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false))
 AND(
  EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
   WHERE p.id=_actor AND p.company_id=_company AND r.role::text IN('employee','subcontractor'))
  OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
   AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text IN('employee','subcontractor'))
 );
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_entry_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_field_phase_override(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();company uuid;rule jsonb;snapshot jsonb;assignment jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 -- One lookup per request, no snapshot or HR traversal for unchanged users.
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ? 'trasversale.5.2') THEN RETURN NULL;END IF;
 SELECT o.company_id INTO company FROM public.orders o WHERE o.id=_order;
 IF company IS NULL THEN RETURN NULL;END IF;
 IF private.authorization_target_is_administrator(company,actor) THEN RETURN NULL;END IF;
 SELECT s.action_permissions->'actions'->'trasversale.5.2' INTO rule
 FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=company;
 IF rule IS NULL OR rule->>'decision'='inherit' THEN RETURN NULL;END IF;
 IF rule->>'decision'='deny' THEN RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';END IF;
 snapshot:=private.authorization_build_snapshot(actor,company);
 assignment:=private.authorization_field_assignment(company,actor,_order);
 IF NOT public.authorization_allowed(snapshot,'trasversale.5.2',company,false,
   private.authorization_field_entry_eligible(company,actor,rule->>'scope'),false,NULL,
   CASE WHEN coalesce((assignment->>'assigned')::boolean,false) THEN ARRAY[actor] ELSE '{}'::uuid[] END) THEN
  RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';
 END IF;
 -- Explicit operational access returns no amount, note, document or CRM row.
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'status',f.status,
  'percentuale',f.percentuale,'end_date',f.end_date) ORDER BY f.position,f.id)
 FROM public.order_work_phases f WHERE f.order_id=_order AND f.company_id=company
 AND(coalesce((assignment->>'whole_order')::boolean,false) OR assignment->'phase_ids' ? f.id::text)),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_phase_override(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_phase_override(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_phases(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE overridden jsonb;
BEGIN
 overridden:=public.authorization_field_phase_override(_order);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 -- Preserve every legitimate existing RLS alternative. No actor parameter,
 -- security-definer table read or generic permission fallback on this path.
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'status',f.status,
  'percentuale',f.percentuale,'end_date',f.end_date) ORDER BY f.position,f.id)
 FROM public.order_work_phases f WHERE f.order_id=_order),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_phases(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_phases(uuid) TO authenticated;

COMMIT;
