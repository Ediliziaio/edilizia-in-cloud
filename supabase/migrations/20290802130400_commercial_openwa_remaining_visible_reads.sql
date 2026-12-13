-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- All remaining message read paths apply actor visibility before pagination.
-- Context-record authorization remains in the HTTP handler using the user's
-- read client; the actor parameter is supplied only by the authenticated server.
CREATE FUNCTION public.commercial_openwa_visible_messages(p_company uuid,p_actor uuid,p_contact uuid,p_context_type text,p_context_id uuid,p_before timestamptz,p_before_id uuid,p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
  SELECT m.id,m.session_id,m.chat_id,m.body,m.direction,m.status,m.contact_id,m.media_path,m.media_type,m.created_at
  FROM public.company_openwa_messages m
  WHERE m.company_id=p_company
   AND (p_contact IS NULL OR m.contact_id=p_contact)
   AND ((p_context_type IS NULL AND p_context_id IS NULL) OR (m.context_type=p_context_type AND m.context_id=p_context_id))
   AND private.commercial_actor_row_allowed(p_actor,p_company,to_jsonb(m),'view')
   AND (p_before IS NULL OR (m.created_at,m.id)<(p_before,p_before_id))
  ORDER BY m.created_at DESC,m.id DESC LIMIT greatest(1,least(p_limit,200))
 ) x;
$$;
REVOKE ALL ON FUNCTION public.commercial_openwa_visible_messages(uuid,uuid,uuid,text,uuid,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_openwa_visible_messages(uuid,uuid,uuid,text,uuid,timestamptz,uuid,integer) TO service_role;

-- Queue metadata and cancellation carry the same source ACL as the message.
CREATE FUNCTION public.commercial_openwa_visible_jobs(p_company uuid,p_actor uuid,p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
  SELECT j.id,j.session_id,j.contact_id,j.provider,j.purpose,j.status,j.attempts,j.max_attempts,j.available_at,j.error,j.created_at,j.finished_at,j.flow_id
  FROM public.company_openwa_jobs j WHERE j.company_id=p_company
  AND private.commercial_actor_row_allowed(p_actor,p_company,to_jsonb(j),'view')
  ORDER BY j.created_at DESC,j.id DESC LIMIT greatest(1,least(p_limit,100))
 ) x;
$$;
CREATE FUNCTION public.commercial_openwa_cancel_job(p_company uuid,p_actor uuid,p_job uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE source jsonb;changed boolean;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company FOR SHARE;
 SELECT to_jsonb(j) INTO source FROM public.company_openwa_jobs j WHERE j.id=p_job AND j.company_id=p_company FOR UPDATE;
 IF source IS NULL OR NOT private.commercial_actor_row_allowed(p_actor,p_company,source,'edit') THEN RETURN false;END IF;
 IF source->>'status' NOT IN('queued','paused') THEN RAISE EXCEPTION 'Un invio già preso in carico non può essere richiamato';END IF;
 UPDATE public.company_openwa_jobs j SET status='cancelled',finished_at=clock_timestamp(),updated_at=clock_timestamp(),error='Annullato da utente autorizzato'
 WHERE j.id=p_job AND j.company_id=p_company AND j.status IN('queued','paused')
 AND private.commercial_actor_row_allowed(p_actor,p_company,to_jsonb(j),'edit') RETURNING true INTO changed;
 RETURN coalesce(changed,false);
END $$;
REVOKE ALL ON FUNCTION public.commercial_openwa_visible_jobs(uuid,uuid,integer),public.commercial_openwa_cancel_job(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_openwa_visible_jobs(uuid,uuid,integer),public.commercial_openwa_cancel_job(uuid,uuid,uuid) TO service_role;
