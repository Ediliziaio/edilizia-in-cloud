-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Correct text identities without rewriting the existing authorization bodies.
DO $fix$
DECLARE signature regprocedure; body text; patched text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['public.commercial_automation_start_flow(uuid,uuid,uuid,uuid)'::regprocedure,'public.commercial_automation_stop_flow(uuid,uuid,uuid)'::regprocedure] LOOP
  body:=pg_get_functiondef(signature);
  patched:=replace(body,'entity_id=(q->>''entity_id'')::uuid','entity_id::text=(q->>''entity_id'')');
  patched:=replace(patched,'q->>''entity_type'',(q->>''entity_id'')::uuid','q->>''entity_type'',q->>''entity_id''');
  IF patched=body THEN RAISE EXCEPTION 'Missing cross-flow identity comparison in %',signature; END IF;
  EXECUTE patched;
 END LOOP;
END $fix$;

-- Cron/manual identities are deliberately text in the native automation schema.
-- They are not resource UUIDs; persisted payload references still pass through
-- the unchanged source-resolution and authorization checks below this line.
DO $identity$
DECLARE body text; patched text;
BEGIN
 body:=pg_get_functiondef('private.commercial_resolve_event_scope(uuid,text,text,jsonb)'::regprocedure);
 patched:=replace(body,'private.commercial_record_scope(p_company,p_type,private.commercial_uuid(p_id))','private.commercial_record_scope(p_company,p_type,CASE WHEN p_type IN(''manual'',''cron'') THEN NULL ELSE private.commercial_uuid(p_id) END)');
 IF patched=body THEN RAISE EXCEPTION 'Missing native event identity resolver'; END IF;
 EXECUTE patched;
END $identity$;

