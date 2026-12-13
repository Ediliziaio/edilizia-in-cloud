-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Authorized direct/manual requests become durable source events. Their
-- caller identity is supplied by the authenticated server, never the payload.
CREATE TABLE private.commercial_direct_trigger_requests(
 company_id uuid NOT NULL,request_key uuid NOT NULL,actor_id uuid,
 event_id uuid NOT NULL UNIQUE REFERENCES public.automation_trigger_events(id) ON DELETE CASCADE,
 flow_id uuid,identity jsonb NOT NULL,PRIMARY KEY(company_id,request_key)
);
ALTER TABLE private.commercial_direct_trigger_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_direct_trigger_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON private.commercial_direct_trigger_requests TO service_role;
CREATE FUNCTION private.commercial_direct_trigger_result(p_company uuid,p_event uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE request private.commercial_direct_trigger_requests;receipt jsonb;ids jsonb;
BEGIN
 SELECT * INTO request FROM private.commercial_direct_trigger_requests WHERE company_id=p_company AND event_id=p_event;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF request.flow_id IS NOT NULL THEN
  SELECT outcome INTO receipt FROM private.commercial_trigger_flow_receipts WHERE company_id=p_company AND event_id=p_event AND flow_id=request.flow_id;
  IF FOUND THEN RETURN jsonb_build_object('completed',true,'enrolled',CASE WHEN receipt->>'enrolled'='true' THEN 1 ELSE 0 END,'enrollment_id',receipt->'enrollment_id','enrollment_ids',CASE WHEN receipt->>'enrolled'='true' THEN jsonb_build_array(receipt->'enrollment_id') ELSE '[]'::jsonb END);END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.automation_trigger_events WHERE company_id=p_company AND id=p_event AND processed)
 OR EXISTS(SELECT 1 FROM private.commercial_trigger_leases WHERE company_id=p_company AND event_id=p_event) THEN RETURN NULL;END IF;
 SELECT coalesce(jsonb_agg(outcome->'enrollment_id'),'[]'::jsonb) INTO ids FROM private.commercial_trigger_flow_receipts WHERE company_id=p_company AND event_id=p_event AND outcome->>'enrolled'='true';
 RETURN jsonb_build_object('completed',true,'enrolled',jsonb_array_length(ids),'enrollment_ids',ids,'enrollment_id',ids->0);
END $$;
REVOKE ALL ON FUNCTION private.commercial_direct_trigger_result(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_direct_trigger_result(uuid,uuid) TO service_role;
CREATE FUNCTION public.commercial_automation_trigger_is_direct(p_company uuid,p_event uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM private.commercial_direct_trigger_requests WHERE company_id=p_company AND event_id=p_event)$$;
CREATE FUNCTION public.commercial_automation_register_trigger(p_company uuid,p_actor uuid,p_key uuid,p_token uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE request private.commercial_direct_trigger_requests;event public.automation_trigger_events;identity jsonb;payload jsonb;target uuid;result jsonb;claimed boolean:=false;
BEGIN
 IF p_key IS NULL OR p_token IS NULL OR coalesce(p_input->>'trigger_event','')='' OR coalesce(p_input->>'entity_id','')='' OR coalesce(p_input->'payload','{}')->>'test_mode'='true' OR coalesce(p_input->'payload','{}')->>'dry_run'='true' OR p_input->>'test_mode'='true' OR p_input->>'dry_run'='true' THEN RAISE EXCEPTION 'Invalid direct trigger request' USING ERRCODE='22023';END IF;
 target:=nullif(p_input->>'manual_flow_id','')::uuid;
 IF p_actor IS NOT NULL AND(target IS NULL OR p_input->>'entity_type' IS DISTINCT FROM 'contact') THEN RAISE EXCEPTION 'Authorized target flow required' USING ERRCODE='42501';END IF;
 identity:=jsonb_build_object('actor',p_actor,'target',target,'event',p_input->>'trigger_event','entity_id',p_input->>'entity_id','entity_type',coalesce(p_input->>'entity_type','contact'),'internal_payload',CASE WHEN p_actor IS NULL THEN coalesce(p_input->'payload','{}') ELSE NULL END);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company::text||':'||p_key::text,131100));
 SELECT * INTO request FROM private.commercial_direct_trigger_requests WHERE company_id=p_company AND request_key=p_key;
 IF FOUND THEN
  IF request.identity IS DISTINCT FROM identity OR request.actor_id IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'Direct trigger request key conflict' USING ERRCODE='22023';END IF;
  SELECT * INTO event FROM public.automation_trigger_events WHERE id=request.event_id AND company_id=p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Direct trigger source unavailable';END IF;
 ELSE
  IF target IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.automation_flows WHERE id=target AND company_id=p_company AND status='published' AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Direct trigger flow unavailable' USING ERRCODE='42501';END IF;
  payload:=coalesce(p_input->'payload','{}');
  IF target IS NOT NULL THEN payload:=payload||jsonb_build_object('_automation_flow_id',target);END IF;
  IF p_actor IS NOT NULL THEN payload:=payload||jsonb_build_object('avviato_da',p_actor);END IF;
  INSERT INTO public.automation_trigger_events(company_id,entity_id,entity_type,trigger_event,payload,processed)
  VALUES(p_company,p_input->>'entity_id',coalesce(p_input->>'entity_type','contact'),p_input->>'trigger_event',payload,false) RETURNING * INTO event;
  INSERT INTO private.commercial_direct_trigger_requests(company_id,request_key,actor_id,event_id,flow_id,identity) VALUES(p_company,p_key,p_actor,event.id,target,identity);
 END IF;
 result:=private.commercial_direct_trigger_result(p_company,event.id);
 IF result IS NULL THEN claimed:=public.commercial_automation_trigger_claim(p_company,event.id,p_token);END IF;
 SELECT * INTO event FROM public.automation_trigger_events WHERE id=event.id AND company_id=p_company;
 RETURN jsonb_build_object('event',to_jsonb(event),'result',result,'claimed',claimed);
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_trigger_is_direct(uuid,uuid),public.commercial_automation_register_trigger(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_trigger_is_direct(uuid,uuid),public.commercial_automation_register_trigger(uuid,uuid,uuid,uuid,jsonb) TO service_role;
-- Retrying new durable events must remain invisible to old deployed workers,
-- which do not understand next_attempt_at. Expired private proof makes the
-- event eligible only for a new worker after its scheduled backoff.
CREATE OR REPLACE FUNCTION public.commercial_automation_trigger_retry(p_company uuid,p_event uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE changed boolean;
BEGIN
 PERFORM 1 FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 UPDATE private.commercial_trigger_leases SET lease_until=clock_timestamp()
 WHERE event_id=p_event AND company_id=p_company AND token=p_token AND lease_until>clock_timestamp() RETURNING true INTO changed;
 IF NOT coalesce(changed,false) THEN RETURN false;END IF;
 UPDATE public.automation_trigger_events e SET processed=true,retry_attempts=e.retry_attempts+1,
 next_attempt_at=clock_timestamp()+make_interval(secs=>least(3600,120*power(2,least(e.retry_attempts,5))::integer)) WHERE e.id=p_event AND e.company_id=p_company;
 RETURN true;
END $$;
