-- marketing_opportunities: la restrittiva di SELECT `commercial_opportunity_access` costava
-- ~90 µs a riga (BeMade: 23.246 aperte → 2,4 s per un semplice count, 8 s di statement_timeout
-- per `authenticated`). Misurato il 19/12/2026 con EXPLAIN (ANALYZE, BUFFERS): tutti gli altri
-- filtri della tabella sono già InitPlan (una volta per query); il costo era la chiamata
-- per riga a commercial_scope_access → commercial_actor_scope_allowed, che per OGNI riga
-- rifaceva ~13 letture (membership, EXISTS su opportunità per id ×2, pipeline, policy…).
--
-- Quello che quella funzione decide dipende, per una riga letta dalla tabella, solo da
-- (utente, azienda, pipeline): i controlli sull'id (opportunità di un'altra azienda,
-- visibilità per riga) contano solo se la pipeline ha una riga in commercial_resource_policies.
-- Quindi: per (utente, azienda, pipeline) senza policy, e di cui l'utente è membro e la
-- pipeline esiste, la risposta «sì» si calcola una volta per transazione e si ricorda
-- (stessa tecnica di private.commercial_member). In ogni altro caso — pipeline con policy,
-- non membro, azienda diversa — si chiama la funzione di prima, con lo stesso id: stesso
-- risultato di prima, nessun controllo tolto. La corsia veloce non rilegge la riga, quindi
-- l'INSERT … RETURNING continua a passare (vedi CLAUDE.md «La riga appena creata»).
--
-- Le regole di UPDATE restano quelle di prima (commercial_scope_access).

CREATE OR REPLACE FUNCTION public.commercial_scope_access_opportunita(
  p_company_id uuid, p_pipeline_id uuid, p_opportunity_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  k text;
  v text;
  ok boolean;
BEGIN
  IF v_actor IS NOT NULL AND p_company_id IS NOT NULL THEN
    k := 'commercial.o' || replace(v_actor::text,'-','') || replace(p_company_id::text,'-','')
         || coalesce(replace(p_pipeline_id::text,'-',''),'0');
    v := current_setting(k, true);
    IF v = 't' THEN RETURN true; END IF;
    IF v IS NULL OR v = '' THEN
      ok := private.commercial_member(v_actor, p_company_id)
        AND (p_pipeline_id IS NULL OR (
              private.commercial_resource_exists(p_company_id, 'pipeline', p_pipeline_id)
              AND NOT EXISTS (SELECT 1 FROM public.commercial_resource_policies p
                               WHERE p.company_id = p_company_id AND p.resource_type = 'pipeline'
                                 AND p.resource_id = p_pipeline_id)));
      PERFORM set_config(k, CASE WHEN ok THEN 't' ELSE 'f' END, true);
      IF ok THEN RETURN true; END IF;
    END IF;
  END IF;
  -- Corsia lenta: esattamente la decisione di prima.
  RETURN private.commercial_actor_scope_allowed(v_actor, p_company_id, p_pipeline_id, NULL::uuid, p_opportunity_id, 'view');
END $function$;

REVOKE ALL ON FUNCTION public.commercial_scope_access_opportunita(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commercial_scope_access_opportunita(uuid, uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS commercial_opportunity_access ON public.marketing_opportunities;
CREATE POLICY commercial_opportunity_access ON public.marketing_opportunities
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.commercial_scope_access_opportunita(company_id, pipeline_id, id));

UPDATE public.regole_riga_appena_creata_consentite
   SET motivo = 'Passa da commercial_scope_access_opportunita: la corsia veloce (pipeline senza policy) non rilegge la riga; la lenta chiama private.commercial_actor_scope_allowed, corretta in 20290801124000 (vieta solo l''opportunità che esiste e appartiene a un''altra azienda).'
 WHERE tabella = 'marketing_opportunities' AND regola = 'commercial_opportunity_access';
