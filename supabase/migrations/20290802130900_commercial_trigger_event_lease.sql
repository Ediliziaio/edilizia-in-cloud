-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- A private durable claim distinguishes in-flight events from final outcomes.
-- Keep processed=true during a lease so old deployed workers cannot claim it.
-- Reclaim only rows backed by an expired lease, never historical processed rows.
CREATE TABLE private.commercial_trigger_leases(
 event_id uuid PRIMARY KEY REFERENCES public.automation_trigger_events(id) ON DELETE CASCADE,
 company_id uuid NOT NULL,token uuid NOT NULL,lease_until timestamptz NOT NULL
);
ALTER TABLE private.commercial_trigger_leases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_trigger_leases FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON private.commercial_trigger_leases TO service_role;
GRANT USAGE ON SCHEMA private TO service_role;
CREATE OR REPLACE FUNCTION public.commercial_automation_trigger_candidates(p_limit integer DEFAULT 100)
RETURNS SETOF public.automation_trigger_events LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT e.* FROM public.automation_trigger_events e LEFT JOIN private.commercial_trigger_leases l ON l.event_id=e.id AND l.company_id=e.company_id
 WHERE (e.next_attempt_at IS NULL OR e.next_attempt_at<=now())
 AND ((NOT e.processed AND l.event_id IS NULL) OR l.lease_until<=now())
 ORDER BY e.created_at,e.id LIMIT greatest(1,least(coalesce(p_limit,100),100));
