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
      AND left(coalesce(m.source,''),5) <> 'demo_'
    ORDER BY m.created_at DESC, m.confidence DESC, m.id LIMIT LEAST(GREATEST(COALESCE(p_limit, 5), 1), 20);
END;
$$;
REVOKE ALL ON FUNCTION public.silvio_recall_persona_memory(uuid, text, uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.silvio_recall_persona_memory(uuid, text, uuid, int) TO service_role;
