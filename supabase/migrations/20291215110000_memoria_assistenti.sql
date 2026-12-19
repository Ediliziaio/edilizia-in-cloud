ALTER TABLE public.ai_persona_memory ADD COLUMN IF NOT EXISTS shared_with_assistants boolean NOT NULL DEFAULT false;

-- I criteri aziendali esistenti restano necessari anche per i ricordi privati.
DROP POLICY IF EXISTS memoria_personale_solo_autore ON public.ai_persona_memory;
CREATE POLICY memoria_personale_solo_autore ON public.ai_persona_memory
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (user_id IS NULL OR user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.silvio_recall_persona_memory(
  p_company_id uuid, p_persona_key text, p_user_id uuid, p_limit int DEFAULT 5
)
RETURNS TABLE(id uuid, memory_type text, content text, hits_count int, source text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_roles text[];
BEGIN
  v_roles := public.silvio_context_actor_roles(p_company_id, p_user_id);
  IF v_roles IS NULL OR NOT (v_roles && ARRAY['super_admin', 'company_admin']::text[]) THEN RETURN; END IF;
  RETURN QUERY SELECT m.id, m.memory_type, m.content, m.hits_count, m.source
    FROM public.ai_persona_memory m
    WHERE m.company_id = p_company_id AND (m.persona_key = p_persona_key OR
        (m.shared_with_assistants AND m.source = 'user_explicit' AND m.memory_type = 'preference'))
      AND m.enabled AND (m.user_id IS NULL OR m.user_id = p_user_id)
      AND (m.expires_at IS NULL OR m.expires_at > now()) AND m.confidence >= 0.5
      AND COALESCE(m.source, '') NOT IN ('demo_preview', 'demo_coverage')
    ORDER BY m.created_at DESC, m.confidence DESC, m.id LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 20);
END;
$$;
REVOKE ALL ON FUNCTION public.silvio_recall_persona_memory(uuid, text, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.silvio_recall_persona_memory(uuid, text, uuid, int) TO service_role;

CREATE OR REPLACE FUNCTION public.ai_persona_sessions_stats(
  p_company_id uuid,
  p_persona_key   text    DEFAULT NULL,
  p_period_days   int     DEFAULT NULL,   -- NULL = nessun cutoff (tutte)
  p_include_archived boolean DEFAULT false
)
RETURNS TABLE (
  sessions_count   bigint,
  messages_count   bigint,
  total_cost_eur   numeric,
  top_persona_key  text,
  top_persona_count bigint
)
LANGUAGE plpgsql
SECURITY INVOKER  -- usa le RLS dell'utente: ai_persona_sessions_owner
SET search_path = public
AS $$
DECLARE
  v_cutoff timestamptz;
BEGIN
  IF p_period_days IS NOT NULL THEN
    v_cutoff := now() - (p_period_days || ' days')::interval;
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT s.persona_key, s.message_count, s.total_cost_billed_eur
    FROM public.ai_persona_sessions s
    WHERE s.user_id = auth.uid() AND s.company_id = p_company_id
      AND (p_persona_key IS NULL OR s.persona_key = p_persona_key)
      AND (v_cutoff IS NULL OR s.last_message_at >= v_cutoff)
      AND (p_include_archived OR s.archived = false)
  ),
  per_persona AS (
    SELECT persona_key, COUNT(*) AS cnt
    FROM filtered
    GROUP BY persona_key
    ORDER BY cnt DESC
    LIMIT 1
  )
  SELECT
    (SELECT COUNT(*) FROM filtered)::bigint,
    (SELECT COALESCE(SUM(message_count), 0) FROM filtered)::bigint,
    (SELECT COALESCE(SUM(total_cost_billed_eur), 0) FROM filtered)::numeric,
    (SELECT persona_key FROM per_persona),
    (SELECT cnt FROM per_persona)::bigint;
END;
$$;

REVOKE ALL ON FUNCTION public.ai_persona_sessions_stats(uuid,text,int,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_persona_sessions_stats(uuid,text,int,boolean) TO authenticated;
