CREATE FUNCTION public.commercial_is_admin(p_company_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_admin(auth.uid(),p_company_id) $$;
REVOKE ALL ON FUNCTION public.commercial_is_admin(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_is_admin(uuid) TO authenticated;
-- Commercial source and execution fences. Services use the same resource decisions
-- as interactive users; a contact ID is not a grant to all its opportunities.
CREATE FUNCTION private.commercial_record_scope(p_company uuid,p_type text,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;r jsonb;parent jsonb;pip uuid;cal uuid;opp uuid;
BEGIN
 tab:=CASE p_type WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN jsonb_build_object('valid',true,'scope',NULL);END IF;
 IF p_id IS NULL THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
 EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 AND company_id=$2',tab) INTO r USING p_id,p_company;
 IF r IS NULL OR r->>'deleted_at' IS NOT NULL THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
 pip:=private.commercial_uuid(r->>'commercial_pipeline_id');cal:=private.commercial_uuid(r->>'commercial_calendar_id');opp:=coalesce(private.commercial_uuid(r->>'commercial_opportunity_id'),private.commercial_uuid(r->>'opportunity_id'));
 IF p_type='opportunity' AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type='pipeline' AND resource_id=private.commercial_uuid(r->>'pipeline_id')) THEN pip:=private.commercial_uuid(r->>'pipeline_id');opp:=p_id;END IF;
 IF opp IS NOT NULL AND p_type<>'opportunity' THEN
  parent:=private.commercial_record_scope(p_company,'opportunity',opp);
  IF parent->>'valid'<>'true' THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
  pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));
 END IF;
 IF cal IS NULL AND private.commercial_uuid(r->>'calendar_id') IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company AND c.id=private.commercial_uuid(r->>'calendar_id') AND(
 to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb OR EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=p_company AND p.resource_type='calendar' AND p.resource_id=c.id))) THEN cal:=private.commercial_uuid(r->>'calendar_id');END IF;
 IF pip IS NULL AND cal IS NULL THEN RETURN jsonb_build_object('valid',true,'scope',NULL);END IF;
 RETURN jsonb_build_object('valid',true,'scope',jsonb_build_object('pipeline_id',pip,'calendar_id',cal,'opportunity_id',opp));
END $$;
CREATE FUNCTION private.commercial_resolve_event_scope(p_company uuid,p_type text,p_id text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;source_id uuid;source_type text;source_row jsonb;candidate jsonb;tab text;
BEGIN
 result:=private.commercial_record_scope(p_company,p_type,private.commercial_uuid(p_id));
 IF result->>'valid'<>'true' THEN RETURN result;END IF;
 IF p_payload->>'redacted'='true' THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
 FOREACH source_type IN ARRAY ARRAY['appointment','opportunity'] LOOP
  source_id:=private.commercial_uuid(p_payload->>(source_type||'_id'));
  IF source_id IS NULL THEN CONTINUE;END IF;
  tab:=CASE source_type WHEN 'appointment' THEN 'appointments' ELSE 'marketing_opportunities' END;
  EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 AND company_id=$2',tab) INTO source_row USING source_id,p_company;
  IF source_row IS NULL OR(p_type='contact' AND source_row->>'contact_id' IS DISTINCT FROM p_id) THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
  candidate:=private.commercial_record_scope(p_company,source_type,source_id);
  IF candidate->>'valid'<>'true' THEN RETURN candidate;END IF;
  IF candidate->'scope'<>'null'::jsonb THEN
   IF result->'scope'<>'null'::jsonb AND(result->'scope'->>'pipeline_id' IS DISTINCT FROM candidate->'scope'->>'pipeline_id' OR result->'scope'->>'calendar_id' IS NOT NULL AND result->'scope'->>'calendar_id' IS DISTINCT FROM candidate->'scope'->>'calendar_id') THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
   result:=candidate;
  END IF;
 END LOOP;
 RETURN result;
END $$;
CREATE FUNCTION public.commercial_event_scope(p_company_id uuid,p_entity_type text,p_entity_id text,p_payload jsonb DEFAULT '{}',p_source_event_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.automation_trigger_events;s jsonb;
BEGIN
 IF p_source_event_id IS NOT NULL THEN
  SELECT * INTO e FROM public.automation_trigger_events WHERE id=p_source_event_id AND company_id=p_company_id;
  IF NOT FOUND OR coalesce((to_jsonb(e)->>'commercial_unresolved')::boolean,false) OR e.entity_id IS DISTINCT FROM p_entity_id OR coalesce(e.entity_type,'contact') IS DISTINCT FROM p_entity_type THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
  s:=private.commercial_resolve_event_scope(p_company_id,p_entity_type,p_entity_id,e.payload);
  IF s->>'valid'<>'true' THEN RETURN s;END IF;
  IF e.commercial_pipeline_id IS NOT NULL OR e.commercial_calendar_id IS NOT NULL THEN
   IF e.commercial_pipeline_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'pipeline',e.commercial_pipeline_id) OR e.commercial_calendar_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'calendar',e.commercial_calendar_id) THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
   RETURN jsonb_build_object('valid',true,'scope',jsonb_build_object('pipeline_id',e.commercial_pipeline_id,'calendar_id',e.commercial_calendar_id,'opportunity_id',e.commercial_opportunity_id));
  END IF;
  RETURN s;
 END IF;
 RETURN private.commercial_resolve_event_scope(p_company_id,p_entity_type,p_entity_id,p_payload);
END $$;

