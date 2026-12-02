-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Provider-specific waits retain the existing terminal-wait contract even
-- without outgoing connections. The durable sentinel closes the enrollment
-- on its event or timeout; registration must not silently discard the wait.
-- Keep the existing function body, grants, search path and atomic locking.
DO $terminal_wait$
DECLARE body text; patched text;
BEGIN
 body:=pg_get_functiondef('public.commercial_automation_begin_whatsapp_wait(uuid,uuid,jsonb,jsonb)'::regprocedure);
 patched:=replace(body,$old$ IF NOT EXISTS(SELECT 1 FROM public.automation_connections WHERE company_id=p_company_id AND flow_id=q.flow_id AND from_node_id=q.current_node_id) THEN RETURN jsonb_build_object('registered',false); END IF;
$old$,'');
 IF patched=body THEN RAISE EXCEPTION 'Missing provider terminal-wait registration guard'; END IF;
 EXECUTE patched;
END $terminal_wait$;

-- Skip frozen enrollments and draft/deleted flows before the batch limit.
-- Otherwise a full batch of untouched paused waits can hide every later live
-- reply/timeout indefinitely. Selection does not mutate or resume frozen work;
-- the existing atomic resolver rechecks all state after this advisory read.
CREATE FUNCTION public.commercial_automation_wait_candidates(p_timeout boolean DEFAULT false,p_limit integer DEFAULT 100)
RETURNS SETOF public.automation_queue LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT q.* FROM public.automation_queue q
 JOIN public.automation_enrollments e ON e.id=q.enrollment_id AND e.company_id=q.company_id AND e.flow_id=q.flow_id AND e.status IN('active','waiting')
 JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id AND f.status='published' AND f.deleted_at IS NULL
 WHERE q.status='waiting' AND CASE WHEN p_timeout THEN q.execute_at<=now() ELSE
  q.context_json->>'whatsapp_wait_source_id' IS NOT NULL AND q.context_json->>'waiting_for' IN('company_whatsapp_locale_message_received','company_whatsapp_meta_message_received') END
 ORDER BY q.updated_at,q.id LIMIT greatest(1,least(coalesce(p_limit,100),100));
$$;
REVOKE ALL ON FUNCTION public.commercial_automation_wait_candidates(boolean,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_wait_candidates(boolean,integer) TO service_role;
