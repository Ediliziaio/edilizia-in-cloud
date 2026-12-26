-- Operational children follow the same authoritative assignment as their phase.
-- No registration as ready: raw readers, writes and storage still need closure.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_field_read_context(_order uuid,_action text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();company uuid;rule jsonb;parent_rule jsonb;snapshot jsonb;assignment jsonb;
BEGIN
 IF _action NOT IN('trasversale.5.2','trasversale.5.3') OR _action IS NULL THEN RAISE EXCEPTION 'Attività operativa non valida.' USING ERRCODE='22023';END IF;
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ? _action) THEN RETURN NULL;END IF;
 SELECT o.company_id INTO company FROM public.orders o WHERE o.id=_order;
 IF company IS NULL THEN RETURN NULL;END IF;
 IF private.authorization_target_is_administrator(company,actor) THEN RETURN NULL;END IF;
 SELECT s.action_permissions->'actions'->_action INTO rule
 FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=company;
 IF rule IS NULL OR rule->>'decision'='inherit' THEN RETURN NULL;END IF;
 IF rule->>'decision'='deny' THEN RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';END IF;
 IF _action='trasversale.5.3' THEN
  SELECT s.action_permissions->'actions'->'trasversale.5.2' INTO parent_rule FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=company;
  IF parent_rule IS NOT NULL AND parent_rule->>'decision' IS DISTINCT FROM 'inherit' AND parent_rule->>'decision' IS DISTINCT FROM 'allow' THEN
   RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';END IF;
 END IF;
 snapshot:=private.authorization_build_snapshot(actor,company);
 assignment:=private.authorization_field_assignment(company,actor,_order);
 IF parent_rule->>'decision'='allow' AND NOT public.authorization_allowed(snapshot,'trasversale.5.2',company,false,
   private.authorization_field_entry_eligible(company,actor,parent_rule->>'scope'),false,NULL,
   CASE WHEN coalesce((assignment->>'assigned')::boolean,false) THEN ARRAY[actor] ELSE '{}'::uuid[] END) THEN
  RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';END IF;
 IF NOT public.authorization_allowed(snapshot,_action,company,false,
   private.authorization_field_entry_eligible(company,actor,rule->>'scope'),false,NULL,
   CASE WHEN coalesce((assignment->>'assigned')::boolean,false) THEN ARRAY[actor] ELSE '{}'::uuid[] END) THEN
  RAISE EXCEPTION 'Non puoi consultare queste fasi operative.' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('company_id',company,'assignment',assignment);
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_read_context(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_field_phase_override(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE context jsonb:=private.authorization_field_read_context(_order,'trasversale.5.2');
BEGIN
 IF context IS NULL THEN RETURN NULL;END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'status',f.status,
  'percentuale',f.percentuale,'end_date',f.end_date) ORDER BY f.position,f.id)
 FROM public.order_work_phases f WHERE f.order_id=_order AND f.company_id=(context->>'company_id')::uuid
 AND(coalesce((context->'assignment'->>'whole_order')::boolean,false) OR context->'assignment'->'phase_ids' ? f.id::text)),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_phase_override(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_phase_override(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_subphase_override(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE context jsonb:=private.authorization_field_read_context(_order,'trasversale.5.3');
BEGIN
 IF context IS NULL THEN RETURN NULL;END IF;
 -- Whitelist the existing operational DTO. Never expose future columns by
 -- serializing an entire row; subphases have no company, so join their phase.
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
  'id',s.id,'phase_id',s.phase_id,'name',s.name,'position',s.position,'peso',s.peso,
  'fatta',s.fatta,'fatta_il',s.fatta_il,'percentuale',s.percentuale,'quantita_fatta',s.quantita_fatta,
  'data_inizio',s.data_inizio,'data_fine',s.data_fine,'giorni',s.giorni,'in_parallelo',s.in_parallelo,
  'risorse',s.risorse,'iniziata_il',s.iniziata_il,'giorni_lavorati',s.giorni_lavorati)
  ORDER BY f.position,f.id,s.position,s.id)
 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
 WHERE f.order_id=_order AND f.company_id=(context->>'company_id')::uuid
 AND(coalesce((context->'assignment'->>'whole_order')::boolean,false) OR context->'assignment'->'phase_ids' ? f.id::text)),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_subphase_override(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_subphase_override(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_subphases(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE overridden jsonb;parent_scope jsonb;
BEGIN
 parent_scope:=public.authorization_field_phase_override(_order);
 overridden:=public.authorization_field_subphase_override(_order);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 -- Both tables keep their original RLS when no explicit field rule applies.
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
  'id',s.id,'phase_id',s.phase_id,'name',s.name,'position',s.position,'peso',s.peso,
  'fatta',s.fatta,'fatta_il',s.fatta_il,'percentuale',s.percentuale,'quantita_fatta',s.quantita_fatta,
  'data_inizio',s.data_inizio,'data_fine',s.data_fine,'giorni',s.giorni,'in_parallelo',s.in_parallelo,
  'risorse',s.risorse,'iniziata_il',s.iniziata_il,'giorni_lavorati',s.giorni_lavorati)
  ORDER BY f.position,f.id,s.position,s.id)
 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
 WHERE f.order_id=_order AND(parent_scope IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(parent_scope) p WHERE p->>'id'=f.id::text))),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_subphases(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_subphases(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_quantity_override(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE context jsonb:=private.authorization_field_read_context(_order,'trasversale.5.3');
BEGIN
 IF context IS NULL THEN RETURN NULL;END IF;
 -- A corrupted cross-order/company/subphase reference cannot disclose a
 -- quantity. Preserve the existing single-unit aggregation, without costs.
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('subphase_id',x.subphase_id,'quantita',x.quantita,'unita',x.unita) ORDER BY x.subphase_id)
 FROM(SELECT s.id AS subphase_id,sum(v.quantita)::numeric AS quantita,min(v.unita) AS unita
 FROM public.order_work_phase_voci v JOIN public.order_work_subphases s ON s.id=v.subphase_id
 JOIN public.order_work_phases f ON f.id=s.phase_id AND f.id=v.phase_id
 WHERE f.order_id=_order AND v.order_id=_order AND v.company_id=f.company_id
 AND f.company_id=(context->>'company_id')::uuid AND coalesce(v.quantita,0)>0
 AND(coalesce((context->'assignment'->>'whole_order')::boolean,false) OR context->'assignment'->'phase_ids' ? f.id::text)
 GROUP BY s.id HAVING count(DISTINCT lower(btrim(coalesce(v.unita,''))))=1)x),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_quantity_override(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_quantity_override(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_quantities(_order uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE overridden jsonb;parent_scope jsonb;
BEGIN
 parent_scope:=public.authorization_field_phase_override(_order);
 overridden:=public.authorization_field_quantity_override(_order);
 IF overridden IS NOT NULL THEN RETURN overridden;END IF;
 -- Keep the exact existing source restrictions and quantity semantics.
 -- This calls the existing public RPC as the authenticated caller, never as
 -- an owner/impersonated actor; the commercial factory stays untouched.
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('subphase_id',q.subphase_id,'quantita',q.quantita,'unita',q.unita) ORDER BY q.subphase_id)
 FROM public.campo_quantita_sottofasi(_order) q
 WHERE parent_scope IS NULL OR EXISTS(SELECT 1 FROM public.order_work_subphases s WHERE s.id=q.subphase_id AND EXISTS(SELECT 1 FROM jsonb_array_elements(parent_scope) p WHERE p->>'id'=s.phase_id::text))),'[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_quantities(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_quantities(uuid) TO authenticated;

COMMIT;
