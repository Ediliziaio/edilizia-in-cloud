-- Pagina /admin/marketing/reportistica: «Annulla» dopo aver spostato più trattative insieme.
-- Rimette passo, giorni di fermo e storico com'erano: senza, lo spostamento per sbaglio resterebbe contato
-- fra le entrate nel passo e potrebbe valere come esito di una videochiamata. Va applicata PRIMA della pagina.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

-- p_da: il passo in cui sono state spostate. p_righe: [{id, passo, dal}] com'erano prima. Torna gli id rimessi davvero.
CREATE OR REPLACE FUNCTION public.admin_annulla_spostamento(p_da uuid, p_righe jsonb) RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='20s' AS $f$
DECLARE
  v_utente uuid := auth.uid();
  v_piattaforma constant uuid := '00000000-0000-0000-0000-000000000001';
  v_fatte uuid[] := '{}';
  r record;
BEGIN
  -- Chi può già modificare queste trattative.
  IF v_utente IS NULL OR coalesce(public.utente_bloccato(),true) OR NOT (
    coalesce(public.has_role(v_utente,'super_admin'::public.app_role),false)
    OR coalesce(v_piattaforma = ANY(public.aziende_con_permesso('can_edit_marketing_opportunities')),false)
  ) THEN
    RAISE EXCEPTION 'Accesso riservato a chi gestisce le trattative della piattaforma' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_righe) IS DISTINCT FROM 'array' OR jsonb_array_length(p_righe) > 1000 THEN
    RAISE EXCEPTION 'Elenco non valido' USING ERRCODE='22023';
  END IF;
  FOR r IN
    SELECT o.id, o.stage_changed_at AS spostata, x.passo, x.dal
    FROM jsonb_to_recordset(p_righe) AS x(id uuid, passo uuid, dal timestamptz)
    JOIN public.marketing_opportunities o ON o.id=x.id
    JOIN public.marketing_pipeline_stages s ON s.id=x.passo AND s.pipeline_id=o.pipeline_id
    -- Solo chi è ancora dove è stato messo, e solo spostamenti appena fatti.
    WHERE o.company_id=v_piattaforma AND o.deleted_at IS NULL AND o.status='open' AND o.stage_id=p_da AND x.passo<>p_da
      AND o.stage_changed_at > now()-interval '1 day' AND x.dal < o.stage_changed_at
    ORDER BY o.id FOR UPDATE OF o
  LOOP
    UPDATE public.marketing_opportunities SET stage_id=r.passo WHERE id=r.id;
    -- Il cambio di passo fa ripartire la data da oggi: si rimette dopo.
    UPDATE public.marketing_opportunities SET stage_changed_at=r.dal WHERE id=r.id;
    DELETE FROM public.marketing_opportunity_stage_history WHERE opportunity_id=r.id AND entered_at>=r.spostata;
    v_fatte := v_fatte || r.id;
  END LOOP;
  RETURN v_fatte;
END $f$;
REVOKE ALL ON FUNCTION public.admin_annulla_spostamento(uuid,jsonb) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_annulla_spostamento(uuid,jsonb) TO authenticated;
COMMENT ON FUNCTION public.admin_annulla_spostamento(uuid,jsonb) IS 'Report superadmin: annulla uno spostamento di trattative appena fatto, storico compreso.';
COMMIT;
