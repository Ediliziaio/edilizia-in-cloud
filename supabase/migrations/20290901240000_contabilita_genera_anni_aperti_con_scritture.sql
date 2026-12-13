-- La generazione automatica copriva solo anno corrente e precedente: da gennaio 2027 il 2025, se non è chiuso,
-- non sarebbe più rigenerato e le sue modifiche (documenti cambiati o spariti) non verrebbero più stornate.
-- Ora si aggiunge ogni anno precedente NON chiuso che ha già scritture generate dal programma.
CREATE OR REPLACE FUNCTION public.contabilita_genera_azienda(p_company uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '300s'
AS $function$
DECLARE v_anno int; v_anni int[]; v_oggi int := extract(year FROM (now() AT TIME ZONE 'Europe/Rome'))::int; v_esito jsonb; v_fatte int := 0; v_errori int := 0;
BEGIN
  -- La generazione ammette il service role: è il cron, non un utente.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SELECT coalesce(array_agg(a ORDER BY a), ARRAY[]::int[]) INTO v_anni FROM (
    SELECT v_oggi - 1 AS a UNION SELECT v_oggi
    UNION SELECT s.esercizio FROM public.contabilita_scritture s
           WHERE s.company_id = p_company AND s.esercizio < v_oggi - 1 AND s.origine IS NOT NULL
           GROUP BY s.esercizio
  ) x;
  FOREACH v_anno IN ARRAY v_anni LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.contabilita_esercizi e
                           WHERE e.company_id = p_company AND e.anno = v_anno AND e.chiuso_il IS NOT NULL);
    BEGIN
      v_esito := public.contabilita_genera_da_documenti(p_company, v_anno);
      v_fatte := v_fatte + 1;
    EXCEPTION WHEN others THEN
      v_esito := jsonb_build_object('errore', SQLERRM);
      v_errori := v_errori + 1;
    END;
    INSERT INTO public.contabilita_esercizi (company_id, anno, generato_il, generato_esito, aggiornato_il)
    VALUES (p_company, v_anno, now(), v_esito, now())
    ON CONFLICT (company_id, anno) DO UPDATE SET generato_il = now(), generato_esito = EXCLUDED.generato_esito, aggiornato_il = now();
  END LOOP;
  RETURN jsonb_build_object('esercizi', v_fatte, 'errori', v_errori);
END $function$;
