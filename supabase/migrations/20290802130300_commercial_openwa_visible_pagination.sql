-- Bounded, transaction-local rollout: fail cleanly rather than wait on live traffic.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Select the last visible message in each conversation, and page visible rows.
-- Post-filtering a raw DISTINCT/LIMIT page loses accessible older messages and
-- can terminate pagination when the latest page contains only private rows.
-- The edge handler supplies the authenticated actor; these invoker RPCs are
-- deliberately unavailable to browsers, which cannot choose another actor.
GRANT EXECUTE ON FUNCTION private.commercial_actor_row_allowed(uuid,uuid,jsonb,text) TO service_role;

CREATE FUNCTION public.commercial_openwa_threads(p_company uuid,p_actor uuid,p_before timestamptz,p_before_id uuid,p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
  SELECT * FROM (
   SELECT DISTINCT ON (m.session_id,m.chat_id) m.id,m.session_id,m.chat_id,m.body,m.direction,m.status,m.contact_id,m.created_at
   FROM public.company_openwa_messages m
   WHERE m.company_id=p_company AND private.commercial_actor_row_allowed(p_actor,p_company,to_jsonb(m),'view')
   ORDER BY m.session_id,m.chat_id,m.created_at DESC,m.id DESC
  ) latest WHERE p_before IS NULL OR (latest.created_at,latest.id)<(p_before,p_before_id)
  ORDER BY latest.created_at DESC,latest.id DESC LIMIT greatest(1,least(p_limit,100))
 ) x;
$$;

CREATE FUNCTION public.commercial_openwa_history(p_company uuid,p_actor uuid,p_session uuid,p_chat text,p_contact uuid,p_before timestamptz,p_before_id uuid,p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
  SELECT m.id,m.session_id,m.chat_id,m.body,m.direction,m.status,m.contact_id,m.media_path,m.media_type,m.created_at
  FROM public.company_openwa_messages m
  WHERE m.company_id=p_company
   AND ((p_contact IS NOT NULL AND m.contact_id=p_contact) OR (p_contact IS NULL AND m.session_id=p_session AND m.chat_id=p_chat))
   AND private.commercial_actor_row_allowed(p_actor,p_company,to_jsonb(m),'view')
   AND (p_before IS NULL OR (m.created_at,m.id)<(p_before,p_before_id))
  ORDER BY m.created_at DESC,m.id DESC LIMIT greatest(1,least(p_limit,100))
 ) x;
$$;
REVOKE ALL ON FUNCTION public.commercial_openwa_threads(uuid,uuid,timestamptz,uuid,integer),public.commercial_openwa_history(uuid,uuid,uuid,text,uuid,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_openwa_threads(uuid,uuid,timestamptz,uuid,integer),public.commercial_openwa_history(uuid,uuid,uuid,text,uuid,timestamptz,uuid,integer) TO service_role;
