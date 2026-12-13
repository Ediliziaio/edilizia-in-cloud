-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Generic event waits must not disappear behind unrelated or frozen rows, or
-- beyond the first batch of one already-consumed event. The worker drains this
-- stable keyset and retains its per-row source/ACL checks and atomic claims.
CREATE FUNCTION public.commercial_automation_event_wait_candidates(p_company uuid,p_entity text,p_event text,p_after uuid DEFAULT NULL,p_limit integer DEFAULT 100)
RETURNS SETOF public.automation_queue LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT q.* FROM public.automation_queue q
 JOIN public.automation_enrollments e ON e.id=q.enrollment_id AND e.company_id=q.company_id AND e.flow_id=q.flow_id AND e.status IN('active','waiting')
 JOIN public.automation_flows f ON f.id=q.flow_id AND f.company_id=q.company_id AND f.status='published' AND f.deleted_at IS NULL
 WHERE q.company_id=p_company AND q.entity_id=p_entity AND q.status='waiting'
 AND coalesce(nullif(q.context_json->>'waiting_for',''),q.context_json->>'await_event')=p_event
 AND (p_after IS NULL OR q.id>p_after)
 ORDER BY q.id LIMIT greatest(1,least(coalesce(p_limit,100),100));
$$;
REVOKE ALL ON FUNCTION public.commercial_automation_event_wait_candidates(uuid,text,text,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_event_wait_candidates(uuid,text,text,uuid,integer) TO service_role;
