-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- A wait is claimed, branched and finalized in one transaction. A lost HTTP
-- response can be replayed; a killed transaction leaves the original wait.
CREATE FUNCTION public.commercial_automation_resolve_wait(p_company uuid,p_wait uuid,p_event uuid DEFAULT NULL,p_timeout boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE w public.automation_queue; en public.automation_enrollments; ev public.automation_trigger_events;
 g jsonb; es jsonb; expected text; provider text; parent uuid; branch text; c record; sibling record;
 wait_ids uuid[]; queued integer:=0; stop boolean:=false; start_at timestamptz; done_status text;
BEGIN
 SELECT * INTO w FROM public.automation_queue WHERE id=p_wait AND company_id=p_company;
 IF NOT FOUND THEN RETURN jsonb_build_object('resolved',false);END IF;
 SELECT * INTO en FROM public.automation_enrollments WHERE id=w.enrollment_id AND company_id=p_company AND flow_id=w.flow_id FOR UPDATE;
 IF NOT FOUND OR en.status IS NULL OR en.status NOT IN('active','waiting') THEN RETURN jsonb_build_object('resolved',false);END IF;
 SELECT * INTO w FROM public.automation_queue WHERE id=p_wait AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR w.status IS DISTINCT FROM 'waiting' THEN RETURN jsonb_build_object('resolved',false);END IF;
 parent:=coalesce(private.commercial_uuid(w.context_json->>'wait_node_id'),w.current_node_id);
 IF parent IS NULL THEN RETURN jsonb_build_object('resolved',false);END IF;
 PERFORM 1 FROM public.automation_queue q WHERE q.company_id=p_company AND q.enrollment_id=en.id AND q.flow_id=w.flow_id AND q.status='waiting'
 AND coalesce(private.commercial_uuid(q.context_json->>'wait_node_id'),q.current_node_id)=parent AND q.execute_at IS NOT DISTINCT FROM w.execute_at
 AND NOT (q.context_json->>'whatsapp_wait_source_id' IS NOT NULL AND coalesce(nullif(q.context_json->>'waiting_for',''),q.context_json->>'await_event','') IN('company_whatsapp_locale_message_received','company_whatsapp_meta_message_received')) ORDER BY q.id FOR UPDATE;
 SELECT * INTO w FROM public.automation_queue WHERE id=p_wait AND company_id=p_company;
 IF w.status IS DISTINCT FROM 'waiting' THEN RETURN jsonb_build_object('resolved',false);END IF;
 -- Provider-bound waits keep their own immutable receipt/cursor protocol.
 IF w.context_json->>'whatsapp_wait_source_id' IS NOT NULL AND coalesce(nullif(w.context_json->>'waiting_for',''),w.context_json->>'await_event','') IN('company_whatsapp_locale_message_received','company_whatsapp_meta_message_received') THEN RETURN jsonb_build_object('resolved',false);END IF;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company FOR SHARE;
 -- Match trigger-enrollment order: source event precedes the flow lock.
 IF NOT coalesce(p_timeout,false) THEN
  SELECT * INTO ev FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('resolved',false);END IF;
 END IF;
 PERFORM 1 FROM public.automation_flows WHERE id=w.flow_id AND company_id=p_company AND status='published' AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('resolved',false);END IF;
 g:=public.commercial_automation_queue_guard(p_company,w.id);
 SELECT array_agg(q.id ORDER BY q.id) INTO wait_ids FROM public.automation_queue q WHERE q.company_id=p_company AND q.enrollment_id=en.id AND q.flow_id=w.flow_id AND q.status='waiting'
 AND coalesce(private.commercial_uuid(q.context_json->>'wait_node_id'),q.current_node_id)=parent AND q.execute_at IS NOT DISTINCT FROM w.execute_at
 AND NOT (q.context_json->>'whatsapp_wait_source_id' IS NOT NULL AND coalesce(nullif(q.context_json->>'waiting_for',''),q.context_json->>'await_event','') IN('company_whatsapp_locale_message_received','company_whatsapp_meta_message_received'));
 IF p_timeout THEN
  IF w.execute_at IS NULL OR w.execute_at>clock_timestamp() THEN RETURN jsonb_build_object('resolved',false);END IF;
  branch:='timeout';
 ELSE
  expected:=coalesce(nullif(w.context_json->>'waiting_for',''),w.context_json->>'await_event');
  IF expected IS NULL OR ev.entity_id IS DISTINCT FROM w.entity_id OR (CASE WHEN coalesce(ev.entity_type,'contact') IN('contact','marketing_contact') THEN 'contact' ELSE ev.entity_type END) IS DISTINCT FROM (CASE WHEN coalesce(w.entity_type,'contact') IN('contact','marketing_contact') THEN 'contact' ELSE w.entity_type END) OR ev.trigger_event IS DISTINCT FROM expected THEN RETURN jsonb_build_object('resolved',false);END IF;
  -- A replayed event cannot wake a later generic wait registration. Legacy
  -- compact fixtures/rows without this native column keep their old contract.
  IF to_jsonb(w)->>'created_at' IS NOT NULL AND ev.created_at<(to_jsonb(w)->>'created_at')::timestamptz THEN RETURN jsonb_build_object('resolved',false);END IF;
  es:=public.commercial_event_scope(p_company,coalesce(ev.entity_type,'contact'),ev.entity_id,coalesce(ev.payload,'{}'),ev.id);
  IF coalesce(es->>'valid','false')<>'true' OR es->'scope' IS DISTINCT FROM g->'scope' THEN RETURN jsonb_build_object('resolved',false);END IF;
  provider:=CASE expected WHEN 'company_whatsapp_locale_message_received' THEN 'openwa' WHEN 'company_whatsapp_meta_message_received' THEN 'meta' END;
  IF provider IS NOT NULL THEN
   IF ev.payload->>'redacted'='true' OR ev.payload->>'provider' IS DISTINCT FROM provider THEN RETURN jsonb_build_object('resolved',false);END IF;
   IF provider='openwa' AND (w.context_json->>'await_session_id' IS NULL OR w.context_json->>'await_session_id' IS DISTINCT FROM ev.payload->>'session_id') THEN RETURN jsonb_build_object('resolved',false);END IF;
   IF provider='meta' AND w.context_json->>'await_session_id' IS NOT NULL AND w.context_json->>'await_session_id' IS DISTINCT FROM coalesce(ev.payload->>'wa_number_id',ev.payload->>'session_id') THEN RETURN jsonb_build_object('resolved',false);END IF;
   IF NOT pg_catalog.pg_input_is_valid(coalesce(w.context_json->>'wait_started_at',''),'timestamp with time zone') THEN RETURN jsonb_build_object('resolved',false);END IF;
   start_at:=(w.context_json->>'wait_started_at')::timestamptz;
   IF ev.created_at<start_at THEN RETURN jsonb_build_object('resolved',false);END IF;
   stop:=coalesce((ev.payload->>'optout')::boolean,false);
  END IF;
  branch:='event';
 END IF;
 -- A permanently revoked source must not occupy the head of every timeout
 -- batch. Cancel only this registration; preserve independent parallel work.
 IF coalesce(g->>'allowed','false')<>'true' THEN
  UPDATE public.automation_queue SET status='cancelled',updated_at=clock_timestamp() WHERE id=ANY(wait_ids) AND company_id=p_company AND enrollment_id=en.id AND flow_id=w.flow_id AND status='waiting';
  IF NOT EXISTS(SELECT 1 FROM public.automation_queue WHERE company_id=p_company AND enrollment_id=en.id AND flow_id=w.flow_id AND status IN('pending','processing','waiting')) THEN
   UPDATE public.automation_enrollments SET status='canceled',updated_at=clock_timestamp() WHERE id=en.id AND company_id=p_company;
   UPDATE public.flow_execution_runs SET status='completed',ended_at=clock_timestamp() WHERE company_id=p_company AND enrollment_id=en.id AND status='running';
  END IF;
  RETURN jsonb_build_object('resolved',true,'branch','revoked','queued',0);
 END IF;
 IF stop THEN
  UPDATE public.automation_queue SET status='cancelled',updated_at=clock_timestamp() WHERE company_id=p_company AND flow_id=w.flow_id AND enrollment_id=en.id AND status IN('waiting','pending','processing');
  UPDATE public.automation_enrollments SET status='canceled',updated_at=clock_timestamp() WHERE id=en.id AND company_id=p_company;
  UPDATE public.flow_execution_runs SET status='completed',ended_at=clock_timestamp() WHERE company_id=p_company AND enrollment_id=en.id AND status='running';
  RETURN jsonb_build_object('resolved',true,'branch','optout','queued',0);
 END IF;
 IF p_timeout THEN
  FOR sibling IN SELECT q.* FROM public.automation_queue q WHERE q.id=ANY(wait_ids) AND q.company_id=p_company AND q.flow_id=w.flow_id AND q.enrollment_id=en.id ORDER BY q.id LOOP
   IF coalesce((sibling.context_json->>'terminal_wait')::boolean,false) THEN CONTINUE;END IF;
   IF sibling.entity_id IS DISTINCT FROM w.entity_id OR sibling.entity_type IS DISTINCT FROM w.entity_type OR coalesce(public.commercial_automation_queue_guard(p_company,sibling.id)->>'allowed','false')<>'true' THEN RAISE EXCEPTION 'Wait sibling source changed' USING ERRCODE='42501';END IF;
   PERFORM 1 FROM public.automation_nodes n WHERE n.id=sibling.current_node_id AND n.company_id=p_company AND n.flow_id=w.flow_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Wait target unavailable';END IF;
   INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
   VALUES(p_company,w.flow_id,en.id,sibling.current_node_id,w.entity_id,w.entity_type,'pending',clock_timestamp(),coalesce(sibling.context_json,'{}')||jsonb_build_object('timeout_fired',true),sibling.commercial_pipeline_id,sibling.commercial_calendar_id,sibling.commercial_opportunity_id);
   queued:=queued+1;
  END LOOP;
 ELSE
  FOR c IN SELECT a.to_node_id FROM public.automation_connections a WHERE a.company_id=p_company AND a.flow_id=w.flow_id AND a.from_node_id=private.commercial_uuid(w.context_json->>'wait_node_id')
   AND (a.label='event' OR (coalesce(a.label,'')='' AND NOT EXISTS(SELECT 1 FROM public.automation_connections labeled WHERE labeled.company_id=p_company AND labeled.flow_id=w.flow_id AND labeled.from_node_id=a.from_node_id AND labeled.label='event'))) LOOP
   PERFORM 1 FROM public.automation_nodes n WHERE n.id=c.to_node_id AND n.company_id=p_company AND n.flow_id=w.flow_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Wait target unavailable';END IF;
   INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
   VALUES(p_company,w.flow_id,en.id,c.to_node_id,w.entity_id,w.entity_type,'pending',clock_timestamp(),coalesce(w.context_json,'{}')||jsonb_build_object('branch','event','resolved_event',ev.trigger_event),w.commercial_pipeline_id,w.commercial_calendar_id,w.commercial_opportunity_id);
   queued:=queued+1;
  END LOOP;
 END IF;
 UPDATE public.automation_queue SET status=CASE WHEN p_timeout AND id=w.id THEN 'completed' ELSE 'cancelled' END,updated_at=clock_timestamp() WHERE id=ANY(wait_ids) AND company_id=p_company AND enrollment_id=en.id AND flow_id=w.flow_id AND status='waiting';
 UPDATE public.automation_enrollments SET status='active',updated_at=clock_timestamp() WHERE id=en.id AND company_id=p_company;
 IF NOT EXISTS(SELECT 1 FROM public.automation_queue WHERE company_id=p_company AND enrollment_id=en.id AND flow_id=w.flow_id AND status IN('pending','processing','waiting')) THEN
  done_status:=CASE WHEN coalesce(w.context_json->'payload'->'test_mode' NOT IN('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb),false) OR coalesce(w.context_json->'payload'->'dry_run' NOT IN('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb),false) THEN 'canceled' ELSE 'completed' END;
  UPDATE public.automation_enrollments SET status=done_status,updated_at=clock_timestamp() WHERE id=en.id AND company_id=p_company;
  UPDATE public.flow_execution_runs SET status='completed',ended_at=clock_timestamp() WHERE company_id=p_company AND enrollment_id=en.id AND status='running';
 END IF;
 RETURN jsonb_build_object('resolved',true,'branch',branch,'queued',queued);
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_resolve_wait(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_resolve_wait(uuid,uuid,uuid,boolean) TO service_role;
