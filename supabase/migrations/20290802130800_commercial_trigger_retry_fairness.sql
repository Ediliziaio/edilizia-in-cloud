-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Preserve failed triggers for retry without letting a full poison batch hide
-- every newer event. Original created_at and payload remain causal evidence.
ALTER TABLE public.automation_trigger_events
 ADD COLUMN IF NOT EXISTS retry_attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;
CREATE INDEX commercial_trigger_retry_due_idx ON public.automation_trigger_events(next_attempt_at,created_at,id) WHERE NOT processed;

CREATE FUNCTION public.commercial_automation_trigger_candidates(p_limit integer DEFAULT 100)
RETURNS SETOF public.automation_trigger_events LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT e.* FROM public.automation_trigger_events e
 WHERE NOT e.processed AND (e.next_attempt_at IS NULL OR e.next_attempt_at<=now())
 ORDER BY e.created_at,e.id LIMIT greatest(1,least(coalesce(p_limit,100),100));
$$;
CREATE FUNCTION public.commercial_automation_trigger_retry(p_company uuid,p_event uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE changed boolean;
BEGIN
 UPDATE public.automation_trigger_events e
 SET processed=false,retry_attempts=e.retry_attempts+1,
 next_attempt_at=clock_timestamp()+make_interval(secs=>least(3600,120*power(2,least(e.retry_attempts,5))::integer))
 WHERE e.id=p_event AND e.company_id=p_company AND e.processed
 RETURNING true INTO changed;
 RETURN coalesce(changed,false);
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_trigger_candidates(integer),public.commercial_automation_trigger_retry(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_trigger_candidates(integer),public.commercial_automation_trigger_retry(uuid,uuid) TO service_role;