CREATE FUNCTION private.commercial_flow_targets(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE n record;item jsonb;target_id uuid;pipe uuid;ps uuid[]:='{}';cs uuid[]:='{}';k text;
BEGIN
 FOR n IN SELECT config_json FROM public.automation_nodes WHERE company_id=p_company AND flow_id=p_flow LOOP
  FOREACH k IN ARRAY ARRAY['pipeline_id','stage_id','calendar_id','calendario_id','calendari_filtro','calendar_ids','pipeline_ids'] LOOP
   FOR item IN SELECT jsonb_path_query(coalesce(n.config_json,'{}'),('$.**.'||k)::jsonpath) LOOP
    IF jsonb_typeof(item)<>'array' THEN item:=jsonb_build_array(item);END IF;
    FOR target_id IN SELECT private.commercial_uuid(value#>>'{}') FROM jsonb_array_elements(item) WHERE private.commercial_uuid(value#>>'{}') IS NOT NULL LOOP
     IF k='stage_id' THEN SELECT pipeline_id INTO pipe FROM public.marketing_pipeline_stages WHERE id=target_id AND company_id=p_company;ELSE pipe:=target_id;END IF;
     IF k IN('pipeline_id','pipeline_ids','stage_id') AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type='pipeline' AND resource_id=pipe) THEN ps:=array_append(ps,pipe);
     ELSIF k IN('calendar_id','calendario_id','calendari_filtro','calendar_ids') AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type='calendar' AND resource_id=target_id) THEN cs:=array_append(cs,target_id);END IF;
    END LOOP;
   END LOOP;
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('pipeline_ids',to_jsonb(ps),'calendar_ids',to_jsonb(cs));
END $$;
CREATE FUNCTION private.commercial_binding_contains(p_binding jsonb,p_kind text,p_id uuid) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT p_id IS NOT NULL AND coalesce(p_binding->p_kind,'[]'::jsonb) @> jsonb_build_array(p_id::text) $$;
CREATE FUNCTION private.commercial_flow_scope_allowed(p_company uuid,p_flow uuid,p_scope jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.automation_flows;b jsonb;targets jsonb;actor uuid;resource_id uuid;has_binding boolean;is_scoped boolean;
BEGIN
 SELECT * INTO f FROM public.automation_flows WHERE id=p_flow AND company_id=p_company AND deleted_at IS NULL AND status='published';IF NOT FOUND THEN RETURN false;END IF;
 b:=coalesce(f.config_json->'commercial_scope','{}');actor:=coalesce(f.created_by,f.updated_by);targets:=private.commercial_flow_targets(p_company,p_flow);IF targets->>'overflow'='true' THEN RETURN false;END IF;
 has_binding:=CASE WHEN jsonb_typeof(b->'pipeline_ids')='array' THEN jsonb_array_length(b->'pipeline_ids')>0 ELSE false END OR CASE WHEN jsonb_typeof(b->'calendar_ids')='array' THEN jsonb_array_length(b->'calendar_ids')>0 ELSE false END;
 is_scoped:=p_scope IS NOT NULL AND p_scope<>'null'::jsonb;
 IF is_scoped THEN
  IF NOT has_binding OR NOT(private.commercial_binding_contains(b,'pipeline_ids',private.commercial_uuid(p_scope->>'pipeline_id')) OR private.commercial_binding_contains(b,'calendar_ids',private.commercial_uuid(p_scope->>'calendar_id'))) THEN RETURN false;END IF;
  IF NOT private.commercial_actor_scope_allowed(actor,p_company,private.commercial_uuid(p_scope->>'pipeline_id'),private.commercial_uuid(p_scope->>'calendar_id'),private.commercial_uuid(p_scope->>'opportunity_id'),'manage_automations') THEN RETURN false;END IF;
 ELSIF has_binding AND coalesce(b->>'include_public','false')<>'true' THEN RETURN false;END IF;
 FOR resource_id IN SELECT private.commercial_uuid(value#>>'{}') FROM jsonb_array_elements(targets->'pipeline_ids') LOOP
  IF NOT private.commercial_binding_contains(b,'pipeline_ids',resource_id) OR NOT coalesce((private.commercial_decision(actor,p_company,'pipeline',resource_id,'manage_automations')->>'allowed')::boolean,false) THEN RETURN false;END IF;
 END LOOP;
 FOR resource_id IN SELECT private.commercial_uuid(value#>>'{}') FROM jsonb_array_elements(targets->'calendar_ids') LOOP
  IF NOT private.commercial_binding_contains(b,'calendar_ids',resource_id) OR NOT coalesce((private.commercial_decision(actor,p_company,'calendar',resource_id,'manage_automations')->>'allowed')::boolean,false) THEN RETURN false;END IF;
 END LOOP;
 IF(is_scoped OR has_binding) AND NOT coalesce((private.commercial_decision(actor,p_company,'automation',p_flow,'manage_automations')->>'allowed')::boolean,false) THEN RETURN false;END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.commercial_automation_candidates(p_company_id uuid,p_flow_ids uuid[],p_scope jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(f.id),'[]') FROM public.automation_flows f WHERE f.company_id=p_company_id AND f.id=ANY(p_flow_ids) AND private.commercial_flow_scope_allowed(p_company_id,f.id,p_scope)
$$;
CREATE FUNCTION public.commercial_automation_queue_guard(p_company_id uuid,p_queue_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;s jsonb;stored jsonb;
BEGIN
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;
 IF NOT FOUND OR q.status NOT IN('pending','processing','waiting') THEN RETURN jsonb_build_object('allowed',false,'scope',NULL);END IF;
 s:=public.commercial_event_scope(p_company_id,q.entity_type,q.entity_id,coalesce(q.context_json->'payload','{}'),private.commercial_uuid(q.context_json->>'source_event_id'));stored:=q.context_json->'_commercial_scope';
 IF s->>'valid'<>'true' OR stored IS NOT NULL AND stored<>'null'::jsonb AND stored IS DISTINCT FROM s->'scope' THEN RETURN jsonb_build_object('allowed',false,'scope',NULL);END IF;
 RETURN jsonb_build_object('allowed',private.commercial_flow_scope_allowed(p_company_id,q.flow_id,s->'scope'),'scope',s->'scope');
END $$;
CREATE FUNCTION public.commercial_automation_action_allowed(p_company_id uuid,p_queue_id uuid,p_config jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;f public.automation_flows;g jsonb;pip uuid;cal uuid;stage uuid;
BEGIN
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RETURN false;END IF;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;SELECT * INTO f FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id;
 pip:=private.commercial_uuid(p_config->>'pipeline_id');cal:=coalesce(private.commercial_uuid(p_config->>'calendar_id'),private.commercial_uuid(p_config->>'calendario_id'));stage:=private.commercial_uuid(p_config->>'stage_id');
 IF stage IS NOT NULL THEN SELECT pipeline_id INTO pip FROM public.marketing_pipeline_stages WHERE id=stage AND company_id=p_company_id;IF NOT FOUND THEN RETURN false;END IF;END IF;
 IF pip IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=pip) AND(NOT private.commercial_binding_contains(f.config_json->'commercial_scope','pipeline_ids',pip) OR NOT coalesce((private.commercial_decision(coalesce(f.created_by,f.updated_by),p_company_id,'pipeline',pip,CASE WHEN coalesce(p_config->>'action_type',p_config->>'item_id') IN('move_opportunity','sposta_opportunita') THEN 'move' ELSE 'create' END)->>'allowed')::boolean,false)) THEN RETURN false;END IF;
 IF cal IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='calendar' AND resource_id=cal) AND(NOT private.commercial_binding_contains(f.config_json->'commercial_scope','calendar_ids',cal) OR NOT coalesce((private.commercial_decision(coalesce(f.created_by,f.updated_by),p_company_id,'calendar',cal,'create')->>'allowed')::boolean,false)) THEN RETURN false;END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.commercial_automation_recipient_allowed(p_company_id uuid,p_queue_id uuid,p_user_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE g jsonb;s jsonb;
BEGIN
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RETURN false;END IF;s:=g->'scope';
 IF s IS NULL OR s='null'::jsonb THEN RETURN true;END IF;
 RETURN private.commercial_actor_scope_allowed(p_user_id,p_company_id,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'),'view');
END $$;

-- Service interfaces cannot be invoked by an interactive or anonymous caller.
REVOKE ALL ON FUNCTION public.commercial_event_scope(uuid,text,text,jsonb,uuid),public.commercial_automation_candidates(uuid,uuid[],jsonb),public.commercial_automation_queue_guard(uuid,uuid),public.commercial_automation_action_allowed(uuid,uuid,jsonb),public.commercial_automation_recipient_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_event_scope(uuid,text,text,jsonb,uuid),public.commercial_automation_candidates(uuid,uuid[],jsonb),public.commercial_automation_queue_guard(uuid,uuid),public.commercial_automation_action_allowed(uuid,uuid,jsonb),public.commercial_automation_recipient_allowed(uuid,uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.commercial_record_scope(uuid,text,uuid),private.commercial_resolve_event_scope(uuid,text,text,jsonb),private.commercial_flow_targets(uuid,uuid),private.commercial_binding_contains(jsonb,text,uuid),private.commercial_flow_scope_allowed(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;

-- A legacy flow must not advertise private resource IDs through its node JSON.
CREATE FUNCTION public.commercial_flow_visible(p_company uuid,p_flow uuid,p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE targets jsonb;target_id uuid;
BEGIN
 IF NOT private.commercial_member(auth.uid(),p_company) THEN RETURN false;END IF;
 IF NOT coalesce((private.commercial_decision(auth.uid(),p_company,'automation',p_flow,p_action)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 targets:=private.commercial_flow_targets(p_company,p_flow);IF targets->>'overflow'='true' THEN RETURN false;END IF;
 FOR target_id IN SELECT private.commercial_uuid(value#>>'{}') FROM jsonb_array_elements(targets->'pipeline_ids') LOOP
  IF NOT coalesce((private.commercial_decision(auth.uid(),p_company,'pipeline',target_id,p_action)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 END LOOP;
 FOR target_id IN SELECT private.commercial_uuid(value#>>'{}') FROM jsonb_array_elements(targets->'calendar_ids') LOOP
  IF NOT coalesce((private.commercial_decision(auth.uid(),p_company,'calendar',target_id,p_action)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.commercial_flow_visible(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_flow_visible(uuid,uuid,text) TO authenticated;
CREATE POLICY commercial_flow_configuration ON public.automation_flows AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_flow_visible(company_id,id)) WITH CHECK(public.commercial_flow_visible(company_id,id,'manage_automations'));
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['automation_nodes','automation_connections','automation_enrollments','automation_queue','automation_execution_log','flow_execution_runs'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('CREATE POLICY commercial_parent_flow ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_flow_visible(company_id,flow_id)) WITH CHECK(public.commercial_flow_visible(company_id,flow_id,''manage_automations''))',t);
 END LOOP;
 -- Financial documents are never an alternate way to recover a hidden opportunity value.
 FOREACH t IN ARRAY ARRAY['quotes','orders','surveys'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('CREATE POLICY commercial_financial_values ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(%I),''view_values'')) WITH CHECK(public.commercial_row_access(company_id,to_jsonb(%I),''view_values''))',t,t,t);
 END LOOP;
END $$;

-- Known service-only reporting tools cannot use their SQL owner as an ACL principal.
-- Legacy company-wide tools stay available to verified admins. Staff must use
-- JWT/RLS-aware tools in a company that has advanced policies.
CREATE FUNCTION public.commercial_service_surface_allowed(p_company_id uuid,p_actor_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT private.commercial_member(p_actor_id,p_company_id) AND (private.commercial_admin(p_actor_id,p_company_id) OR NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id))
$$;
REVOKE ALL ON FUNCTION public.commercial_service_surface_allowed(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_service_surface_allowed(uuid,uuid) TO service_role;

-- Evidence used by stop-on-reply is filtered by the ORIGINAL commercial channel,
-- not merely contact ID. An unrelated private appointment cannot halt a public flow.
CREATE FUNCTION private.commercial_same_row_scope(p_company uuid,p_row jsonb,p_scope jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE pip uuid;cal uuid;opp uuid;parent jsonb;app uuid;s jsonb;
BEGIN
 s:=coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope','{}');
 pip:=coalesce(private.commercial_uuid(p_row->>'commercial_pipeline_id'),private.commercial_uuid(s->>'pipeline_id'));
 cal:=coalesce(private.commercial_uuid(p_row->>'commercial_calendar_id'),private.commercial_uuid(s->>'calendar_id'));
 opp:=coalesce(private.commercial_uuid(p_row->>'commercial_opportunity_id'),private.commercial_uuid(p_row->>'opportunity_id'),private.commercial_uuid(s->>'opportunity_id'));
 app:=coalesce(private.commercial_uuid(p_row->>'appointment_id'),private.commercial_uuid(p_row->'metadata'->>'appointment_id'));
 IF app IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'appointment',app);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->'scope'->>'calendar_id'));opp:=coalesce(opp,private.commercial_uuid(parent->'scope'->>'opportunity_id'));END IF;
 IF opp IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'opportunity',opp);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));END IF;
 IF pip IS NULL AND cal IS NULL THEN RETURN p_scope IS NULL OR p_scope='null'::jsonb;END IF;
 RETURN p_scope IS NOT NULL AND p_scope<>'null'::jsonb AND pip IS NOT DISTINCT FROM private.commercial_uuid(p_scope->>'pipeline_id') AND cal IS NOT DISTINCT FROM private.commercial_uuid(p_scope->>'calendar_id') AND opp IS NOT DISTINCT FROM private.commercial_uuid(p_scope->>'opportunity_id');
END $$;
CREATE FUNCTION public.commercial_automation_evidence(p_company_id uuid,p_queue_id uuid,p_table text,p_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE g jsonb;result jsonb;
BEGIN
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;
 IF p_table NOT IN('email_inbox','whatsapp_messages','marketing_opportunities','marketing_opportunity_stage_history') THEN RAISE EXCEPTION 'Unsupported evidence';END IF;
 EXECUTE format('SELECT coalesce(jsonb_agg(r.id),''[]''::jsonb) FROM public.%I r WHERE r.company_id=$1 AND r.id=ANY($2) AND private.commercial_same_row_scope($1, CASE WHEN $3=''marketing_opportunities'' THEN to_jsonb(r)||jsonb_build_object(''commercial_opportunity_id'',r.id) ELSE to_jsonb(r) END,$4)',p_table) INTO result USING p_company_id,p_ids,p_table,g->'scope';
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.commercial_same_row_scope(uuid,jsonb,jsonb),public.commercial_automation_evidence(uuid,uuid,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_evidence(uuid,uuid,text,uuid[]) TO service_role;

-- Extend the same source guard to mail routes, delivery logs and enrollments.
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['email_delivery_log','email_reply_routes','automation_enrollments','automation_dead_letter','lifecycle_notifications','pipeline_forecasts'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid',t);
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.'||t) AND tgname='a_commercial_scope_guard') THEN
   EXECUTE format('CREATE TRIGGER a_commercial_scope_guard BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_scope_guard()',t);
   EXECUTE format('CREATE POLICY commercial_child_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(%I))) WITH CHECK(public.commercial_row_access(company_id,to_jsonb(%I)))',t,t,t);
  END IF;
 END LOOP;
END $$;

CREATE OR REPLACE VIEW public.impegni_interni_persona AS
WITH
persone_operai AS (
  SELECT e.id AS employee_id, e.user_id FROM public.employees e WHERE e.user_id IS NOT NULL
  UNION
  SELECT h.employee_id, h.user_id FROM public.hr_profili h WHERE h.user_id IS NOT NULL AND h.employee_id IS NOT NULL
),
persone_squadre AS (
  SELECT t.id AS squadra_id, t.leader_user_id AS user_id FROM public.external_teams t WHERE t.leader_user_id IS NOT NULL
  UNION
  SELECT c.squadra_id, h.user_id FROM public.squadre_componenti c JOIN public.hr_profili h ON h.id = c.hr_profilo_id
   WHERE h.user_id IS NOT NULL
),
giorni_cantiere AS (
  -- operaio sulla commessa (sulla fase, se c'è)
  SELECT p.user_id, o.company_id, o.id AS order_id,
         coalesce(f.start_date, o.work_start_date) AS dal,
         coalesce(f.end_date, o.work_end_date, f.start_date, o.work_start_date) AS al
    FROM persone_operai p
    JOIN public.order_employees oe ON oe.employee_id = p.employee_id
    JOIN public.orders o ON o.id = oe.order_id AND o.deleted_at IS NULL
    LEFT JOIN public.order_work_phases f ON f.id = oe.phase_id
  UNION ALL
  -- squadra assegnata (calendario delle squadre)
  SELECT p.user_id, o.company_id, o.id,
         coalesce(s.dal, f.start_date, o.work_start_date),
         coalesce(s.al, f.end_date, s.dal, f.start_date, o.work_end_date, o.work_start_date)
    FROM persone_squadre p
    JOIN public.squadre_commesse s ON s.squadra_id = p.squadra_id
    JOIN public.orders o ON o.id = s.order_id AND o.deleted_at IS NULL
    LEFT JOIN public.order_work_phases f ON f.id = s.phase_id
  UNION ALL
  -- squadra esterna collegata alla commessa
  SELECT p.user_id, o.company_id, o.id,
         coalesce(f.start_date, o.work_start_date),
         coalesce(f.end_date, o.work_end_date, f.start_date, o.work_start_date)
    FROM persone_squadre p
    JOIN public.order_external_teams x ON x.external_team_id = p.squadra_id
    JOIN public.orders o ON o.id = x.order_id AND o.deleted_at IS NULL
    LEFT JOIN public.order_work_phases f ON f.id = x.phase_id
)
SELECT coalesce(a.assigned_to,a.booking_reserved_user_id) AS user_id, a.company_id,
       ((a.appointment_date + a.appointment_time) AT TIME ZONE coalesce((SELECT c.timezone FROM public.marketing_calendars c WHERE c.id=a.calendar_id AND c.company_id=a.company_id),'Europe/Rome')) AS start_at,
       ((a.appointment_date + coalesce(a.appointment_end_time, a.appointment_time + interval '60 minutes')) AT TIME ZONE coalesce((SELECT c.timezone FROM public.marketing_calendars c WHERE c.id=a.calendar_id AND c.company_id=a.company_id),'Europe/Rome')) AS end_at,
       'appuntamento'::text AS fonte, a.id AS appointment_id, a.calendar_id
  FROM public.appointments a
 WHERE coalesce(a.assigned_to,a.booking_reserved_user_id) IS NOT NULL
   AND a.appointment_date IS NOT NULL AND a.appointment_time IS NOT NULL
   AND coalesce(lower(a.status), '') NOT IN ('annullato','annullata','cancellato','cancellata','cancelled','canceled','disdetto','no_show')
UNION ALL
SELECT g.user_id, g.company_id,
       (g.dal::timestamp AT TIME ZONE 'Europe/Rome'),
       ((g.al + 1)::timestamp AT TIME ZONE 'Europe/Rome'),
       'cantiere'::text, NULL::uuid, NULL::uuid
  FROM giorni_cantiere g
 WHERE g.dal IS NOT NULL AND g.al IS NOT NULL AND g.al >= g.dal;


CREATE TABLE private.commercial_reply_routes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id),contact_id uuid NOT NULL REFERENCES public.marketing_contacts(id),
 pipeline_id uuid,calendar_id uuid,opportunity_id uuid,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE NULLS NOT DISTINCT(company_id,contact_id,pipeline_id,calendar_id,opportunity_id),CHECK(pipeline_id IS NOT NULL OR calendar_id IS NOT NULL)
);
ALTER TABLE private.commercial_reply_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_reply_routes FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_reply_routes TO service_role;
CREATE FUNCTION public.commercial_reply_route(p_company_id uuid,p_contact_id uuid,p_scope jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb;rid uuid;pip uuid;cal uuid;opp uuid;
BEGIN
 pip:=private.commercial_uuid(p_scope->>'pipeline_id');cal:=private.commercial_uuid(p_scope->>'calendar_id');opp:=private.commercial_uuid(p_scope->>'opportunity_id');
 IF pip IS NULL AND cal IS NULL THEN RAISE EXCEPTION 'Missing private reply scope';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.marketing_contacts WHERE id=p_contact_id AND company_id=p_company_id) THEN RAISE EXCEPTION 'Contact unavailable';END IF;
 IF opp IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=opp AND company_id=p_company_id AND contact_id=p_contact_id) THEN RAISE EXCEPTION 'Opportunity unavailable';END IF;
  s:=private.commercial_record_scope(p_company_id,'opportunity',opp);
  IF s->>'valid'<>'true' OR private.commercial_uuid(s->'scope'->>'pipeline_id') IS DISTINCT FROM pip THEN RAISE EXCEPTION 'Reply pipeline mismatch';END IF;
 END IF;
 IF pip IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'pipeline',pip) OR cal IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'calendar',cal) THEN RAISE EXCEPTION 'Reply resource unavailable';END IF;
 INSERT INTO private.commercial_reply_routes(company_id,contact_id,pipeline_id,calendar_id,opportunity_id) VALUES(p_company_id,p_contact_id,pip,cal,opp)
 ON CONFLICT(company_id,contact_id,pipeline_id,calendar_id,opportunity_id) DO UPDATE SET contact_id=EXCLUDED.contact_id RETURNING id INTO rid;
 RETURN rid;
END $$;
CREATE FUNCTION public.commercial_resolve_reply_route(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',r.id,'company_id',r.company_id,'contact_id',r.contact_id,'scope',jsonb_build_object('pipeline_id',r.pipeline_id,'calendar_id',r.calendar_id,'opportunity_id',r.opportunity_id)) FROM private.commercial_reply_routes r WHERE id=p_id
$$;
REVOKE ALL ON FUNCTION public.commercial_reply_route(uuid,uuid,jsonb),public.commercial_resolve_reply_route(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_reply_route(uuid,uuid,jsonb),public.commercial_resolve_reply_route(uuid) TO service_role;

CREATE FUNCTION public.commercial_provider_write_allowed(p_company_id uuid,p_appointment_id uuid,p_actor_id uuid DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb;a jsonb;actor uuid;cal uuid;
BEGIN
 s:=private.commercial_record_scope(p_company_id,'appointment',p_appointment_id);
 IF s->>'valid'<>'true' THEN RETURN false;END IF;
 IF s->'scope'='null'::jsonb THEN RETURN true;END IF;
 SELECT to_jsonb(x) INTO a FROM public.appointments x WHERE id=p_appointment_id AND company_id=p_company_id;
 cal:=private.commercial_uuid(s->'scope'->>'calendar_id');actor:=p_actor_id;
 IF actor IS NULL AND cal IS NOT NULL THEN SELECT coalesce(private.commercial_uuid(to_jsonb(c)->>'created_by'),c.owner_id) INTO actor FROM public.marketing_calendars c WHERE c.id=cal AND c.company_id=p_company_id;END IF;
 actor:=coalesce(actor,private.commercial_uuid(a->>'created_by'));
 RETURN private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(s->'scope'->>'pipeline_id'),cal,private.commercial_uuid(s->'scope'->>'opportunity_id'),'edit');
END $$;
REVOKE ALL ON FUNCTION public.commercial_provider_write_allowed(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_provider_write_allowed(uuid,uuid,uuid) TO service_role;

CREATE FUNCTION private.commercial_causal_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);source jsonb;s jsonb;cid uuid;company uuid;ref uuid;
BEGIN
 company:=private.commercial_uuid(d->>'company_id');
 IF TG_TABLE_NAME='company_openwa_jobs' AND d->>'source_queue_id' IS NOT NULL AND TG_OP='INSERT' THEN
  ref:=private.commercial_uuid(d->>'source_queue_id');SELECT to_jsonb(q) INTO source FROM public.automation_queue q WHERE q.id=ref AND q.company_id=company;
  IF source IS NULL THEN RAISE EXCEPTION 'Source queue unavailable';END IF;
  s:=public.commercial_automation_queue_guard(company,ref);IF s->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial queue revoked';END IF;s:=s->'scope';
 ELSIF TG_TABLE_NAME='company_openwa_messages' AND d->>'request_id' IS NOT NULL THEN
  SELECT to_jsonb(j) INTO source FROM public.company_openwa_jobs j WHERE j.id=private.commercial_uuid(d->>'request_id') AND j.company_id=company;
  IF source IS NOT NULL THEN s:=jsonb_build_object('pipeline_id',source->'commercial_pipeline_id','calendar_id',source->'commercial_calendar_id','opportunity_id',source->'commercial_opportunity_id');END IF;
 END IF;
 IF s IS NOT NULL AND s<>'null'::jsonb THEN d:=d||jsonb_build_object('commercial_pipeline_id',s->'pipeline_id','commercial_calendar_id',s->'calendar_id','commercial_opportunity_id',s->'opportunity_id');END IF;
 IF TG_TABLE_NAME IN('email_inbox','whatsapp_messages','company_openwa_messages') AND(d->>'direction'='inbound' OR TG_TABLE_NAME='email_inbox') AND coalesce(d->>'commercial_pipeline_id',d->>'commercial_calendar_id') IS NULL AND d->>'commercial_reply_to_id' IS NULL AND d->>'commercial_source_outbox_id' IS NULL THEN
  cid:=coalesce(private.commercial_uuid(d->>'contact_id'),private.commercial_uuid(d->>'matched_contact_id'));
  IF cid IS NOT NULL AND EXISTS(SELECT 1 FROM public.marketing_opportunities o JOIN public.commercial_resource_policies p ON p.company_id=o.company_id AND p.resource_type='pipeline' AND p.resource_id=o.pipeline_id WHERE o.company_id=company AND o.contact_id=cid AND o.deleted_at IS NULL) THEN
   -- Sender/contact alone cannot identify the intended channel. Keep the reply
   -- for an admin to classify; do not expose it to every contact owner.
   d:=d||jsonb_build_object('commercial_unresolved',true);
  END IF;
 END IF;
 NEW:=jsonb_populate_record(NEW,d);RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_causal_source() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['email_inbox','whatsapp_messages','company_openwa_messages','company_openwa_jobs'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN commercial_unresolved boolean NOT NULL DEFAULT false',t);
  EXECUTE format('CREATE TRIGGER a0_commercial_causal_source BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_causal_source()',t);
  EXECUTE format('CREATE POLICY commercial_unresolved_reply ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(NOT commercial_unresolved OR public.commercial_is_admin(company_id)) WITH CHECK(NOT commercial_unresolved OR public.commercial_is_admin(company_id))',t);
 END LOOP;
END $$;

CREATE FUNCTION private.commercial_actor_row_allowed(p_actor uuid,p_company uuid,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE pip uuid;cal uuid;opp uuid;app uuid;parent jsonb;cid uuid;s jsonb;
BEGIN
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 IF p_row->>'commercial_unresolved'='true' THEN RETURN private.commercial_admin(p_actor,p_company);END IF;
 s:=coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope',p_row->'context_json'->'_commercial_scope','{}');
 pip:=coalesce(private.commercial_uuid(p_row->>'commercial_pipeline_id'),private.commercial_uuid(s->>'pipeline_id'));
 cal:=coalesce(private.commercial_uuid(p_row->>'commercial_calendar_id'),private.commercial_uuid(p_row->>'calendar_id'),private.commercial_uuid(s->>'calendar_id'));
 opp:=coalesce(private.commercial_uuid(p_row->>'commercial_opportunity_id'),private.commercial_uuid(p_row->>'opportunity_id'),private.commercial_uuid(s->>'opportunity_id'));
 app:=coalesce(private.commercial_uuid(p_row->>'appointment_id'),private.commercial_uuid(p_row->'metadata'->>'appointment_id'));
 IF p_row->>'entity_type' IN('opportunity','marketing_opportunity') THEN opp:=coalesce(opp,private.commercial_uuid(p_row->>'entity_id'));END IF;
 IF p_row?'pipeline_id' AND EXISTS(SELECT 1 FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(p_row->>'id') AND o.company_id=p_company) THEN opp:=private.commercial_uuid(p_row->>'id');pip:=private.commercial_uuid(p_row->>'pipeline_id');END IF;
 IF p_row->>'entity_type'='appointment' THEN app:=coalesce(app,private.commercial_uuid(p_row->>'entity_id'));END IF;
 IF app IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'appointment',app);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->'scope'->>'calendar_id'));opp:=coalesce(opp,private.commercial_uuid(parent->'scope'->>'opportunity_id'));END IF;
 IF opp IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'opportunity',opp);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));END IF;
 cid:=coalesce(private.commercial_uuid(p_row->>'contact_id'),private.commercial_uuid(p_row->>'matched_contact_id'));
 IF cid IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'contact',cid);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->'scope'->>'calendar_id'));END IF;
 RETURN private.commercial_actor_scope_allowed(p_actor,p_company,pip,cal,opp,p_action);
END $$;
CREATE FUNCTION public.commercial_service_visible_ids(p_actor_id uuid,p_company_id uuid,p_table text,p_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF p_table NOT IN('company_openwa_messages','company_openwa_jobs','email_inbox','email_outbox','email_delivery_log','whatsapp_messages','appointments','marketing_opportunities','quotes','orders','surveys','invoices') OR coalesce(cardinality(p_ids),0)>1000 THEN RAISE EXCEPTION 'Unsupported resource batch';END IF;
 EXECUTE format('SELECT coalesce(jsonb_agg(r.id),''[]''::jsonb) FROM public.%I r WHERE r.company_id=$1 AND r.id=ANY($2) AND private.commercial_actor_row_allowed($3,$1,to_jsonb(r))',p_table) INTO result USING p_company_id,p_ids,p_actor_id;RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.commercial_actor_row_allowed(uuid,uuid,jsonb,text),public.commercial_service_visible_ids(uuid,uuid,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_service_visible_ids(uuid,uuid,text,uuid[]) TO service_role;

ALTER TABLE public.automation_trigger_events ADD COLUMN commercial_unresolved boolean NOT NULL DEFAULT false;
CREATE POLICY commercial_unresolved_event ON public.automation_trigger_events AS RESTRICTIVE FOR ALL TO authenticated USING(NOT commercial_unresolved OR public.commercial_is_admin(company_id)) WITH CHECK(NOT commercial_unresolved OR public.commercial_is_admin(company_id));
CREATE FUNCTION private.commercial_event_source_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;ref uuid;r jsonb;cid uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.payload IS NOT DISTINCT FROM OLD.payload THEN RETURN NEW;END IF;
 ref:=private.commercial_uuid(NEW.payload->>'email_inbox_id');
 IF ref IS NOT NULL THEN tab:='email_inbox';
 ELSIF NEW.payload->>'provider' IN('openwa','meta') THEN ref:=private.commercial_uuid(NEW.payload->>'message_id');tab:=CASE NEW.payload->>'provider' WHEN 'openwa' THEN 'company_openwa_messages' ELSE 'whatsapp_messages' END;END IF;
 IF ref IS NULL THEN RETURN NEW;END IF;
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING ref,NEW.company_id;
 cid:=coalesce(private.commercial_uuid(r->>'contact_id'),private.commercial_uuid(r->>'matched_contact_id'));
 IF r IS NULL OR cid::text IS DISTINCT FROM NEW.entity_id THEN RAISE EXCEPTION 'Automation message source mismatch' USING ERRCODE='42501';END IF;
 NEW.commercial_pipeline_id:=private.commercial_uuid(r->>'commercial_pipeline_id');NEW.commercial_calendar_id:=private.commercial_uuid(r->>'commercial_calendar_id');NEW.commercial_opportunity_id:=private.commercial_uuid(r->>'commercial_opportunity_id');
 NEW.commercial_unresolved:=coalesce((r->>'commercial_unresolved')::boolean,false);
 NEW.payload:=(NEW.payload-'_commercial_scope')||jsonb_build_object('_commercial_scope',jsonb_build_object('pipeline_id',NEW.commercial_pipeline_id,'calendar_id',NEW.commercial_calendar_id,'opportunity_id',NEW.commercial_opportunity_id));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_event_source_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER a0_commercial_event_source_guard BEFORE INSERT OR UPDATE ON public.automation_trigger_events FOR EACH ROW EXECUTE FUNCTION private.commercial_event_source_guard();

CREATE FUNCTION private.commercial_redact_money(p_value jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE result jsonb;k text;item jsonb;
BEGIN
 IF jsonb_typeof(p_value)='object' THEN
  result:='{}';FOR k,item IN SELECT key,value FROM jsonb_each(p_value) LOOP
   IF lower(k) ~ '(^|[._])(value|amount|total|subtotal|revenue|margin|cost|price|valore|importo|totale|costo|prezzo)([._]|$)' THEN result:=result||jsonb_build_object(k,NULL);ELSE result:=result||jsonb_build_object(k,private.commercial_redact_money(item));END IF;
  END LOOP;RETURN result;
 ELSIF jsonb_typeof(p_value)='array' THEN SELECT coalesce(jsonb_agg(private.commercial_redact_money(value)),'[]') INTO result FROM jsonb_array_elements(p_value);RETURN result;
 ELSE RETURN p_value;END IF;
END $$;
CREATE FUNCTION public.commercial_automation_payload(p_company_id uuid,p_flow_id uuid,p_scope jsonb,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid;
BEGIN
 IF NOT private.commercial_flow_scope_allowed(p_company_id,p_flow_id,p_scope) THEN RAISE EXCEPTION 'Commercial flow denied' USING ERRCODE='42501';END IF;
 SELECT coalesce(created_by,updated_by) INTO actor FROM public.automation_flows WHERE id=p_flow_id AND company_id=p_company_id;
 IF p_scope IS NULL OR p_scope='null'::jsonb OR private.commercial_actor_scope_allowed(actor,p_company_id,private.commercial_uuid(p_scope->>'pipeline_id'),private.commercial_uuid(p_scope->>'calendar_id'),private.commercial_uuid(p_scope->>'opportunity_id'),'view_values') THEN RETURN p_payload;END IF;
 RETURN private.commercial_redact_money(p_payload);
END $$;
CREATE FUNCTION public.commercial_automation_record(p_company_id uuid,p_queue_id uuid,p_type text,p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;r jsonb;g jsonb;s jsonb;q public.automation_queue;actor uuid;
BEGIN
 tab:=CASE p_type WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RAISE EXCEPTION 'Unsupported commercial record';END IF;
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING p_id,p_company_id;IF r IS NULL THEN RETURN NULL;END IF;
 IF p_queue_id IS NULL THEN s:=private.commercial_record_scope(p_company_id,p_type,p_id);IF s->>'valid'<>'true' OR s->'scope'<>'null'::jsonb THEN RETURN NULL;END IF;RETURN r;END IF;
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;
 IF p_type='contact' AND private.commercial_record_scope(p_company_id,'contact',p_id)->'scope'='null'::jsonb THEN
  IF q.entity_type='contact' AND q.entity_id<>p_id::text THEN RETURN NULL;END IF;
 ELSE
  IF NOT private.commercial_same_row_scope(p_company_id,CASE WHEN p_type='opportunity' THEN r||jsonb_build_object('commercial_opportunity_id',p_id) ELSE r END,g->'scope') THEN RETURN NULL;END IF;
 END IF;
 SELECT coalesce(created_by,updated_by) INTO actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id;
 IF NOT private.commercial_actor_row_allowed(actor,p_company_id,r) THEN RETURN NULL;END IF;
 RETURN public.commercial_automation_payload(p_company_id,q.flow_id,g->'scope',r);
END $$;
REVOKE ALL ON FUNCTION private.commercial_redact_money(jsonb),public.commercial_automation_payload(uuid,uuid,jsonb,jsonb),public.commercial_automation_record(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_payload(uuid,uuid,jsonb,jsonb),public.commercial_automation_record(uuid,uuid,text,uuid) TO service_role;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['automation_trigger_events','automation_queue','automation_execution_log','automation_dead_letter','flow_execution_runs'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('CREATE POLICY commercial_payload_values ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(%I),''view_values'')) WITH CHECK(public.commercial_row_access(company_id,to_jsonb(%I),''view_values''))',t,t,t);
 END LOOP;
END $$;

CREATE FUNCTION private.commercial_enrollment_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);e jsonb;ref uuid;
BEGIN
 ref:=private.commercial_uuid(d->>'enrollment_id');IF ref IS NULL THEN RETURN NEW;END IF;
 SELECT to_jsonb(x) INTO e FROM public.automation_enrollments x WHERE id=ref AND company_id=private.commercial_uuid(d->>'company_id');
 IF e IS NULL THEN RAISE EXCEPTION 'Source enrollment unavailable';END IF;
 d:=d||jsonb_build_object('commercial_pipeline_id',e->'commercial_pipeline_id','commercial_calendar_id',e->'commercial_calendar_id','commercial_opportunity_id',e->'commercial_opportunity_id');NEW:=jsonb_populate_record(NEW,d);RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_enrollment_source() FROM PUBLIC,anon,authenticated;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['automation_queue','automation_execution_log','automation_dead_letter','flow_execution_runs'] LOOP
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='enrollment_id') THEN CONTINUE;END IF;
  EXECUTE format('CREATE TRIGGER a0_commercial_enrollment_source BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_enrollment_source()',t);
 END LOOP;
END $$;

-- Parent protection follows documents down to their rows, sections and attachments.
-- It applies at READ time too: an existing child with NULL scope must not bypass a
-- newly restricted parent. Only known document relationships are traversed.
CREATE FUNCTION private.commercial_ancestor_allowed(p_actor uuid,p_company uuid,p_row jsonb,p_action text,p_depth integer DEFAULT 0,p_seen text[] DEFAULT '{}') RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE comp uuid:=coalesce(p_company,private.commercial_uuid(p_row->>'company_id'));field text;tab text;rid uuid;r jsonb;parent_comp uuid;token text;seen text[]:=p_seen;financial boolean:=false;
BEGIN
 IF p_depth>12 THEN RETURN false;END IF;
 FOREACH field IN ARRAY ARRAY['opportunity_id','commercial_opportunity_id','appointment_id','quote_id','order_id','invoice_id','task_id','survey_id','document_id','section_id','quote_section_id','survey_section_id'] LOOP
  IF coalesce(p_row->>field,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN CONTINUE;END IF;rid:=(p_row->>field)::uuid;
  tab:=CASE field WHEN 'opportunity_id' THEN 'marketing_opportunities' WHEN 'commercial_opportunity_id' THEN 'marketing_opportunities' WHEN 'appointment_id' THEN 'appointments' WHEN 'quote_id' THEN 'quotes' WHEN 'order_id' THEN 'orders' WHEN 'invoice_id' THEN 'invoices' WHEN 'task_id' THEN 'tasks' WHEN 'survey_id' THEN 'surveys' WHEN 'document_id' THEN 'marketing_documents' WHEN 'quote_section_id' THEN 'quote_sections' WHEN 'survey_section_id' THEN 'survey_sections' WHEN 'section_id' THEN CASE WHEN p_row?'quote_id' THEN 'quote_sections' WHEN p_row?'survey_id' THEN 'survey_sections' END END;
  IF tab IS NULL OR to_regclass('public.'||tab) IS NULL THEN CONTINUE;END IF;
  token:=tab||':'||rid::text;IF token=ANY(seen) THEN CONTINUE;END IF;seen:=array_append(seen,token);
  EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO r USING rid;
  IF r IS NULL THEN RETURN false;END IF;
  parent_comp:=private.commercial_uuid(r->>'company_id');
  IF parent_comp IS NOT NULL AND comp IS NOT NULL AND parent_comp<>comp THEN RETURN false;END IF;comp:=coalesce(comp,parent_comp);
  IF NOT private.commercial_ancestor_allowed(p_actor,comp,r,p_action,p_depth+1,seen) THEN RETURN false;END IF;
  IF field IN('quote_id','order_id','invoice_id','quote_section_id','survey_id','survey_section_id') AND NOT private.commercial_ancestor_allowed(p_actor,comp,r,'view_values',p_depth+1,seen) THEN RETURN false;END IF;
 END LOOP;
 IF comp IS NULL THEN RETURN false;END IF;
 RETURN private.commercial_actor_row_allowed(p_actor,comp,p_row,p_action);
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;
CREATE FUNCTION public.commercial_ancestor_access(p_company_id uuid,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action) $$;
REVOKE ALL ON FUNCTION private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[]),public.commercial_ancestor_access(uuid,jsonb,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_ancestor_access(uuid,jsonb,text) TO authenticated;
DO $$ DECLARE t record;comp text;BEGIN
 FOR t IN SELECT DISTINCT c.table_name FROM information_schema.columns c JOIN pg_class r ON r.oid=to_regclass('public.'||c.table_name) WHERE c.table_schema='public' AND r.relkind='r' AND r.relrowsecurity AND c.column_name=ANY(ARRAY['quote_id','order_id','invoice_id','task_id','survey_id','document_id','quote_section_id','survey_section_id']) LOOP
  comp:=CASE WHEN EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t.table_name AND column_name='company_id') THEN 'company_id' ELSE 'NULL::uuid' END;
  EXECUTE format('CREATE POLICY commercial_ancestor_select ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_ancestor_access(%s,to_jsonb(%I)))',t.table_name,comp,t.table_name);
  EXECUTE format('CREATE POLICY commercial_ancestor_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(public.commercial_ancestor_access(%s,to_jsonb(%I),''create''))',t.table_name,comp,t.table_name);
  EXECUTE format('CREATE POLICY commercial_ancestor_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING(public.commercial_ancestor_access(%s,to_jsonb(%I),''edit'')) WITH CHECK(public.commercial_ancestor_access(%s,to_jsonb(%I),''edit''))',t.table_name,comp,t.table_name,comp,t.table_name);
  EXECUTE format('CREATE POLICY commercial_ancestor_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(public.commercial_ancestor_access(%s,to_jsonb(%I),''delete''))',t.table_name,comp,t.table_name);
 END LOOP;
END $$;

-- Reserved activity never changes the shared public contact timestamp.
create or replace function public.contatto_ultima_attivita_dal_registro()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.marketing_contacts c
     set last_activity_at = n.ultima
    from (select a.contact_id, max(a.created_at) as ultima
            from nuove a
           where a.contact_id is not null
             and public.attivita_conta_come_lavoro(a.activity_type, a.created_by)
             and private.commercial_same_row_scope(a.company_id,to_jsonb(a),NULL)
             and not coalesce((to_jsonb(a)->>'commercial_unresolved')::boolean,false)
           group by a.contact_id) n
   where c.id = n.contact_id
     and (c.last_activity_at is null or c.last_activity_at < n.ultima);
  return null;
end;
$$;


CREATE TABLE private.commercial_reply_classifications(
 company_id uuid NOT NULL REFERENCES public.companies(id),source_table text NOT NULL,message_id uuid NOT NULL,
 opportunity_id uuid NOT NULL REFERENCES public.marketing_opportunities(id),calendar_id uuid,actor_id uuid NOT NULL,event_id uuid,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,source_table,message_id)
);
ALTER TABLE private.commercial_reply_classifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_reply_classifications FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_reply_classifications TO service_role;
CREATE FUNCTION public.commercial_unresolved_replies(p_company_id uuid,p_limit int DEFAULT 50) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tab text;rows jsonb;all_rows jsonb:='[]';
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 FOREACH tab IN ARRAY ARRAY['email_inbox','whatsapp_messages','company_openwa_messages','sms_logs','sms_messages'] LOOP
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=tab AND column_name='commercial_unresolved') THEN CONTINUE;END IF;
  EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(''id'',r.id,''table'',$2,''channel'',CASE WHEN $2=''email_inbox'' THEN ''email'' WHEN $2 LIKE ''sms_%%'' THEN ''sms'' ELSE ''whatsapp'' END,''contact_id'',coalesce(to_jsonb(r)->>''contact_id'',to_jsonb(r)->>''matched_contact_id''),''from'',coalesce(to_jsonb(r)->>''from_phone'',to_jsonb(r)->>''from_number'',to_jsonb(r)->>''from_email'',to_jsonb(r)->>''chat_id''),''to'',coalesce(to_jsonb(r)->>''to_phone'',to_jsonb(r)->>''to_number'',to_jsonb(r)->>''to_email''),''body'',left(coalesce(to_jsonb(r)->>''body'',to_jsonb(r)->>''content_text'',to_jsonb(r)->>''raw_text'',''''),4000),''created_at'',coalesce(to_jsonb(r)->>''created_at'',to_jsonb(r)->>''received_at''))),''[]'') FROM(SELECT * FROM public.%I WHERE company_id=$1 AND commercial_unresolved LIMIT $3)r',tab) INTO rows USING p_company_id,tab,greatest(1,least(p_limit,100));all_rows:=all_rows||rows;
 END LOOP;
 RETURN(SELECT coalesce(jsonb_agg(x),'[]') FROM(SELECT value x FROM jsonb_array_elements(all_rows) ORDER BY value->>'created_at' DESC NULLS LAST LIMIT greatest(1,least(p_limit,100)))s);
END $$;
CREATE FUNCTION public.commercial_classify_reply(p_company_id uuid,p_table text,p_message_id uuid,p_opportunity_id uuid,p_calendar_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;o public.marketing_opportunities;c jsonb;current_contact uuid;sender text;phone text;event_id uuid;event_name text;provider text;event_payload jsonb;old private.commercial_reply_classifications;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 IF p_table NOT IN('email_inbox','whatsapp_messages','company_openwa_messages','sms_logs','sms_messages') OR to_regclass('public.'||p_table) IS NULL THEN RAISE EXCEPTION 'Unsupported reply';END IF;
 SELECT * INTO old FROM private.commercial_reply_classifications WHERE company_id=p_company_id AND source_table=p_table AND message_id=p_message_id;
 IF FOUND THEN IF old.opportunity_id IS DISTINCT FROM p_opportunity_id OR old.calendar_id IS DISTINCT FROM p_calendar_id THEN RAISE EXCEPTION 'Reply already classified';END IF;RETURN jsonb_build_object('classified',true,'event_id',old.event_id);END IF;
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2 FOR UPDATE',p_table) INTO r USING p_message_id,p_company_id;
 IF r IS NULL OR coalesce((r->>'commercial_unresolved')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'Reply unavailable';END IF;
 SELECT * INTO o FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id AND deleted_at IS NULL;
 IF NOT FOUND OR o.contact_id IS NULL THEN RAISE EXCEPTION 'Opportunity unavailable';END IF;
 current_contact:=coalesce(private.commercial_uuid(r->>'contact_id'),private.commercial_uuid(r->>'matched_contact_id'));
 IF current_contact IS NOT NULL AND current_contact<>o.contact_id THEN RAISE EXCEPTION 'Reply belongs to another contact';END IF;
 SELECT to_jsonb(x) INTO c FROM public.marketing_contacts x WHERE id=o.contact_id AND company_id=p_company_id;
 IF c IS NULL THEN RAISE EXCEPTION 'Contact unavailable';END IF;
 IF p_table='email_inbox' THEN
  IF lower(btrim(coalesce(r->>'from_email',''))) IS DISTINCT FROM lower(btrim(coalesce(c->>'email',''))) OR nullif(c->>'email','') IS NULL THEN RAISE EXCEPTION 'Reply sender mismatch';END IF;
 ELSE
  sender:=regexp_replace(coalesce(r->>'from_phone',r->>'from_number',split_part(r->>'chat_id','@',1),''),'[^0-9]','','g');phone:=regexp_replace(coalesce(c->>'phone',''),'[^0-9]','','g');
  IF length(sender)<8 OR sender<>phone THEN RAISE EXCEPTION 'Reply sender mismatch';END IF;
 END IF;
 IF p_calendar_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.marketing_calendars x WHERE x.id=p_calendar_id AND x.company_id=p_company_id AND(x.booking_pipeline_id IS NULL OR x.booking_pipeline_id=o.pipeline_id)) THEN RAISE EXCEPTION 'Calendar unavailable';END IF;
 r:=r||jsonb_build_object('commercial_pipeline_id',o.pipeline_id,'commercial_calendar_id',p_calendar_id,'commercial_opportunity_id',o.id,'commercial_unresolved',false,'contact_id',o.contact_id);
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=p_table AND column_name='contact_id') THEN
  EXECUTE format('UPDATE public.%I SET contact_id=$6,commercial_pipeline_id=$3,commercial_calendar_id=$4,commercial_opportunity_id=$5,commercial_unresolved=false WHERE id=$1 AND company_id=$2',p_table) USING p_message_id,p_company_id,o.pipeline_id,p_calendar_id,o.id,o.contact_id;
 ELSIF p_table='email_inbox' THEN
  UPDATE public.email_inbox SET matched_contact_id=o.contact_id,commercial_pipeline_id=o.pipeline_id,commercial_calendar_id=p_calendar_id,commercial_opportunity_id=o.id,commercial_unresolved=false WHERE id=p_message_id AND company_id=p_company_id;
 ELSE
 EXECUTE format('UPDATE public.%I SET commercial_pipeline_id=$3,commercial_calendar_id=$4,commercial_opportunity_id=$5,commercial_unresolved=false WHERE id=$1 AND company_id=$2',p_table) USING p_message_id,p_company_id,o.pipeline_id,p_calendar_id,o.id;
 END IF;
 provider:=CASE p_table WHEN 'company_openwa_messages' THEN 'openwa' WHEN 'whatsapp_messages' THEN 'meta' WHEN 'email_inbox' THEN 'email' ELSE 'telnyx' END;
 event_name:=CASE provider WHEN 'openwa' THEN 'company_whatsapp_locale_message_received' WHEN 'meta' THEN 'company_whatsapp_meta_message_received' WHEN 'email' THEN 'email_received' ELSE 'customer_replied' END;
 event_payload:=jsonb_build_object('provider',provider,'channel',CASE provider WHEN 'email' THEN 'email' WHEN 'telnyx' THEN 'sms' ELSE 'whatsapp' END,'message_id',p_message_id,'message',coalesce(r->>'body',r->>'content_text',r->>'raw_text'),'opportunity_id',o.id,'_commercial_scope',jsonb_build_object('pipeline_id',o.pipeline_id,'calendar_id',p_calendar_id,'opportunity_id',o.id));
 IF provider='email' THEN event_payload:=event_payload||jsonb_build_object('email_inbox_id',p_message_id);END IF;
 SELECT id INTO event_id FROM public.automation_trigger_events e WHERE e.company_id=p_company_id AND(e.payload->>'message_id'=p_message_id::text OR e.payload->>'email_inbox_id'=p_message_id::text) AND e.commercial_unresolved FOR UPDATE LIMIT 1;
 IF event_id IS NULL THEN
  INSERT INTO public.automation_trigger_events(company_id,entity_type,entity_id,trigger_event,payload,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id,commercial_unresolved) VALUES(p_company_id,'contact',o.contact_id::text,event_name,event_payload,o.pipeline_id,p_calendar_id,o.id,false) RETURNING id INTO event_id;
 ELSE
  UPDATE public.automation_trigger_events e SET payload=e.payload||event_payload,commercial_pipeline_id=o.pipeline_id,commercial_calendar_id=p_calendar_id,commercial_opportunity_id=o.id,commercial_unresolved=false,processed=false WHERE id=event_id;
 END IF;
 INSERT INTO private.commercial_reply_classifications(company_id,source_table,message_id,opportunity_id,calendar_id,actor_id,event_id)VALUES(p_company_id,p_table,p_message_id,o.id,p_calendar_id,auth.uid(),event_id);
 INSERT INTO public.commercial_resource_audit(company_id,resource_type,resource_id,actor_id,before_config,after_config)VALUES(p_company_id,'pipeline',o.pipeline_id,auth.uid(),jsonb_build_object('reply_table',p_table,'message_id',p_message_id,'unresolved',true),jsonb_build_object('message_id',p_message_id,'opportunity_id',o.id,'calendar_id',p_calendar_id,'event_id',event_id));
 RETURN jsonb_build_object('classified',true,'event_id',event_id);
END $$;
REVOKE ALL ON FUNCTION public.commercial_unresolved_replies(uuid,int),public.commercial_classify_reply(uuid,text,uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.commercial_unresolved_replies(uuid,int),public.commercial_classify_reply(uuid,text,uuid,uuid,uuid) TO authenticated;

CREATE FUNCTION private.commercial_optional_uuid(p_value text) RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT CASE WHEN p_value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN p_value::uuid END $$;
REVOKE ALL ON FUNCTION private.commercial_optional_uuid(text) FROM PUBLIC,anon,authenticated;
-- A binding or linked child flow is also sensitive configuration. Protect the
-- definition/history before it can expose a private target's identifier/name.
CREATE OR REPLACE FUNCTION private.commercial_flow_targets(p_company uuid,p_flow uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE n record;item jsonb;target_id uuid;pipe uuid;ps uuid[]:='{}';cs uuid[]:='{}';k text;flows uuid[]:=ARRAY[p_flow];more uuid[];depth integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company) AND NOT EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb) THEN RETURN '{"pipeline_ids":[],"calendar_ids":[],"overflow":false}'::jsonb;END IF;
 FOR depth IN 1..12 LOOP
  SELECT array_agg(DISTINCT private.commercial_optional_uuid(value)) INTO more FROM(
   SELECT j.value#>>'{}' value FROM public.automation_nodes nodes
   CROSS JOIN LATERAL jsonb_path_query(coalesce(nodes.config_json,'{}'),'$.**.flow_id') AS j(value) WHERE nodes.company_id=p_company AND nodes.flow_id=ANY(flows)
   UNION ALL
   SELECT j.value#>>'{}' value FROM public.automation_nodes nodes
   CROSS JOIN LATERAL jsonb_path_query(coalesce(nodes.config_json,'{}'),'$.**.target_flow_id') AS j(value) WHERE nodes.company_id=p_company AND nodes.flow_id=ANY(flows)
  )refs WHERE value ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND NOT private.commercial_optional_uuid(value)=ANY(flows) AND EXISTS(SELECT 1 FROM public.automation_flows x WHERE x.id=private.commercial_optional_uuid(value) AND x.company_id=p_company);
  EXIT WHEN more IS NULL;flows:=flows||more;
  IF cardinality(flows)>256 OR depth=12 THEN RETURN '{"pipeline_ids":[],"calendar_ids":[],"overflow":true}'::jsonb;END IF;
 END LOOP;
 FOR n IN SELECT nodes.config_json FROM public.automation_nodes nodes WHERE nodes.company_id=p_company AND nodes.flow_id=ANY(flows)
  UNION ALL SELECT jsonb_build_object('pipeline_ids',f.config_json->'commercial_scope'->'pipeline_ids','calendar_ids',f.config_json->'commercial_scope'->'calendar_ids') FROM public.automation_flows f WHERE f.company_id=p_company AND f.id=ANY(flows)
 LOOP
  FOREACH k IN ARRAY ARRAY['pipeline_id','stage_id','calendar_id','calendario_id','calendari_filtro','calendar_ids','pipeline_ids'] LOOP
   FOR item IN SELECT jsonb_path_query(coalesce(n.config_json,'{}'),('$.**.'||k)::jsonpath) LOOP
    IF jsonb_typeof(item)<>'array' THEN item:=jsonb_build_array(item);END IF;
    FOR target_id IN SELECT private.commercial_optional_uuid(value#>>'{}') FROM jsonb_array_elements(item) WHERE value#>>'{}' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' LOOP
     IF k='stage_id' THEN SELECT st.pipeline_id INTO pipe FROM public.marketing_pipeline_stages st WHERE st.id=target_id AND st.company_id=p_company;ELSE pipe:=target_id;END IF;
     IF k IN('pipeline_id','pipeline_ids','stage_id') AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type='pipeline' AND resource_id=pipe) THEN ps:=array_append(ps,pipe);
     ELSIF k IN('calendar_id','calendario_id','calendari_filtro','calendar_ids') AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type='calendar' AND resource_id=target_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=target_id AND c.company_id=p_company AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb)) THEN cs:=array_append(cs,target_id);END IF;
    END LOOP;
   END LOOP;
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('pipeline_ids',to_jsonb(ps),'calendar_ids',to_jsonb(cs),'overflow',false);
END $$;
