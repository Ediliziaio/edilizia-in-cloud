-- Gli orari di prenotazione si salvano tutti insieme o per niente (22/12/2026).
--
-- La pagina cancellava e riscriveva le fasce con due richieste: una risposta persa a metà, o due persone che salvavano
-- insieme, potevano lasciare il calendario senza orari e il link di prenotazione vuoto. Qui è una transazione sola, una
-- alla volta per calendario. `p_viste` sono le fasce che la pagina aveva letto: se nel frattempo sono cambiate non si
-- sovrascrive il lavoro di un collega, lo si dice.
--
-- SECURITY INVOKER: chi può scrivere lo decidono le regole della tabella, le stesse di prima.
CREATE OR REPLACE FUNCTION public.salva_orari_calendario(p_company_id uuid, p_calendar_id uuid, p_fasce jsonb, p_viste uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_adesso uuid[];
  v_tolte integer;
  v_scritte integer;
BEGIN
  IF jsonb_typeof(p_fasce) IS DISTINCT FROM 'array' OR jsonb_array_length(p_fasce) NOT BETWEEN 1 AND 70 THEN
    RAISE EXCEPTION 'Orari non validi' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_fasce) AS f(day_of_week integer, start_time time, end_time time, is_enabled boolean)
     WHERE f.day_of_week IS NULL OR f.day_of_week NOT BETWEEN 0 AND 6 OR f.start_time IS NULL OR f.end_time IS NULL
        OR f.is_enabled IS NULL OR (f.is_enabled AND f.start_time >= f.end_time)
  ) THEN
    RAISE EXCEPTION 'Orari non validi' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('orari_calendario:' || p_calendar_id::text, 0));

  IF NOT EXISTS (SELECT 1 FROM public.marketing_calendars c WHERE c.id = p_calendar_id AND c.company_id = p_company_id) THEN
    RAISE EXCEPTION 'Calendario non disponibile' USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(array_agg(a.id ORDER BY a.id), '{}') INTO v_adesso
    FROM public.marketing_calendar_availability a
   WHERE a.calendar_id = p_calendar_id AND a.company_id = p_company_id AND a.specific_date IS NULL;
  IF v_adesso IS DISTINCT FROM (SELECT coalesce(array_agg(DISTINCT v ORDER BY v), '{}') FROM unnest(p_viste) AS v) THEN
    -- PT409, non il codice di serializzazione di Postgres: PostgREST ripeterebbe quella richiesta all'infinito.
    RAISE EXCEPTION 'Questi orari sono cambiati nel frattempo. «Annulla le modifiche» te li mostra; se salvi di nuovo li sostituisci con i tuoi.' USING ERRCODE = 'PT409';
  END IF;

  DELETE FROM public.marketing_calendar_availability a WHERE a.id = ANY (v_adesso);
  GET DIAGNOSTICS v_tolte = ROW_COUNT;
  -- Le regole lasciano leggere ma non togliere: senza questo controllo resterebbero due settimane sovrapposte.
  IF v_tolte <> cardinality(v_adesso) THEN
    RAISE EXCEPTION 'Non hai i permessi per modificare gli orari.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.marketing_calendar_availability (company_id, calendar_id, day_of_week, start_time, end_time, is_enabled)
  SELECT p_company_id, p_calendar_id, f.day_of_week, f.start_time, f.end_time, f.is_enabled
    FROM jsonb_to_recordset(p_fasce) AS f(day_of_week integer, start_time time, end_time time, is_enabled boolean);
  GET DIAGNOSTICS v_scritte = ROW_COUNT;
  RETURN v_scritte;
END;
$$;

REVOKE ALL ON FUNCTION public.salva_orari_calendario(uuid, uuid, jsonb, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salva_orari_calendario(uuid, uuid, jsonb, uuid[]) TO authenticated;
