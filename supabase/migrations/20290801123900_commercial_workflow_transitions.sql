-- Dedicated positive paths for transitions; generic scoped CRUD remains bounded.
CREATE FUNCTION private.commercial_transition_source(p_company uuid,p_queue uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue;g jsonb;actor uuid;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company FOR SHARE;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Source queue unavailable' USING ERRCODE='42501';END IF;
 g:=public.commercial_automation_queue_guard(p_company,p_queue);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Source queue revoked' USING ERRCODE='42501';END IF;
 SELECT coalesce(created_by,updated_by) INTO actor FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company;
 IF NOT private.commercial_member(actor,p_company) THEN RAISE EXCEPTION 'Source author unavailable' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('queue',to_jsonb(q),'scope',g->'scope','actor',actor);
END $$;
ALTER TABLE public.automation_enrollments ADD COLUMN IF NOT EXISTS commercial_pipeline_id uuid,ADD COLUMN IF NOT EXISTS commercial_calendar_id uuid,ADD COLUMN IF NOT EXISTS commercial_opportunity_id uuid,ADD COLUMN IF NOT EXISTS commercial_unresolved boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.commercial_automation_start_flow(p_company_id uuid,p_queue_id uuid,p_target_flow_id uuid,p_start_node_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE source jsonb;q jsonb;s jsonb;actor uuid;f public.automation_flows;enr uuid;node uuid;payload jsonb;ctx jsonb;start_nodes uuid[];n int;
BEGIN
 source:=private.commercial_transition_source(p_company_id,p_queue_id);q:=source->'queue';s:=source->'scope';actor:=(source->>'actor')::uuid;
 IF p_target_flow_id=(q->>'flow_id')::uuid THEN RAISE EXCEPTION 'Self enrollment denied';END IF;
 SELECT * INTO f FROM public.automation_flows WHERE id=p_target_flow_id AND company_id=p_company_id AND status='published' AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND OR NOT coalesce((private.commercial_decision(actor,p_company_id,'automation',f.id,'manage_automations')->>'allowed')::boolean,false) OR NOT private.commercial_flow_scope_allowed(p_company_id,f.id,s) THEN RAISE EXCEPTION 'Target flow denied' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('commercial-enrollment:'||p_company_id::text||':'||f.id::text||':'||(q->>'entity_id'),0));
 SELECT id INTO enr FROM public.automation_enrollments e WHERE e.company_id=p_company_id AND e.flow_id=f.id AND e.entity_id=(q->>'entity_id')::uuid AND e.status IN('active','waiting','paused') AND jsonb_build_object('pipeline_id',e.commercial_pipeline_id,'calendar_id',e.commercial_calendar_id,'opportunity_id',e.commercial_opportunity_id) IS NOT DISTINCT FROM CASE WHEN s IS NULL OR s='null'::jsonb THEN jsonb_build_object('pipeline_id',NULL,'calendar_id',NULL,'opportunity_id',NULL) ELSE s END LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('enrollment_id',enr,'step_avviati',0,'duplicate',true);END IF;
 IF p_start_node_id IS NOT NULL THEN SELECT ARRAY[id] INTO start_nodes FROM public.automation_nodes WHERE id=p_start_node_id AND flow_id=f.id AND company_id=p_company_id AND node_type NOT IN('trigger','end','note');IF start_nodes IS NULL THEN RAISE EXCEPTION 'Start node unavailable';END IF;END IF;
 IF start_nodes IS NULL THEN SELECT array_agg(DISTINCT c.to_node_id) INTO start_nodes FROM public.automation_connections c JOIN public.automation_nodes t ON t.id=c.from_node_id AND t.flow_id=c.flow_id JOIN public.automation_nodes dest ON dest.id=c.to_node_id AND dest.flow_id=c.flow_id WHERE c.flow_id=f.id AND c.company_id=p_company_id AND t.node_type='trigger' AND dest.node_type NOT IN('trigger','note');END IF;
 IF start_nodes IS NULL THEN SELECT array_agg(a.id ORDER BY a.id) INTO start_nodes FROM public.automation_nodes a WHERE a.company_id=p_company_id AND a.flow_id=f.id AND a.node_type NOT IN('trigger','end','note') AND NOT EXISTS(SELECT 1 FROM public.automation_connections c WHERE c.flow_id=f.id AND c.company_id=p_company_id AND c.to_node_id=a.id);END IF;
 IF coalesce(cardinality(start_nodes),0)=0 THEN RAISE EXCEPTION 'No executable target node';END IF;
 payload:=public.commercial_automation_payload(p_company_id,f.id,s,coalesce(q->'context_json'->'payload','{}'));
 ctx:=jsonb_build_object('payload',payload,'_commercial_scope',s,'source_event_id',q->'context_json'->'source_event_id','source_queue_id',p_queue_id);
 INSERT INTO public.automation_enrollments(company_id,flow_id,flow_version,entity_type,entity_id,status,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)VALUES(p_company_id,f.id,f.version,q->>'entity_type',(q->>'entity_id')::uuid,'active',private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id')) RETURNING id INTO enr;
 FOREACH node IN ARRAY start_nodes LOOP
  INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_type,entity_id,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)VALUES(p_company_id,f.id,enr,node,q->>'entity_type',q->>'entity_id','pending',now(),ctx,private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'));
 END LOOP;
 INSERT INTO public.flow_execution_runs(company_id,flow_id,enrollment_id,trigger_type,trigger_data,status,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)VALUES(p_company_id,f.id,enr,'cross_automation',ctx,'running',private.commercial_uuid(s->>'pipeline_id'),private.commercial_uuid(s->>'calendar_id'),private.commercial_uuid(s->>'opportunity_id'));
 RETURN jsonb_build_object('enrollment_id',enr,'step_avviati',cardinality(start_nodes),'duplicate',false);
END $$;
CREATE FUNCTION public.commercial_automation_stop_flow(p_company_id uuid,p_queue_id uuid,p_target_flow_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE source jsonb;q jsonb;s jsonb;actor uuid;e public.automation_enrollments;candidate public.automation_queue;g jsonb;eligible boolean;n int:=0;
BEGIN
 source:=private.commercial_transition_source(p_company_id,p_queue_id);q:=source->'queue';s:=source->'scope';actor:=(source->>'actor')::uuid;
 FOR e IN SELECT * FROM public.automation_enrollments WHERE company_id=p_company_id AND entity_id=(q->>'entity_id')::uuid AND entity_type=q->>'entity_type' AND status IN('active','waiting','paused') AND flow_id<>(q->>'flow_id')::uuid AND (p_target_flow_id IS NULL OR flow_id=p_target_flow_id) ORDER BY id FOR UPDATE LOOP
  IF NOT coalesce((private.commercial_decision(actor,p_company_id,'automation',e.flow_id,'manage_automations')->>'allowed')::boolean,false) OR NOT private.commercial_flow_scope_allowed(p_company_id,e.flow_id,s) THEN CONTINUE;END IF;
  eligible:=false;
  FOR candidate IN SELECT * FROM public.automation_queue WHERE company_id=p_company_id AND enrollment_id=e.id AND status IN('pending','processing','waiting') LOOP
   g:=public.commercial_automation_queue_guard(p_company_id,candidate.id);IF g->>'allowed'<>'true' OR g->'scope' IS DISTINCT FROM s THEN eligible:=false;EXIT;END IF;eligible:=true;
  END LOOP;
  IF NOT eligible THEN CONTINUE;END IF;
  UPDATE public.automation_enrollments SET status='canceled',updated_at=now() WHERE id=e.id AND company_id=p_company_id;
  UPDATE public.automation_queue SET status='cancelled',updated_at=now() WHERE company_id=p_company_id AND enrollment_id=e.id AND status IN('pending','processing','waiting');
  UPDATE public.flow_execution_runs SET status='completed',ended_at=now() WHERE company_id=p_company_id AND enrollment_id=e.id AND status='running';n:=n+1;
 END LOOP;
 RETURN jsonb_build_object('iscrizioni_rimosse',n);
END $$;
CREATE FUNCTION public.commercial_automation_move_opportunity(p_company_id uuid,p_queue_id uuid,p_opportunity_id uuid,p_target_stage_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE source jsonb;q jsonb;s jsonb;actor uuid;o public.marketing_opportunities;target uuid;target_scope jsonb;ctx jsonb;payload jsonb;event_id uuid;source_protected boolean;target_protected boolean;
BEGIN
 source:=private.commercial_transition_source(p_company_id,p_queue_id);q:=source->'queue';s:=source->'scope';actor:=(source->>'actor')::uuid;
 SELECT * INTO o FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR private.commercial_database_project(p_company_id,p_queue_id,'marketing_opportunities',to_jsonb(o),'edit') IS NULL THEN RAISE EXCEPTION 'Source opportunity denied' USING ERRCODE='42501';END IF;
 SELECT pipeline_id INTO target FROM public.marketing_pipeline_stages WHERE id=p_target_stage_id AND company_id=p_company_id;
 IF target IS NULL OR NOT coalesce((private.commercial_decision(actor,p_company_id,'pipeline',o.pipeline_id,'move')->>'allowed')::boolean,false) OR NOT coalesce((private.commercial_decision(actor,p_company_id,'pipeline',target,'move')->>'allowed')::boolean,false) OR NOT coalesce((private.commercial_decision(actor,p_company_id,'pipeline',target,'create')->>'allowed')::boolean,false) OR NOT coalesce((private.commercial_decision(actor,p_company_id,'pipeline',target,'edit')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Pipeline transition denied' USING ERRCODE='42501';END IF;
 IF s->>'calendar_id' IS NOT NULL AND EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=private.commercial_uuid(s->>'calendar_id') AND c.booking_pipeline_id IS NOT NULL AND c.booking_pipeline_id<>target) THEN RAISE EXCEPTION 'Calendar channel requires explicit rebooking before pipeline move';END IF;
 IF o.assigned_to IS NOT NULL AND NOT coalesce((private.commercial_decision(o.assigned_to,p_company_id,'pipeline',target,'view_opportunities')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Current assignee excluded from destination';END IF;
 SELECT coalesce(protect_values,false) INTO source_protected FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=o.pipeline_id;
 SELECT coalesce(protect_values,false) INTO target_protected FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=target;
 IF coalesce(source_protected,false) AND NOT coalesce(target_protected,false) AND NOT coalesce((private.commercial_decision(actor,p_company_id,'pipeline',o.pipeline_id,'view_values')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Move would expose hidden financial values' USING ERRCODE='42501';END IF;
 -- A protected destination remains a scoped channel even when the source was public.
 target_scope:=CASE WHEN EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=target) THEN jsonb_build_object('pipeline_id',target,'calendar_id',s->'calendar_id','opportunity_id',o.id) ELSE NULL END;
 IF NOT private.commercial_flow_scope_allowed(p_company_id,(q->>'flow_id')::uuid,target_scope) THEN RAISE EXCEPTION 'Flow not bound to destination channel' USING ERRCODE='42501';END IF;
 UPDATE public.marketing_opportunities SET pipeline_id=target,stage_id=p_target_stage_id,stage_changed_at=now() WHERE id=o.id AND company_id=p_company_id;
 target_scope:=private.commercial_record_scope(p_company_id,'opportunity',o.id)->'scope';
 payload:=jsonb_build_object('opportunity_id',o.id,'pipeline_id',target,'stage_id',p_target_stage_id,'transition_queue_id',p_queue_id);
 INSERT INTO public.automation_trigger_events(company_id,trigger_event,entity_type,entity_id,payload,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)VALUES(p_company_id,'commercial_workflow_transition',q->>'entity_type',q->>'entity_id',payload,private.commercial_uuid(target_scope->>'pipeline_id'),private.commercial_uuid(target_scope->>'calendar_id'),private.commercial_uuid(target_scope->>'opportunity_id')) RETURNING id INTO event_id;
 ctx:=coalesce(q->'context_json','{}')||jsonb_build_object('payload',payload,'source_event_id',event_id,'_commercial_scope',target_scope);
 UPDATE public.automation_queue SET context_json=ctx,commercial_pipeline_id=private.commercial_uuid(target_scope->>'pipeline_id'),commercial_calendar_id=private.commercial_uuid(target_scope->>'calendar_id'),commercial_opportunity_id=private.commercial_uuid(target_scope->>'opportunity_id') WHERE id=p_queue_id AND company_id=p_company_id;
 IF q->>'enrollment_id' IS NOT NULL THEN UPDATE public.automation_enrollments SET commercial_pipeline_id=private.commercial_uuid(target_scope->>'pipeline_id'),commercial_calendar_id=private.commercial_uuid(target_scope->>'calendar_id'),commercial_opportunity_id=private.commercial_uuid(target_scope->>'opportunity_id') WHERE id=private.commercial_uuid(q->>'enrollment_id') AND company_id=p_company_id;END IF;
 RETURN jsonb_build_object('opportunity_id',o.id,'scope',target_scope,'context_json',ctx);
END $$;
REVOKE ALL ON FUNCTION private.commercial_transition_source(uuid,uuid),public.commercial_automation_start_flow(uuid,uuid,uuid,uuid),public.commercial_automation_stop_flow(uuid,uuid,uuid),public.commercial_automation_move_opportunity(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_transition_source(uuid,uuid),public.commercial_automation_start_flow(uuid,uuid,uuid,uuid),public.commercial_automation_stop_flow(uuid,uuid,uuid),public.commercial_automation_move_opportunity(uuid,uuid,uuid,uuid) TO service_role;

CREATE FUNCTION public.commercial_message_manual_context(p_company_id uuid,p_channel text,p_opportunity_id uuid,p_calendar_id uuid,p_contact_id uuid,p_to text,p_actor_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketing_opportunities;c public.marketing_calendars;contact public.marketing_contacts;cid uuid;pipeline uuid;scope jsonb;app public.appointments;
BEGIN
 IF p_actor_id IS NULL OR p_channel NOT IN('sms','whatsapp') OR NOT private.commercial_member(p_actor_id,p_company_id) OR(p_opportunity_id IS NULL AND p_calendar_id IS NULL) THEN RETURN jsonb_build_object('allowed',false);END IF;
 IF p_opportunity_id IS NOT NULL THEN
  SELECT * INTO o FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id AND deleted_at IS NULL;
  IF NOT FOUND OR NOT private.commercial_opportunity_visible(p_actor_id,p_company_id,o.id) OR NOT private.commercial_ancestor_allowed(p_actor_id,p_company_id,to_jsonb(o),'edit') THEN RETURN jsonb_build_object('allowed',false);END IF;cid:=o.contact_id;pipeline:=o.pipeline_id;
 END IF;
 IF p_calendar_id IS NOT NULL THEN
  SELECT * INTO c FROM public.marketing_calendars WHERE id=p_calendar_id AND company_id=p_company_id AND is_active;
  IF NOT FOUND OR(pipeline IS NOT NULL AND c.booking_pipeline_id IS NOT NULL AND pipeline<>c.booking_pipeline_id) THEN RETURN jsonb_build_object('allowed',false);END IF;
  IF cid IS NULL THEN
   SELECT * INTO app FROM public.appointments WHERE company_id=p_company_id AND calendar_id=c.id AND contact_id=p_contact_id ORDER BY appointment_date DESC LIMIT 1;
   IF NOT FOUND THEN RETURN jsonb_build_object('allowed',false);END IF;cid:=app.contact_id;
  END IF;pipeline:=coalesce(pipeline,c.booking_pipeline_id);
 END IF;
 IF cid IS NULL OR(p_contact_id IS NOT NULL AND cid<>p_contact_id) THEN RETURN jsonb_build_object('allowed',false);END IF;
 SELECT * INTO contact FROM public.marketing_contacts WHERE id=cid AND company_id=p_company_id AND deleted_at IS NULL;
 IF NOT FOUND OR private.commercial_message_digits(p_to) NOT IN(private.commercial_message_digits(contact.phone),private.commercial_message_digits(contact.telefono_normalized)) OR length(private.commercial_message_digits(p_to)) NOT BETWEEN 8 AND 15 THEN RETURN jsonb_build_object('allowed',false);END IF;
 scope:=CASE WHEN p_opportunity_id IS NOT NULL THEN private.commercial_record_scope(p_company_id,'opportunity',p_opportunity_id)->'scope' ELSE NULL END;
 IF p_calendar_id IS NOT NULL THEN scope:=jsonb_build_object('pipeline_id',pipeline,'calendar_id',p_calendar_id,'opportunity_id',p_opportunity_id);END IF;
 IF NOT private.commercial_actor_scope_allowed(p_actor_id,p_company_id,pipeline,p_calendar_id,p_opportunity_id,'edit') THEN RETURN jsonb_build_object('allowed',false);END IF;
 RETURN jsonb_build_object('allowed',true,'scope',scope,'contact_id',cid);
END $$;
REVOKE ALL ON FUNCTION public.commercial_message_manual_context(uuid,text,uuid,uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_message_manual_context(uuid,text,uuid,uuid,uuid,text,uuid) TO service_role;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['whatsapp_messages','sms_logs','sms_messages'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN commercial_actor_id uuid,ADD COLUMN commercial_manual_opportunity_id uuid,ADD COLUMN commercial_manual_calendar_id uuid',t);
 END LOOP;
 ALTER TABLE public.company_openwa_messages ADD COLUMN commercial_actor_id uuid;
END $$;
CREATE FUNCTION private.commercial_status_only_message(p_old jsonb,p_new jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$SELECT (p_old-ARRAY['status','updated_at','delivered_at','read_at','sent_at','last_error','error_detail','processing_status','processed_at','wa_message_id','provider_message_id'])=(p_new-ARRAY['status','updated_at','delivered_at','read_at','sent_at','last_error','error_detail','processing_status','processed_at','wa_message_id','provider_message_id'])$$;
CREATE FUNCTION private.commercial_manual_message_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);ctx jsonb;actor uuid;channel text;company uuid;oppty uuid;cal uuid;
BEGIN
 IF TG_OP='UPDATE' AND private.commercial_system_writer() AND private.commercial_status_only_message(to_jsonb(OLD),d) THEN RETURN NEW;END IF;
 company:=private.commercial_uuid(d->>'company_id');actor:=private.commercial_uuid(d->>'commercial_actor_id');oppty:=private.commercial_uuid(d->>'commercial_manual_opportunity_id');cal:=private.commercial_uuid(d->>'commercial_manual_calendar_id');
 IF oppty IS NULL AND cal IS NULL THEN RETURN NEW;END IF;
 IF auth.uid() IS NOT NULL AND actor IS DISTINCT FROM auth.uid() OR actor IS NULL OR d->>'direction'<>'outbound' THEN RAISE EXCEPTION 'Manual source requires actual actor';END IF;
 channel:=CASE TG_TABLE_NAME WHEN 'whatsapp_messages' THEN 'whatsapp' ELSE 'sms' END;
 ctx:=public.commercial_message_manual_context(company,channel,oppty,cal,private.commercial_uuid(d->>'contact_id'),coalesce(d->>'to_phone',d->>'to_number'),actor);
 IF ctx->>'allowed'<>'true' THEN RAISE EXCEPTION 'Manual commercial source denied' USING ERRCODE='42501';END IF;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_pipeline_id',ctx->'scope'->'pipeline_id','commercial_calendar_id',ctx->'scope'->'calendar_id','commercial_opportunity_id',ctx->'scope'->'opportunity_id'));RETURN NEW;
END $$;
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['whatsapp_messages','sms_logs','sms_messages'] LOOP EXECUTE format('CREATE TRIGGER a00_commercial_manual_source BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_manual_message_source()',t);END LOOP;END $$;
CREATE FUNCTION private.commercial_openwa_context_source() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);kind text;rid uuid;tab text;r jsonb;s jsonb;actor uuid;company uuid;ctx jsonb;
BEGIN
 IF TG_OP='UPDATE' AND private.commercial_system_writer() AND private.commercial_status_only_message(to_jsonb(OLD),d) THEN RETURN NEW;END IF;
 company:=private.commercial_uuid(d->>'company_id');kind:=coalesce(d->>'context_type',d->'payload'->'context'->>'type');rid:=private.commercial_uuid(coalesce(d->>'context_id',d->'payload'->'context'->>'id'));
 IF kind IS NULL AND rid IS NULL THEN RETURN NEW;END IF;
 tab:=CASE kind WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'invoice' THEN 'invoices' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'customer' THEN 'profiles' WHEN 'supplier' THEN 'suppliers' WHEN 'employee' THEN 'employees' WHEN 'team' THEN 'external_teams' END;
 IF tab IS NULL OR rid IS NULL THEN RAISE EXCEPTION 'Unsupported context source';END IF;
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING rid,company;
 actor:=coalesce(private.commercial_uuid(d->>'actor_id'),private.commercial_uuid(d->>'commercial_actor_id'));
 IF r IS NULL OR actor IS NULL OR(auth.uid() IS NOT NULL AND actor<>auth.uid()) OR NOT private.commercial_ancestor_allowed(actor,company,r,'view') OR NOT private.commercial_ancestor_allowed(actor,company,r,'edit') OR(kind IN('quote','order','invoice') AND NOT private.commercial_ancestor_allowed(actor,company,r,'view_values')) THEN RAISE EXCEPTION 'Context source denied' USING ERRCODE='42501';END IF;
 IF d->>'contact_id' IS NOT NULL AND r->>'contact_id' IS NOT NULL AND d->>'contact_id'<>r->>'contact_id' THEN RAISE EXCEPTION 'Context contact mismatch';END IF;
 s:=private.commercial_database_scope(company,tab,r);IF s->>'valid'<>'true' THEN RAISE EXCEPTION 'Context ancestry unavailable';END IF;s:=s->'scope';
 IF coalesce(d->>'commercial_pipeline_id',d->>'commercial_calendar_id') IS NOT NULL AND private.commercial_message_row_scope(d) IS DISTINCT FROM s THEN RAISE EXCEPTION 'Context scope mismatch';END IF;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_pipeline_id',s->'pipeline_id','commercial_calendar_id',s->'calendar_id','commercial_opportunity_id',s->'opportunity_id'));RETURN NEW;
END $$;
CREATE TRIGGER a00_commercial_openwa_context BEFORE INSERT OR UPDATE ON public.company_openwa_jobs FOR EACH ROW EXECUTE FUNCTION private.commercial_openwa_context_source();
CREATE TRIGGER a00_commercial_openwa_context BEFORE INSERT OR UPDATE ON public.company_openwa_messages FOR EACH ROW EXECUTE FUNCTION private.commercial_openwa_context_source();
REVOKE ALL ON FUNCTION private.commercial_status_only_message(jsonb,jsonb),private.commercial_manual_message_source(),private.commercial_openwa_context_source() FROM PUBLIC,anon,authenticated;
-- New enrollment columns also require source scope, in addition to parent-flow RLS from migration3.
CREATE TRIGGER commercial_enrollment_scope BEFORE INSERT OR UPDATE ON public.automation_enrollments FOR EACH ROW EXECUTE FUNCTION private.commercial_scope_guard();
CREATE POLICY commercial_enrollment_channel ON public.automation_enrollments AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_ancestor_access(company_id,to_jsonb(automation_enrollments),'view')) WITH CHECK(public.commercial_ancestor_access(company_id,to_jsonb(automation_enrollments),'edit'));
-- Native context remains an authoritative ancestor at read time and immediately before dispatch.
CREATE FUNCTION private.commercial_openwa_context_access(p_company uuid,p_row jsonb,p_actor uuid,p_action text DEFAULT 'view',p_require_same_scope boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text;rid uuid;tab text;r jsonb;s jsonb;
BEGIN
 kind:=coalesce(p_row->>'context_type',p_row->'payload'->'context'->>'type');rid:=private.commercial_uuid(coalesce(p_row->>'context_id',p_row->'payload'->'context'->>'id'));
 IF kind IS NULL AND rid IS NULL THEN RETURN true;END IF;
 tab:=CASE kind WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'invoice' THEN 'invoices' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'customer' THEN 'profiles' WHEN 'supplier' THEN 'suppliers' WHEN 'employee' THEN 'employees' WHEN 'team' THEN 'external_teams' END;
 IF tab IS NULL OR rid IS NULL OR p_actor IS NULL OR to_regclass('public.'||tab) IS NULL THEN RETURN false;END IF;
 EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',tab) INTO r USING rid,p_company;
 IF r IS NULL OR r->>'deleted_at' IS NOT NULL OR NOT private.commercial_ancestor_allowed(p_actor,p_company,r,p_action) OR(kind IN('quote','order','invoice') AND NOT private.commercial_ancestor_allowed(p_actor,p_company,r,'view_values')) THEN RETURN false;END IF;
 IF p_require_same_scope THEN s:=private.commercial_database_scope(p_company,tab,r);IF s->>'valid'<>'true' OR s->'scope' IS DISTINCT FROM private.commercial_message_row_scope(p_row) THEN RETURN false;END IF;END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.commercial_openwa_context_access(p_company_id uuid,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT private.commercial_openwa_context_access(p_company_id,p_row,auth.uid(),p_action,false)$$;
CREATE FUNCTION public.commercial_openwa_context_allowed(p_company_id uuid,p_id uuid,p_kind text DEFAULT 'job') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;actor uuid;
BEGIN
 IF p_kind='job' THEN SELECT to_jsonb(j) INTO r FROM public.company_openwa_jobs j WHERE j.id=p_id AND j.company_id=p_company_id;ELSIF p_kind='message' THEN SELECT to_jsonb(m) INTO r FROM public.company_openwa_messages m WHERE m.id=p_id AND m.company_id=p_company_id;ELSE RETURN false;END IF;
 IF r IS NULL THEN RETURN false;END IF;actor:=private.commercial_uuid(coalesce(r->>'actor_id',r->>'commercial_actor_id'));
 RETURN private.commercial_openwa_context_access(p_company_id,r,actor,'edit',true);
END $$;
REVOKE ALL ON FUNCTION private.commercial_openwa_context_access(uuid,jsonb,uuid,text,boolean),public.commercial_openwa_context_access(uuid,jsonb,text),public.commercial_openwa_context_allowed(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_openwa_context_access(uuid,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_openwa_context_allowed(uuid,uuid,text) TO service_role;
CREATE POLICY commercial_openwa_native_source ON public.company_openwa_messages AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_openwa_context_access(company_id,to_jsonb(company_openwa_messages))) WITH CHECK(public.commercial_openwa_context_access(company_id,to_jsonb(company_openwa_messages),'edit'));
CREATE POLICY commercial_openwa_native_source ON public.company_openwa_jobs AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_openwa_context_access(company_id,to_jsonb(company_openwa_jobs))) WITH CHECK(public.commercial_openwa_context_access(company_id,to_jsonb(company_openwa_jobs),'edit'));

-- Hydrate historical enrollments from persisted execution rows, never by choosing an opportunity for a shared contact.
DO $$ DECLARE e public.automation_enrollments;s jsonb;candidates jsonb;resolved jsonb;BEGIN
 FOR e IN SELECT * FROM public.automation_enrollments WHERE commercial_pipeline_id IS NULL AND commercial_calendar_id IS NULL LOOP
  SELECT coalesce(jsonb_agg(DISTINCT private.commercial_message_row_scope(to_jsonb(q))),'[]') INTO candidates FROM public.automation_queue q WHERE q.company_id=e.company_id AND q.enrollment_id=e.id AND private.commercial_message_row_scope(to_jsonb(q)) IS NOT NULL;
  IF jsonb_array_length(candidates)=1 THEN s:=candidates->0;
  ELSIF jsonb_array_length(candidates)>1 THEN UPDATE public.automation_enrollments SET commercial_unresolved=true WHERE id=e.id;CONTINUE;
  ELSE resolved:=private.commercial_record_scope(e.company_id,e.entity_type,private.commercial_uuid(e.entity_id::text));s:=resolved->'scope';END IF;
  IF s IS NOT NULL AND s<>'null'::jsonb THEN UPDATE public.automation_enrollments SET commercial_pipeline_id=private.commercial_uuid(s->>'pipeline_id'),commercial_calendar_id=private.commercial_uuid(s->>'calendar_id'),commercial_opportunity_id=private.commercial_uuid(s->>'opportunity_id') WHERE id=e.id;
  ELSIF e.entity_type='contact' AND EXISTS(SELECT 1 FROM public.marketing_opportunities o JOIN public.commercial_resource_policies p ON p.company_id=o.company_id AND p.resource_type='pipeline' AND p.resource_id=o.pipeline_id WHERE o.company_id=e.company_id AND o.contact_id=private.commercial_uuid(e.entity_id::text) AND o.deleted_at IS NULL) THEN UPDATE public.automation_enrollments SET commercial_unresolved=true WHERE id=e.id;
  END IF;
 END LOOP;
END $$;
