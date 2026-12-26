-- Paged children of an explicit, bounded set of progress phases.
-- No raw-table grants, policy replacements or ready bindings.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION private.authorization_field_progress_child_context(_company uuid,_phases uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=auth.uid();parent_rule jsonb;child_rule jsonb;parent_active boolean;child_active boolean;snapshot jsonb;orders uuid[];phase_ids uuid[];
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF _company IS NULL OR _phases IS NULL OR cardinality(_phases)>1000 OR array_position(_phases,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Elenco fasi operative non valido.' USING ERRCODE='22023';END IF;
 SELECT s.action_permissions->'actions'->'trasversale.5.2',s.action_permissions->'actions'->'trasversale.5.3'
 INTO parent_rule,child_rule FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=_company;
 IF private.authorization_target_is_administrator(_company,actor) THEN RETURN NULL;END IF;
 parent_active:=parent_rule IS NOT NULL AND parent_rule->>'decision' IS DISTINCT FROM 'inherit';
 child_active:=child_rule IS NOT NULL AND child_rule->>'decision' IS DISTINCT FROM 'inherit';
 IF NOT coalesce(parent_active,false) AND NOT coalesce(child_active,false) THEN RETURN NULL;END IF;
 IF(parent_active AND parent_rule->>'decision' IS DISTINCT FROM 'allow') OR(child_active AND child_rule->>'decision' IS DISTINCT FROM 'allow') THEN
  RAISE EXCEPTION 'Non puoi consultare queste sottofasi operative.' USING ERRCODE='42501';END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF(parent_active AND NOT public.authorization_allowed(snapshot,'trasversale.5.2',_company,false,private.authorization_field_entry_eligible(_company,actor,parent_rule->>'scope'),false,NULL,ARRAY[actor]))
 OR(child_active AND NOT public.authorization_allowed(snapshot,'trasversale.5.3',_company,false,private.authorization_field_entry_eligible(_company,actor,child_rule->>'scope'),false,NULL,ARRAY[actor])) THEN
  RAISE EXCEPTION 'Non puoi consultare queste sottofasi operative.' USING ERRCODE='42501';END IF;
 SELECT coalesce(array_agg(DISTINCT o.id),'{}'::uuid[]) INTO orders
 FROM public.orders o JOIN public.order_work_phases f ON f.order_id=o.id AND f.company_id=o.company_id
 WHERE o.company_id=_company AND o.deleted_at IS NULL AND f.id=ANY(_phases);
 WITH assignments AS MATERIALIZED(SELECT * FROM private.authorization_field_assignments(_company,actor,orders))
 SELECT coalesce(array_agg(f.id ORDER BY f.id),'{}'::uuid[]) INTO phase_ids
 FROM public.order_work_phases f JOIN assignments a ON a.order_id=f.order_id
 WHERE f.company_id=_company AND f.id=ANY(_phases) AND coalesce((a.context->>'assigned')::boolean,false)
 AND(coalesce((a.context->>'whole_order')::boolean,false) OR a.context->'phase_ids' ? f.id::text);
 RETURN jsonb_build_object('parent_ids',CASE WHEN parent_active THEN to_jsonb(phase_ids) ELSE NULL END,'child_override',coalesce(child_active,false),'phase_ids',phase_ids);
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_progress_child_context(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_field_progress_subphase_override(_company uuid,_phases uuid[],_after_position integer,_after_id uuid,_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE context jsonb;result jsonb;allowed_ids uuid[];
BEGIN
 IF _limit IS NULL OR _limit<1 OR _limit>1000 OR((_after_position IS NULL)<>(_after_id IS NULL)) THEN
  RAISE EXCEPTION 'Pagina operativa non valida.' USING ERRCODE='22023';END IF;
 context:=private.authorization_field_progress_child_context(_company,_phases);
 IF context IS NULL THEN RETURN NULL;END IF;
 IF NOT coalesce((context->>'child_override')::boolean,false) THEN
  RETURN jsonb_build_object('parent_ids',context->'parent_ids','overridden',false);END IF;
 allowed_ids:=ARRAY(SELECT x.value::uuid FROM jsonb_array_elements_text(context->'phase_ids') x(value));
 WITH page AS MATERIALIZED(SELECT s.id,s.phase_id,s.name,s.position,s.peso,s.fatta,s.fatta_il,s.percentuale,s.quantita_fatta,s.data_inizio,s.data_fine,s.giorni,s.in_parallelo,s.risorse,s.iniziata_il,s.giorni_lavorati
 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
 WHERE f.company_id=_company AND f.id=ANY(_phases) AND f.id=ANY(allowed_ids)
 AND(_after_id IS NULL OR(s.position,s.id)>(_after_position,_after_id))
 ORDER BY s.position,s.id LIMIT (_limit+1)), visible AS MATERIALIZED(SELECT * FROM page ORDER BY position,id LIMIT _limit)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'phase_id',s.phase_id,'name',s.name,'position',s.position,'peso',s.peso,'fatta',s.fatta,'fatta_il',s.fatta_il,'percentuale',s.percentuale,'quantita_fatta',s.quantita_fatta,'data_inizio',s.data_inizio,'data_fine',s.data_fine,'giorni',s.giorni,'in_parallelo',s.in_parallelo,'risorse',s.risorse,'iniziata_il',s.iniziata_il,'giorni_lavorati',s.giorni_lavorati) ORDER BY s.position,s.id) FROM visible s),'[]'::jsonb),'next',CASE WHEN EXISTS(SELECT 1 FROM page OFFSET _limit) THEN(SELECT jsonb_build_object('position',s.position,'id',s.id) FROM visible s ORDER BY s.position DESC,s.id DESC LIMIT 1) ELSE NULL END) INTO result;
 RETURN result||jsonb_build_object('overridden',true);
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_progress_subphase_override(uuid,uuid[],integer,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_progress_subphase_override(uuid,uuid[],integer,uuid,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_field_progress_subphases(_company uuid,_phases uuid[],_after_position integer DEFAULT NULL,_after_id uuid DEFAULT NULL,_limit integer DEFAULT 1000)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $function$
DECLARE context jsonb;result jsonb;parent_ids uuid[];
BEGIN
 context:=public.authorization_field_progress_subphase_override(_company,_phases,_after_position,_after_id,_limit);
 IF coalesce((context->>'overridden')::boolean,false) THEN RETURN context-'overridden';END IF;
 IF context IS NOT NULL AND context->'parent_ids'<>'null'::jsonb THEN
  parent_ids:=ARRAY(SELECT x.value::uuid FROM jsonb_array_elements_text(context->'parent_ids') x(value));END IF;
 -- Inheritance retains both native RLS fences, even with a positive parent.
 WITH page AS MATERIALIZED(SELECT s.id,s.phase_id,s.name,s.position,s.peso,s.fatta,s.fatta_il,s.percentuale,s.quantita_fatta,s.data_inizio,s.data_fine,s.giorni,s.in_parallelo,s.risorse,s.iniziata_il,s.giorni_lavorati
 FROM public.order_work_subphases s JOIN public.order_work_phases f ON f.id=s.phase_id
 WHERE f.company_id=_company AND f.id=ANY(_phases)
 AND(parent_ids IS NULL OR f.id=ANY(parent_ids))
 AND(_after_id IS NULL OR(s.position,s.id)>(_after_position,_after_id))
 ORDER BY s.position,s.id LIMIT (_limit+1)), visible AS MATERIALIZED(SELECT * FROM page ORDER BY position,id LIMIT _limit)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'phase_id',s.phase_id,'name',s.name,'position',s.position,'peso',s.peso,'fatta',s.fatta,'fatta_il',s.fatta_il,'percentuale',s.percentuale,'quantita_fatta',s.quantita_fatta,'data_inizio',s.data_inizio,'data_fine',s.data_fine,'giorni',s.giorni,'in_parallelo',s.in_parallelo,'risorse',s.risorse,'iniziata_il',s.iniziata_il,'giorni_lavorati',s.giorni_lavorati) ORDER BY s.position,s.id) FROM visible s),'[]'::jsonb),'next',CASE WHEN EXISTS(SELECT 1 FROM page OFFSET _limit) THEN(SELECT jsonb_build_object('position',s.position,'id',s.id) FROM visible s ORDER BY s.position DESC,s.id DESC LIMIT 1) ELSE NULL END) INTO result;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_progress_subphases(uuid,uuid[],integer,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_progress_subphases(uuid,uuid[],integer,uuid,integer) TO authenticated;
COMMIT;