$$;
CREATE FUNCTION public.commercial_automation_trigger_claim(p_company uuid,p_event uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE event public.automation_trigger_events;lease private.commercial_trigger_leases;
BEGIN
 IF p_token IS NULL THEN RETURN false;END IF;
 SELECT * INTO event FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR event.next_attempt_at>clock_timestamp() THEN RETURN false;END IF;
 SELECT * INTO lease FROM private.commercial_trigger_leases WHERE event_id=p_event AND company_id=p_company FOR UPDATE;
 IF FOUND AND lease.lease_until>clock_timestamp() OR NOT FOUND AND event.processed THEN RETURN false;END IF;
 UPDATE public.automation_trigger_events SET processed=true WHERE id=p_event AND company_id=p_company;
 INSERT INTO private.commercial_trigger_leases(event_id,company_id,token,lease_until)
 VALUES(p_event,p_company,p_token,clock_timestamp()+interval '10 minutes')
 ON CONFLICT(event_id) DO UPDATE SET token=EXCLUDED.token,lease_until=EXCLUDED.lease_until;
 RETURN true;
END $$;
CREATE FUNCTION public.commercial_automation_trigger_renew(p_company uuid,p_event uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE changed boolean;
BEGIN
 PERFORM 1 FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 UPDATE private.commercial_trigger_leases SET lease_until=clock_timestamp()+interval '10 minutes'
 WHERE event_id=p_event AND company_id=p_company AND token=p_token AND lease_until>clock_timestamp() RETURNING true INTO changed;
 RETURN coalesce(changed,false);
END $$;
CREATE FUNCTION public.commercial_automation_trigger_finish(p_company uuid,p_event uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE changed boolean;
BEGIN
 PERFORM 1 FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 DELETE FROM private.commercial_trigger_leases WHERE event_id=p_event AND company_id=p_company AND token=p_token AND lease_until>clock_timestamp() RETURNING true INTO changed;
 IF NOT coalesce(changed,false) THEN RETURN false;END IF;
 UPDATE public.automation_trigger_events SET processed=true WHERE id=p_event AND company_id=p_company;
 RETURN true;
END $$;
CREATE FUNCTION public.commercial_automation_trigger_retry(p_company uuid,p_event uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE changed boolean;
BEGIN
 PERFORM 1 FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 DELETE FROM private.commercial_trigger_leases WHERE event_id=p_event AND company_id=p_company AND token=p_token AND lease_until>clock_timestamp() RETURNING true INTO changed;
 IF NOT coalesce(changed,false) THEN RETURN false;END IF;
 UPDATE public.automation_trigger_events e SET processed=false,retry_attempts=e.retry_attempts+1,
 next_attempt_at=clock_timestamp()+make_interval(secs=>least(3600,120*power(2,least(e.retry_attempts,5))::integer))
 WHERE e.id=p_event AND e.company_id=p_company;
 RETURN true;
END $$;
-- The un-fenced intermediate API must not be callable after this upgrade.
DROP FUNCTION public.commercial_automation_trigger_retry(uuid,uuid);
REVOKE ALL ON FUNCTION public.commercial_automation_trigger_claim(uuid,uuid,uuid),public.commercial_automation_trigger_renew(uuid,uuid,uuid),public.commercial_automation_trigger_finish(uuid,uuid,uuid),public.commercial_automation_trigger_retry(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_trigger_claim(uuid,uuid,uuid),public.commercial_automation_trigger_renew(uuid,uuid,uuid),public.commercial_automation_trigger_finish(uuid,uuid,uuid),public.commercial_automation_trigger_retry(uuid,uuid,uuid) TO service_role;
-- A processed-row retention sweep must not erase the only recovery evidence.
-- Foreign-key cascades (for example deleting a company) retain their semantics.
CREATE FUNCTION private.commercial_trigger_preserve_leased() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF pg_trigger_depth()=1 AND EXISTS(SELECT 1 FROM private.commercial_trigger_leases WHERE event_id=OLD.id) THEN RETURN NULL;END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION private.commercial_trigger_preserve_leased() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_trigger_preserve_leased BEFORE DELETE ON public.automation_trigger_events FOR EACH ROW EXECUTE FUNCTION private.commercial_trigger_preserve_leased();
-- A stale old worker's catch must not make an active new claim visible to
-- another old worker. The fenced retry deletes its private lease first.
CREATE FUNCTION private.commercial_trigger_keep_claimed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.processed AND NOT NEW.processed AND EXISTS(SELECT 1 FROM private.commercial_trigger_leases WHERE event_id=OLD.id) THEN NEW.processed:=true;END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.commercial_trigger_keep_claimed() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER commercial_trigger_keep_claimed BEFORE UPDATE OF processed ON public.automation_trigger_events FOR EACH ROW EXECUTE FUNCTION private.commercial_trigger_keep_claimed();
-- One atomic receipt per persisted source event and flow. Re-entry settings
-- still apply to distinct events, never to a retry of the same event.
CREATE TABLE private.commercial_trigger_flow_receipts(
 event_id uuid NOT NULL REFERENCES public.automation_trigger_events(id) ON DELETE CASCADE,
 flow_id uuid NOT NULL,company_id uuid NOT NULL,outcome jsonb NOT NULL,
 PRIMARY KEY(event_id,flow_id)
);
ALTER TABLE private.commercial_trigger_flow_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_trigger_flow_receipts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON private.commercial_trigger_flow_receipts TO service_role;
CREATE FUNCTION public.commercial_automation_trigger_enroll(p_company uuid,p_event uuid,p_token uuid,p_flow uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE event public.automation_trigger_events;flow public.automation_flows;node public.automation_nodes;
 receipt jsonb;authz jsonb;scope jsonb;payload jsonb;enrollment uuid;edge record;has_edges boolean:=false;reentry boolean;result jsonb;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company FOR SHARE;
 SELECT * INTO event FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM private.commercial_trigger_leases WHERE event_id=p_event AND company_id=p_company AND token=p_token AND lease_until>clock_timestamp()) THEN RAISE EXCEPTION 'Stale trigger lease' USING ERRCODE='42501';END IF;
 SELECT outcome INTO receipt FROM private.commercial_trigger_flow_receipts WHERE event_id=p_event AND flow_id=p_flow AND company_id=p_company;
 IF FOUND THEN RETURN receipt||jsonb_build_object('enrolled',false,'duplicate',true);END IF;
 SELECT * INTO flow FROM public.automation_flows WHERE id=p_flow AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR flow.status<>'published' OR flow.deleted_at IS NOT NULL OR flow.version IS DISTINCT FROM (p_input->>'flow_version')::integer OR coalesce(nullif(flow.config_json,'null'),'{}') IS DISTINCT FROM coalesce(nullif(p_input->'flow_config','null'),'{}') THEN RAISE EXCEPTION 'Trigger flow changed' USING ERRCODE='42501';END IF;
 SELECT * INTO node FROM public.automation_nodes WHERE id=(p_input->>'trigger_node')::uuid AND company_id=p_company AND flow_id=p_flow AND node_type='trigger' FOR SHARE;
 IF NOT FOUND OR coalesce(nullif(node.config_json,'null'),'{}') IS DISTINCT FROM coalesce(nullif(p_input->'trigger_config','null'),'{}') THEN RAISE EXCEPTION 'Trigger node changed' USING ERRCODE='42501';END IF;
 authz:=public.commercial_event_scope(p_company,coalesce(event.entity_type,'contact'),event.entity_id,event.payload,p_event);scope:=coalesce(authz->'scope','null');
 IF authz->>'valid' IS DISTINCT FROM 'true' OR scope IS DISTINCT FROM coalesce(p_input->'scope','null') OR NOT coalesce(public.commercial_automation_candidates(p_company,ARRAY[p_flow],scope) @> jsonb_build_array(p_flow),false) THEN RAISE EXCEPTION 'Trigger source revoked' USING ERRCODE='42501';END IF;
 payload:=public.commercial_automation_payload(p_company,p_flow,scope,p_input->'payload');
 IF payload IS DISTINCT FROM p_input->'payload' THEN RAISE EXCEPTION 'Trigger payload authorization changed' USING ERRCODE='42501';END IF;
 reentry:=coalesce(to_jsonb(flow)->'allow_reentry'='true'::jsonb,false) OR coalesce(flow.config_json->'settings'->'enable_reenrollment'='true'::jsonb,false) OR coalesce(node.config_json->'allow_re_enrollment'='true'::jsonb,false);
 IF EXISTS(SELECT 1 FROM public.automation_enrollments e WHERE e.company_id=p_company AND e.flow_id=p_flow AND e.entity_id=event.entity_id AND (e.status IN('active','waiting','paused') OR NOT reentry AND e.status='completed')) THEN
  result:=jsonb_build_object('enrolled',false,'blocked',true);
 ELSE
  INSERT INTO public.automation_enrollments(company_id,flow_id,entity_id,entity_type,flow_version,status,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(p_company,p_flow,event.entity_id,coalesce(event.entity_type,'contact'),flow.version,'active',(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid) RETURNING id INTO enrollment;
  FOR edge IN SELECT c.to_node_id,c.label FROM public.automation_connections c JOIN public.automation_nodes target ON target.id=c.to_node_id AND target.flow_id=p_flow AND target.company_id=p_company
   WHERE c.company_id=p_company AND c.flow_id=p_flow AND c.from_node_id=node.id LOOP
   has_edges:=true;
   INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
   VALUES(p_company,p_flow,enrollment,edge.to_node_id,event.entity_id,coalesce(event.entity_type,'contact'),'pending',clock_timestamp(),jsonb_build_object('source_event_id',p_event,'_commercial_scope',scope,'payload',payload||jsonb_build_object('_commercial_scope',scope,'id',coalesce(payload->'id',to_jsonb(event.entity_id))),'branch',edge.label),(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid);
  END LOOP;
  -- A dangling edge is corruption, not a leaf: never commit an enrollment
  -- after silently dropping its first executable node.
  IF (SELECT count(*) FROM public.automation_connections WHERE company_id=p_company AND flow_id=p_flow AND from_node_id=node.id)<>(SELECT count(*) FROM public.automation_connections c JOIN public.automation_nodes target ON target.id=c.to_node_id AND target.flow_id=p_flow AND target.company_id=p_company WHERE c.company_id=p_company AND c.flow_id=p_flow AND c.from_node_id=node.id) THEN RAISE EXCEPTION 'Trigger entry node unavailable';END IF;
  INSERT INTO public.flow_execution_runs(company_id,flow_id,enrollment_id,trigger_type,trigger_data,status,ended_at,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(p_company,p_flow,enrollment,event.trigger_event,jsonb_build_object('entity_id',event.entity_id,'entity_type',event.entity_type,'payload',payload),CASE WHEN has_edges THEN 'running' ELSE 'completed' END,CASE WHEN has_edges THEN NULL ELSE clock_timestamp() END,(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid);
  IF to_regclass('public.automation_execution_log') IS NOT NULL THEN
   EXECUTE 'INSERT INTO public.automation_execution_log(company_id,flow_id,enrollment_id,node_id,node_type,status,input_json,output_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id) VALUES($1,$2,$3,$4,''trigger'',''success'',$5,''{"enrolled":true}'',$6,$7,$8)'
   USING p_company,p_flow,enrollment,node.id,jsonb_build_object('trigger_event',event.trigger_event,'entity_id',event.entity_id,'payload',payload),(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid;
  END IF;
  IF NOT has_edges THEN UPDATE public.automation_enrollments SET status='completed',updated_at=clock_timestamp() WHERE id=enrollment AND company_id=p_company;END IF;
  result:=jsonb_build_object('enrolled',true,'enrollment_id',enrollment);
 END IF;
 INSERT INTO private.commercial_trigger_flow_receipts(event_id,flow_id,company_id,outcome) VALUES(p_event,p_flow,p_company,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_trigger_enroll(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_trigger_enroll(uuid,uuid,uuid,uuid,jsonb) TO service_role;