-- Invoker rights preserve the caller's existing message visibility. Both phone
-- identities are normalized BEFORE selecting a row, with no company-wide limit.
CREATE FUNCTION public.whatsapp_window_status(p_company_id uuid,p_phone text,p_wa_number_id uuid DEFAULT NULL,p_sender_phone text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE recipient text:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'); sender text; latest timestamptz;
BEGIN
 IF length(recipient) NOT BETWEEN 8 AND 15 THEN RETURN jsonb_build_object('open',false,'lastInboundAt',NULL); END IF;
 IF p_wa_number_id IS NOT NULL THEN
  SELECT phone_number_id INTO sender FROM public.ai_whatsapp_numbers WHERE id=p_wa_number_id AND company_id=p_company_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('open',false,'lastInboundAt',NULL); END IF;
 ELSE sender:=p_sender_phone; END IF;
 sender:=regexp_replace(coalesce(sender,''),'[^0-9]','','g');
 IF sender='' AND p_wa_number_id IS NULL THEN RETURN jsonb_build_object('open',false,'lastInboundAt',NULL); END IF;
 SELECT m.created_at INTO latest FROM public.whatsapp_messages m
 WHERE m.company_id=p_company_id AND m.direction='inbound' AND m.created_at>=now()-interval '24 hours'
  AND regexp_replace(coalesce(m.from_phone,''),'[^0-9]','','g')=recipient
  AND ((p_wa_number_id IS NOT NULL AND m.wa_number_id=p_wa_number_id)
   OR (m.wa_number_id IS NULL AND sender<>'' AND regexp_replace(coalesce(m.to_phone,''),'[^0-9]','','g')=sender))
 ORDER BY m.created_at DESC LIMIT 1;
 RETURN jsonb_build_object('open',latest IS NOT NULL,'lastInboundAt',latest);
END $$;
REVOKE ALL ON FUNCTION public.whatsapp_window_status(uuid,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.whatsapp_window_status(uuid,text,uuid,text) TO authenticated,service_role;
CREATE INDEX whatsapp_window_recipient_idx ON public.whatsapp_messages(company_id,(regexp_replace(coalesce(from_phone,''),'[^0-9]','','g')),created_at DESC) WHERE direction='inbound';

-- Resolve identities only through the persisted queue, never a caller's contact.
CREATE FUNCTION private.commercial_whatsapp_contact(p_company_id uuid,p_queue_id uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE q public.automation_queue; contact_id uuid; tab text;
BEGIN
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF q.entity_type IN('contact','marketing_contact') THEN RETURN private.commercial_uuid(q.entity_id); END IF;
 tab:=CASE q.entity_type WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NOT NULL THEN EXECUTE format('SELECT (to_jsonb(r)->>''contact_id'')::uuid FROM public.%I r WHERE id=$1 AND company_id=$2',tab) INTO contact_id USING private.commercial_uuid(q.entity_id),p_company_id; END IF;
 IF contact_id IS NULL THEN SELECT o.contact_id INTO contact_id FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(q.context_json->'_commercial_scope'->>'opportunity_id') AND o.company_id=p_company_id; END IF;
 RETURN contact_id;
END $$;
REVOKE ALL ON FUNCTION private.commercial_whatsapp_contact(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_whatsapp_contact(uuid,uuid) TO service_role;

-- Evidence is selected inside the current channel before it is reduced to a
-- boolean; a hidden/newer reply cannot hide a valid reply in the same channel.
CREATE FUNCTION public.commercial_automation_whatsapp_reply(p_company_id uuid,p_queue_id uuid,p_contact_id uuid,p_since timestamptz)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE guard jsonb; since_at timestamptz;
BEGIN
 guard:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);
 IF guard->>'allowed'<>'true' OR p_contact_id IS DISTINCT FROM private.commercial_whatsapp_contact(p_company_id,p_queue_id) THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501'; END IF;
 SELECT e.created_at INTO since_at FROM public.automation_queue q JOIN public.automation_enrollments e ON e.id=q.enrollment_id AND e.company_id=q.company_id AND e.flow_id=q.flow_id WHERE q.id=p_queue_id AND q.company_id=p_company_id;
 IF since_at IS NULL THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM public.whatsapp_messages m WHERE m.company_id=p_company_id AND m.contact_id=p_contact_id AND m.direction='inbound' AND NOT m.commercial_unresolved AND m.created_at>greatest(since_at,p_since) AND private.commercial_same_row_scope(p_company_id,to_jsonb(m),guard->'scope'))
 OR EXISTS(SELECT 1 FROM public.company_openwa_messages m WHERE m.company_id=p_company_id AND m.contact_id=p_contact_id AND m.direction='inbound' AND NOT m.commercial_unresolved AND m.status='received' AND m.created_at>greatest(since_at,p_since) AND private.commercial_same_row_scope(p_company_id,to_jsonb(m),guard->'scope'));
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_whatsapp_reply(uuid,uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_whatsapp_reply(uuid,uuid,uuid,timestamptz) TO service_role;

-- Only service RPCs can create/resolve these receipts. The cursor belongs to
-- a causal branch, not to the inbound event globally: independent flows and
-- explicit parallel branches may each react to the same reply.
CREATE TABLE private.commercial_whatsapp_wait_state (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 source_queue_id uuid PRIMARY KEY,
 enrollment_id uuid NOT NULL REFERENCES public.automation_enrollments(id) ON DELETE CASCADE,
 flow_id uuid NOT NULL REFERENCES public.automation_flows(id) ON DELETE CASCADE,
 waiting_ids uuid[] NOT NULL,
 provider text NOT NULL CHECK(provider IN('openwa','meta')),
 session_id uuid, sender_graph_id text, contact_id uuid NOT NULL,
 CHECK ((session_id IS NOT NULL AND sender_graph_id IS NULL) OR (provider='meta' AND session_id IS NULL AND sender_graph_id IS NOT NULL)),
 scope jsonb NOT NULL, start_at timestamptz NOT NULL, deadline timestamptz NOT NULL,
 after_event_id uuid, after_message_id uuid, after_at timestamptz, after_outcome text,
 outcome text CHECK(outcome IN('event','timeout','optout','revoked')),
 resolved_event_id uuid, resolved_message_id uuid, resolved_source_kind text, resolved_at timestamptz
);
ALTER TABLE private.commercial_whatsapp_wait_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_whatsapp_wait_state FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.commercial_whatsapp_wait_cancel(p_company_id uuid,p_wait_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w public.automation_queue;
BEGIN
 SELECT * INTO w FROM public.automation_queue WHERE id=p_wait_id AND company_id=p_company_id;
 UPDATE public.automation_queue SET status='cancelled',updated_at=now() WHERE company_id=p_company_id AND enrollment_id=w.enrollment_id AND flow_id=w.flow_id AND status='waiting' AND context_json->>'whatsapp_wait_source_id'=w.context_json->>'whatsapp_wait_source_id';
 UPDATE private.commercial_whatsapp_wait_state SET outcome='revoked',resolved_at=now() WHERE source_queue_id=private.commercial_uuid(w.context_json->>'whatsapp_wait_source_id') AND company_id=p_company_id AND outcome IS NULL;
 IF NOT EXISTS(SELECT 1 FROM public.automation_queue WHERE company_id=p_company_id AND enrollment_id=w.enrollment_id AND status IN('pending','processing','waiting')) THEN
  UPDATE public.automation_enrollments SET status='canceled',updated_at=now() WHERE id=w.enrollment_id AND company_id=p_company_id AND status IN('active','waiting');
  UPDATE public.flow_execution_runs SET status='completed',ended_at=now() WHERE company_id=p_company_id AND enrollment_id=w.enrollment_id AND status='running';
 END IF;
 RETURN jsonb_build_object('resolved',true,'branch','revoked');
END $$;
REVOKE ALL ON FUNCTION private.commercial_whatsapp_wait_cancel(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- One transactional path handles live events, historical replies and timeouts.
-- All competing workers lock enrollment first, then its waiting rows, so only
-- one branch can win. Reconciliation never dispatches general event triggers.
CREATE FUNCTION public.commercial_automation_whatsapp_wait(p_company_id uuid,p_wait_id uuid,p_timeout boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE w public.automation_queue; enrollment public.automation_enrollments; event record;
 state private.commercial_whatsapp_wait_state; cursor_key text; cursor_map jsonb;
 guard jsonb; scope jsonb; proof jsonb; expected text; provider text; session_id uuid; contact_id uuid; message jsonb;
 start_at timestamptz; matched boolean:=false; stop boolean:=false; parent uuid; branch text; connection record; count_next int:=0;
BEGIN
 SELECT * INTO w FROM public.automation_queue WHERE id=p_wait_id AND company_id=p_company_id;
 IF NOT FOUND OR private.commercial_uuid(w.context_json->>'whatsapp_wait_source_id') IS NULL THEN RETURN jsonb_build_object('resolved',false); END IF;
 SELECT * INTO enrollment FROM public.automation_enrollments WHERE id=w.enrollment_id AND company_id=p_company_id AND flow_id=w.flow_id FOR UPDATE;
 IF NOT FOUND OR enrollment.status NOT IN('active','waiting') THEN RETURN jsonb_build_object('resolved',false); END IF;
 -- Sibling timeout exits of the same wait are one logical wait.
 PERFORM 1 FROM public.automation_queue WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND flow_id=w.flow_id AND status='waiting' AND context_json->>'whatsapp_wait_source_id'=w.context_json->>'whatsapp_wait_source_id' ORDER BY id FOR UPDATE;
 SELECT * INTO w FROM public.automation_queue WHERE id=p_wait_id AND company_id=p_company_id;
 IF w.status<>'waiting' THEN RETURN jsonb_build_object('resolved',false); END IF;
 SELECT * INTO state FROM private.commercial_whatsapp_wait_state WHERE source_queue_id=private.commercial_uuid(w.context_json->>'whatsapp_wait_source_id') AND company_id=p_company_id AND enrollment_id=w.enrollment_id AND flow_id=w.flow_id AND w.id=ANY(waiting_ids) FOR UPDATE;
 IF NOT FOUND OR state.outcome IS NOT NULL THEN RETURN jsonb_build_object('resolved',false); END IF;
 expected:=coalesce(w.context_json->>'waiting_for',w.context_json->>'await_event');
 provider:=CASE expected WHEN 'company_whatsapp_locale_message_received' THEN 'openwa' WHEN 'company_whatsapp_meta_message_received' THEN 'meta' END;
 IF provider IS NULL THEN RAISE EXCEPTION 'Not a provider-specific wait'; END IF;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 PERFORM 1 FROM public.automation_flows WHERE id=w.flow_id AND company_id=p_company_id AND status='published' AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('resolved',false); END IF;
 guard:=public.commercial_automation_queue_guard(p_company_id,w.id);
 IF guard->>'allowed'<>'true' THEN RETURN private.commercial_whatsapp_wait_cancel(p_company_id,w.id); END IF;
 scope:=guard->'scope';
 IF scope IS DISTINCT FROM state.scope THEN RETURN private.commercial_whatsapp_wait_cancel(p_company_id,w.id); END IF;
 proof:=public.commercial_automation_render_fence(p_company_id,w.id);
 IF w.context_json->'whatsapp_wait_fence' IS DISTINCT FROM proof THEN RETURN private.commercial_whatsapp_wait_cancel(p_company_id,w.id); END IF;
 session_id:=state.session_id;
 start_at:=state.start_at;
 IF state.provider IS DISTINCT FROM provider THEN RETURN private.commercial_whatsapp_wait_cancel(p_company_id,w.id); END IF;
 parent:=private.commercial_uuid(w.context_json->>'wait_node_id');
 IF (session_id IS NULL AND state.sender_graph_id IS NULL) OR start_at IS NULL OR parent IS NULL THEN RETURN jsonb_build_object('resolved',false); END IF;
 IF provider='openwa' THEN
  PERFORM 1 FROM public.company_openwa_sessions s WHERE s.id=session_id AND s.company_id=p_company_id AND s.identity_verified AND s.revoked_at IS NULL AND NOT s.revocation_pending;
 ELSIF session_id IS NOT NULL THEN
  PERFORM 1 FROM public.ai_whatsapp_numbers n WHERE n.id=session_id AND n.company_id=p_company_id AND n.stato='active' AND n.webhook_verified AND n.deleted_at IS NULL;
 ELSE
  PERFORM 1 FROM public.messaging_whatsapp_config c WHERE c.company_id=p_company_id AND c.is_connected AND regexp_replace(coalesce(c.phone_number_id,''),'[^0-9]','','g')=state.sender_graph_id;
 END IF;
 IF NOT FOUND THEN RETURN private.commercial_whatsapp_wait_cancel(p_company_id,w.id); END IF;
 contact_id:=state.contact_id;
 IF contact_id IS NULL THEN RETURN jsonb_build_object('resolved',false); END IF;
 FOR event IN SELECT candidate.* FROM (
  SELECT e.id,e.created_at,e.trigger_event,e.payload,false AS legacy_source FROM public.automation_trigger_events e WHERE e.company_id=p_company_id AND e.entity_type='contact' AND e.entity_id::text=contact_id::text AND e.trigger_event=expected AND e.created_at>=start_at AND e.created_at<=state.deadline AND e.payload->>'provider'=provider AND e.payload->>'redacted' IS DISTINCT FROM 'true' AND NOT e.commercial_unresolved
  UNION ALL
  -- Legacy Meta does not emit a provider-specific event without a UUID sender.
  -- The persisted inbound row is the event proof: require the exact verified
  -- legacy Graph sender, contact and channel, and never redispatch a trigger.
  SELECT m.id,m.created_at,expected,jsonb_build_object('provider','meta','message_id',m.id,'optout',EXISTS(SELECT 1 FROM public.marketing_contacts c WHERE c.id=contact_id AND c.company_id=p_company_id AND (coalesce((to_jsonb(c)->>'optout_whatsapp')::boolean,false) OR coalesce((to_jsonb(c)->>'opt_out')::boolean,false)))),true
  FROM public.whatsapp_messages m WHERE provider='meta' AND state.sender_graph_id IS NOT NULL AND m.company_id=p_company_id AND m.contact_id=contact_id AND m.wa_number_id IS NULL AND m.direction='inbound' AND NOT m.commercial_unresolved AND regexp_replace(coalesce(m.to_phone,''),'[^0-9]','','g')=state.sender_graph_id AND m.created_at>=start_at AND m.created_at<=state.deadline
   AND NOT EXISTS(SELECT 1 FROM public.automation_trigger_events e WHERE e.company_id=p_company_id AND e.trigger_event=expected AND e.payload->>'message_id'=m.id::text)
 ) candidate ORDER BY candidate.created_at,candidate.id LOOP
  -- A previous reply is consumed only along this causal chain. A timeout is
  -- an exclusive time boundary; replies use time+ID so distinct tied events
  -- remain usable in their stable order.
  IF state.after_at IS NOT NULL AND (event.created_at<state.after_at OR (event.created_at=state.after_at AND (state.after_outcome='timeout' OR event.id<=state.after_event_id))) THEN CONTINUE; END IF;
  IF private.commercial_uuid(event.payload->>'message_id')=state.after_message_id THEN CONTINUE; END IF;
  IF session_id IS NOT NULL AND coalesce(event.payload->>'session_id',event.payload->>'wa_number_id') IS DISTINCT FROM session_id::text THEN CONTINUE; END IF;
  IF provider='meta' AND event.payload->>'wa_number_id' IS NOT NULL AND event.payload->>'wa_number_id' IS DISTINCT FROM session_id::text THEN CONTINUE; END IF;
  IF NOT event.legacy_source THEN
   guard:=public.commercial_event_scope(p_company_id,'contact',contact_id::text,event.payload,event.id);
   IF guard->>'valid'<>'true' OR guard->'scope' IS DISTINCT FROM scope THEN CONTINUE; END IF;
  END IF;
  IF provider='openwa' THEN
   SELECT to_jsonb(m) INTO message FROM public.company_openwa_messages m WHERE m.id=private.commercial_uuid(event.payload->>'message_id') AND m.company_id=p_company_id AND m.contact_id=contact_id AND m.session_id=session_id AND m.direction='inbound' AND NOT m.commercial_unresolved AND m.status='received' AND m.created_at>=start_at AND m.created_at<=state.deadline;
  ELSE
   SELECT to_jsonb(m) INTO message FROM public.whatsapp_messages m WHERE m.id=private.commercial_uuid(event.payload->>'message_id') AND m.company_id=p_company_id AND m.contact_id=contact_id AND ((session_id IS NOT NULL AND m.wa_number_id=session_id) OR (session_id IS NULL AND m.wa_number_id IS NULL AND regexp_replace(coalesce(m.to_phone,''),'[^0-9]','','g')=state.sender_graph_id)) AND m.direction='inbound' AND NOT m.commercial_unresolved AND m.created_at>=start_at AND m.created_at<=state.deadline;
  END IF;
  IF message IS NULL OR NOT private.commercial_same_row_scope(p_company_id,message,scope) THEN CONTINUE; END IF;
  matched:=true;stop:=coalesce((event.payload->>'optout')::boolean,false);EXIT;
 END LOOP;
 IF NOT matched AND (NOT p_timeout OR state.deadline>now()) THEN UPDATE public.automation_queue SET updated_at=now() WHERE id=w.id; RETURN jsonb_build_object('resolved',false); END IF;
 branch:=CASE WHEN matched THEN 'event' ELSE 'timeout' END;
 UPDATE private.commercial_whatsapp_wait_state SET outcome=CASE WHEN stop THEN 'optout' ELSE branch END,resolved_event_id=CASE WHEN matched THEN event.id END,resolved_message_id=CASE WHEN matched THEN private.commercial_uuid(message->>'id') END,resolved_source_kind=CASE WHEN matched THEN CASE WHEN event.legacy_source THEN 'message' ELSE 'event' END END,resolved_at=CASE WHEN matched THEN event.created_at ELSE state.deadline END WHERE source_queue_id=state.source_queue_id;
 cursor_key:=provider||':'||coalesce(session_id::text,'legacy:'||state.sender_graph_id)||':'||md5(scope::text);
 cursor_map:=coalesce(w.context_json->'whatsapp_wait_cursors','{}')||jsonb_build_object(cursor_key,jsonb_build_object('source_queue_id',state.source_queue_id,'event_id',CASE WHEN matched THEN event.id END,'message_id',CASE WHEN matched THEN private.commercial_uuid(message->>'id') END,'kind',CASE WHEN matched THEN CASE WHEN event.legacy_source THEN 'message' ELSE 'event' END END,'at',CASE WHEN matched THEN event.created_at ELSE state.deadline END,'outcome',branch));
 UPDATE public.automation_queue SET status='cancelled',updated_at=now() WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND flow_id=w.flow_id AND status='waiting' AND context_json->>'whatsapp_wait_source_id'=w.context_json->>'whatsapp_wait_source_id';
 IF stop THEN
  UPDATE public.automation_enrollments SET status='canceled',updated_at=now() WHERE id=enrollment.id;
  UPDATE public.automation_queue SET status='cancelled',updated_at=now() WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND status IN('pending','processing','waiting');
  UPDATE public.flow_execution_runs SET status='completed',ended_at=now() WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND status='running';
  RETURN jsonb_build_object('resolved',true,'branch','optout');
 END IF;
 FOR connection IN SELECT c.to_node_id FROM public.automation_connections c WHERE c.company_id=p_company_id AND c.flow_id=w.flow_id AND c.from_node_id=parent AND (c.label=branch OR (coalesce(c.label,'')='' AND NOT EXISTS(SELECT 1 FROM public.automation_connections labeled WHERE labeled.company_id=p_company_id AND labeled.flow_id=w.flow_id AND labeled.from_node_id=parent AND labeled.label=branch))) LOOP
  INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(p_company_id,w.flow_id,enrollment.id,connection.to_node_id,w.entity_id,w.entity_type,'pending',now(),(w.context_json-ARRAY['whatsapp_wait_fence','waiting_for','await_event','terminal_wait'])||jsonb_build_object('whatsapp_wait_cursors',cursor_map,'branch',branch,'resolved_event',CASE WHEN matched THEN event.trigger_event END,'resolved_event_id',CASE WHEN matched THEN event.id END,'timeout_fired',NOT matched),w.commercial_pipeline_id,w.commercial_calendar_id,w.commercial_opportunity_id);
  count_next:=count_next+1;
 END LOOP;
 UPDATE public.automation_enrollments SET status='active',updated_at=now() WHERE id=enrollment.id;
 IF NOT EXISTS(SELECT 1 FROM public.automation_queue WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND status IN('pending','processing','waiting')) THEN
  UPDATE public.automation_enrollments SET status='completed',updated_at=now() WHERE id=enrollment.id;
  UPDATE public.flow_execution_runs SET status='completed',ended_at=now() WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND status='running';
 END IF;
 RETURN jsonb_build_object('resolved',true,'branch',branch,'queued',count_next);
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_whatsapp_wait(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_whatsapp_wait(uuid,uuid,boolean) TO service_role;

CREATE FUNCTION public.commercial_automation_begin_whatsapp_wait(p_company_id uuid,p_queue_id uuid,p_fence jsonb,p_wait jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE q public.automation_queue; enrollment public.automation_enrollments; node public.automation_nodes; guard jsonb;
 previous private.commercial_whatsapp_wait_state; cursor jsonb; cursor_key text; cursor_source uuid;
 provider text; expected text; session_id uuid; sender_graph_id text; contact_id uuid; sent_id uuid; start_at timestamptz; deadline timestamptz;
 row_id uuid; ids uuid[]:='{}'; target record; ctx jsonb; outcomes jsonb:='[]'; timeout_days numeric;
BEGIN
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wait source unavailable'; END IF;
 SELECT * INTO enrollment FROM public.automation_enrollments WHERE id=q.enrollment_id AND company_id=p_company_id AND flow_id=q.flow_id FOR UPDATE;
 IF NOT FOUND OR enrollment.status NOT IN('active','waiting') THEN RETURN jsonb_build_object('registered',false); END IF;
 SELECT * INTO q FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id FOR UPDATE;
 IF q.status<>'processing' THEN RETURN jsonb_build_object('registered',false); END IF;
 -- A retried registration never creates a second logical wait, even if its first
 -- registration already consumed a reply and cancelled all timeout exits.
 SELECT array_agg(id) INTO ids FROM public.automation_queue WHERE company_id=p_company_id AND enrollment_id=enrollment.id AND flow_id=q.flow_id AND context_json->>'whatsapp_wait_source_id'=q.id::text;
 IF coalesce(cardinality(ids),0)>0 THEN RETURN jsonb_build_object('registered',true,'duplicate',true); END IF;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company_id FOR SHARE;
 PERFORM 1 FROM public.automation_flows WHERE id=q.flow_id AND company_id=p_company_id AND status='published' AND deleted_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Wait flow unavailable' USING ERRCODE='42501'; END IF;
 IF public.commercial_automation_render_fence(p_company_id,q.id) IS DISTINCT FROM p_fence THEN RAISE EXCEPTION 'Wait render proof changed' USING ERRCODE='42501'; END IF;
 guard:=public.commercial_automation_queue_guard(p_company_id,q.id);
 SELECT * INTO node FROM public.automation_nodes WHERE id=q.current_node_id AND flow_id=q.flow_id AND company_id=p_company_id;
 expected:=p_wait->>'await_event';provider:=CASE expected WHEN 'company_whatsapp_locale_message_received' THEN 'openwa' WHEN 'company_whatsapp_meta_message_received' THEN 'meta' END;
 IF provider IS NULL OR coalesce(node.config_json->>'action_type',node.config_json->>'item_id') IS DISTINCT FROM 'wait_for_event' OR node.config_json->>'await_event' IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Wait node changed'; END IF;
 session_id:=private.commercial_uuid(p_wait->>'await_session_id');sender_graph_id:=CASE WHEN session_id IS NULL THEN nullif(regexp_replace(coalesce(p_wait->>'await_sender_graph_id',''),'[^0-9]','','g'),'') END;sent_id:=private.commercial_uuid(p_wait->>'sent_message_id');timeout_days:=(p_wait->>'timeout_days')::numeric;
 IF (session_id IS NULL AND (provider<>'meta' OR sender_graph_id IS NULL OR sent_id IS NULL)) OR timeout_days IS NULL OR timeout_days<=0 OR timeout_days>365 THEN RAISE EXCEPTION 'Invalid provider wait'; END IF;
 IF sent_id IS NOT NULL AND (sent_id IS DISTINCT FROM private.commercial_uuid(q.context_json->'whatsapp_last_send'->>'message_id') OR session_id IS DISTINCT FROM private.commercial_uuid(q.context_json->'whatsapp_last_send'->>'session_id') OR provider IS DISTINCT FROM q.context_json->'whatsapp_last_send'->>'provider' OR sender_graph_id IS DISTINCT FROM nullif(q.context_json->'whatsapp_last_send'->>'sender_graph_id','')) THEN RAISE EXCEPTION 'Wait receipt is not the persisted previous send'; END IF;
 contact_id:=private.commercial_whatsapp_contact(p_company_id,q.id);
 IF contact_id IS NULL THEN RAISE EXCEPTION 'Wait contact unavailable'; END IF;
 start_at:=now();
 IF sent_id IS NOT NULL THEN
  IF provider='openwa' THEN
   SELECT m.created_at INTO start_at FROM public.company_openwa_messages m JOIN public.company_openwa_jobs j ON j.id=m.request_id AND j.company_id=m.company_id JOIN public.automation_queue sent_queue ON sent_queue.id=j.source_queue_id AND sent_queue.company_id=j.company_id WHERE m.id=sent_id AND m.company_id=p_company_id AND m.contact_id=contact_id AND m.session_id=session_id AND m.direction='outbound' AND m.status IN('sent','delivered','read') AND sent_queue.id<>q.id AND sent_queue.flow_id=q.flow_id AND sent_queue.enrollment_id=q.enrollment_id AND sent_queue.status='completed' AND private.commercial_same_row_scope(p_company_id,to_jsonb(m),guard->'scope');
  ELSIF session_id IS NOT NULL THEN
   SELECT m.created_at INTO start_at FROM public.whatsapp_messages m JOIN public.automation_queue sent_queue ON sent_queue.id=m.commercial_source_queue_id AND sent_queue.company_id=m.company_id WHERE m.id=sent_id AND m.company_id=p_company_id AND m.contact_id=contact_id AND m.wa_number_id=session_id AND m.direction='outbound' AND sent_queue.id<>q.id AND sent_queue.flow_id=q.flow_id AND sent_queue.enrollment_id=q.enrollment_id AND sent_queue.status='completed' AND private.commercial_same_row_scope(p_company_id,to_jsonb(m),guard->'scope');
  ELSE
   SELECT m.created_at INTO start_at FROM public.whatsapp_messages m JOIN public.automation_queue sent_queue ON sent_queue.id=m.commercial_source_queue_id AND sent_queue.company_id=m.company_id WHERE m.id=sent_id AND m.company_id=p_company_id AND m.contact_id=contact_id AND m.wa_number_id IS NULL AND regexp_replace(coalesce(m.from_phone,''),'[^0-9]','','g')=sender_graph_id AND EXISTS(SELECT 1 FROM public.messaging_whatsapp_config legacy WHERE legacy.company_id=p_company_id AND legacy.is_connected AND regexp_replace(coalesce(legacy.phone_number_id,''),'[^0-9]','','g')=sender_graph_id) AND m.direction='outbound' AND sent_queue.id<>q.id AND sent_queue.flow_id=q.flow_id AND sent_queue.enrollment_id=q.enrollment_id AND sent_queue.status='completed' AND private.commercial_same_row_scope(p_company_id,to_jsonb(m),guard->'scope');
  END IF;
  IF start_at IS NULL THEN RAISE EXCEPTION 'Original send proof unavailable'; END IF;
 END IF;
 deadline:=now()+timeout_days*interval '1 day';guard:=public.commercial_automation_queue_guard(p_company_id,q.id);
 IF q.context_json->'whatsapp_wait_cursors' IS NOT NULL AND jsonb_typeof(q.context_json->'whatsapp_wait_cursors')<>'object' THEN RAISE EXCEPTION 'Invalid wait cursor map'; END IF;
 cursor_key:=provider||':'||coalesce(session_id::text,'legacy:'||sender_graph_id)||':'||md5((guard->'scope')::text);
 cursor:=q.context_json->'whatsapp_wait_cursors'->cursor_key;
 cursor_source:=coalesce(private.commercial_uuid(cursor->>'source_queue_id'),private.commercial_uuid(q.context_json->>'whatsapp_wait_source_id'));
 IF cursor_source IS NOT NULL THEN
  SELECT prior.* INTO previous FROM private.commercial_whatsapp_wait_state prior WHERE prior.source_queue_id=cursor_source AND prior.company_id=p_company_id AND prior.enrollment_id=q.enrollment_id AND prior.flow_id=q.flow_id AND prior.provider=provider AND prior.session_id IS NOT DISTINCT FROM session_id AND prior.sender_graph_id IS NOT DISTINCT FROM sender_graph_id AND prior.contact_id=contact_id AND prior.scope IS NOT DISTINCT FROM guard->'scope' AND prior.outcome IN('event','timeout');
  IF cursor IS NOT NULL AND (NOT FOUND OR previous.resolved_event_id IS DISTINCT FROM private.commercial_uuid(cursor->>'event_id') OR previous.resolved_message_id IS DISTINCT FROM private.commercial_uuid(cursor->>'message_id') OR previous.resolved_source_kind IS DISTINCT FROM cursor->>'kind' OR previous.resolved_at IS DISTINCT FROM (cursor->>'at')::timestamptz OR previous.outcome IS DISTINCT FROM cursor->>'outcome') THEN RAISE EXCEPTION 'Wait cursor source unavailable'; END IF;
 END IF;
 ctx:=q.context_json||jsonb_build_object('await_event',expected,'waiting_for',expected,'await_provider',provider,'await_session_id',session_id,'await_sender_graph_id',sender_graph_id,'wait_started_at',start_at,'wait_node_id',q.current_node_id,'whatsapp_wait_source_id',q.id,'whatsapp_wait_contact_id',contact_id);
 IF NOT EXISTS(SELECT 1 FROM public.automation_connections WHERE company_id=p_company_id AND flow_id=q.flow_id AND from_node_id=q.current_node_id) THEN RETURN jsonb_build_object('registered',false); END IF;
 UPDATE public.automation_enrollments SET status='waiting',updated_at=now() WHERE id=enrollment.id;
 FOR target IN SELECT c.to_node_id FROM public.automation_connections c WHERE c.company_id=p_company_id AND c.flow_id=q.flow_id AND c.from_node_id=q.current_node_id AND (c.label='timeout' OR (coalesce(c.label,'')='' AND NOT EXISTS(SELECT 1 FROM public.automation_connections labeled WHERE labeled.company_id=p_company_id AND labeled.flow_id=q.flow_id AND labeled.from_node_id=q.current_node_id AND labeled.label='timeout'))) LOOP
  INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(p_company_id,q.flow_id,enrollment.id,target.to_node_id,q.entity_id,q.entity_type,'waiting',deadline,ctx||jsonb_build_object('branch','timeout'),private.commercial_uuid(guard->'scope'->>'pipeline_id'),private.commercial_uuid(guard->'scope'->>'calendar_id'),private.commercial_uuid(guard->'scope'->>'opportunity_id')) RETURNING id INTO row_id;
  ids:=array_append(coalesce(ids,'{}'),row_id);
 END LOOP;
 IF coalesce(cardinality(ids),0)=0 THEN
  INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(p_company_id,q.flow_id,enrollment.id,q.current_node_id,q.entity_id,q.entity_type,'waiting',deadline,ctx||jsonb_build_object('branch','timeout','terminal_wait',true),private.commercial_uuid(guard->'scope'->>'pipeline_id'),private.commercial_uuid(guard->'scope'->>'calendar_id'),private.commercial_uuid(guard->'scope'->>'opportunity_id')) RETURNING id INTO row_id;
  ids:=ARRAY[row_id];
 END IF;
 FOREACH row_id IN ARRAY ids LOOP
  UPDATE public.automation_queue SET context_json=context_json||jsonb_build_object('whatsapp_wait_fence',public.commercial_automation_render_fence(p_company_id,row_id)) WHERE id=row_id;
 END LOOP;
 INSERT INTO private.commercial_whatsapp_wait_state(company_id,source_queue_id,enrollment_id,flow_id,waiting_ids,provider,session_id,sender_graph_id,contact_id,scope,start_at,deadline,after_event_id,after_message_id,after_at,after_outcome)
 VALUES(p_company_id,q.id,enrollment.id,q.flow_id,ids,provider,session_id,sender_graph_id,contact_id,guard->'scope',start_at,deadline,previous.resolved_event_id,previous.resolved_message_id,previous.resolved_at,previous.outcome);
 FOREACH row_id IN ARRAY ids LOOP outcomes:=outcomes||jsonb_build_array(public.commercial_automation_whatsapp_wait(p_company_id,row_id,false)); END LOOP;
 RETURN jsonb_build_object('registered',true,'outcomes',outcomes);
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_begin_whatsapp_wait(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_begin_whatsapp_wait(uuid,uuid,jsonb,jsonb) TO service_role;
CREATE INDEX commercial_whatsapp_wait_events_idx ON public.automation_trigger_events(company_id,entity_id,trigger_event,created_at,id)
WHERE trigger_event IN('company_whatsapp_locale_message_received','company_whatsapp_meta_message_received');
