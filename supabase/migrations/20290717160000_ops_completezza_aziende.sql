CREATE TABLE IF NOT EXISTS public.ops_completezza_storico (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  giorno date NOT NULL,
  aperti integer NOT NULL DEFAULT 0,
  euro numeric NOT NULL DEFAULT 0,
  voci jsonb NOT NULL DEFAULT '{}'::jsonb,
  misurato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, giorno)
);

COMMENT ON TABLE public.ops_completezza_storico IS
  'La misura della completezza di ogni azienda, una riga al giorno. Serve solo a dire se un buco cresce o resta fermo: senza memoria non c''è andamento. La scrive ops_completezza_aziende(); nessuno la legge dal browser.';

ALTER TABLE public.ops_completezza_storico ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ops_completezza_storico FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ops_completezza_storico TO service_role;

CREATE INDEX IF NOT EXISTS ops_completezza_storico_giorno_idx
  ON public.ops_completezza_storico (company_id, giorno DESC);

CREATE OR REPLACE FUNCTION public.ops_completezza_aziende(p_registra boolean DEFAULT true)
RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_righe jsonb := '[]'::jsonb;
  r record;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_q jsonb;
  v_soglie jsonb;
  v_copertura jsonb;
  v_scarti record;
  v_voci jsonb;
  v_aperti integer;
  v_euro numeric;
  v_ieri record;
BEGIN
  IF NOT public.ai_is_service_role() THEN
    RAISE EXCEPTION 'L''indice di completezza lo legge solo il controllo di piattaforma' USING errcode = '42501';
  END IF;

  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOR r IN
    SELECT c.id, c.name
      FROM public.companies c
     WHERE c.deleted_at IS NULL
       AND (EXISTS (SELECT 1 FROM public.fatture_ricevute f WHERE f.company_id = c.id)
         OR EXISTS (SELECT 1 FROM public.rate_fornitori x WHERE x.company_id = c.id))
     ORDER BY c.name
  LOOP
    v_q := public.scadenzario_quadratura(r.id);
    v_soglie := public.quadratura_soglie(r.id);
    v_copertura := public.banca_copertura(r.id) - 'elenco';

    SELECT count(*)::int AS quante, coalesce(max(abs(coalesce(d.scarto, 0))), 0) AS massimo
      INTO v_scarti
      FROM public.riba_quadratura_distinte(r.id) d
     WHERE d.riga = 'distinta'
       AND abs(coalesce(d.scarto, 0))     > coalesce((v_soglie->>'scarto_euro')::numeric, 500)
       AND abs(coalesce(d.scarto_pct, 0)) > coalesce((v_soglie->>'scarto_pct')::numeric, 1);

    v_voci := jsonb_build_object(
      'uscite_banca_senza_documento', v_q->'uscite_banca_non_abbinate',
      'distinte_non_abbinate',        v_q->'distinte_non_riconciliate',
      'rid_non_abbinati',             v_q->'rid_non_abbinati',
      'distinte_con_scarto', jsonb_build_object(
        'quante', coalesce(v_scarti.quante, 0), 'scarto_massimo', coalesce(v_scarti.massimo, 0)),
      'fatture_non_registrate',       v_q->'fatture_non_registrate',
      'rate_senza_data',              v_q->'rate_senza_data',
      'note_credito_scollegate',      v_q->'note_credito_scollegate',
      'mesi_senza_copertura', jsonb_build_object(
        'quante', coalesce((v_copertura->>'mesi_scoperti')::int, 0),
        'periodi', coalesce(v_copertura->'periodi', '[]'::jsonb))
    );

    SELECT coalesce(sum(coalesce((v->>'quante')::int, 0)), 0),
           coalesce(sum(coalesce((v->>'importo')::numeric, 0)), 0)
      INTO v_aperti, v_euro
      FROM jsonb_each(v_voci) AS e(k, v);

    IF p_registra THEN
      INSERT INTO public.ops_completezza_storico AS s (company_id, giorno, aperti, euro, voci, misurato_il)
      VALUES (r.id, v_oggi, v_aperti, v_euro, v_voci, now())
      ON CONFLICT (company_id, giorno) DO UPDATE
        SET aperti = excluded.aperti, euro = excluded.euro,
            voci = excluded.voci, misurato_il = excluded.misurato_il;
    END IF;

    CONTINUE WHEN v_aperti = 0;

    SELECT h.giorno, h.aperti, h.euro, h.voci INTO v_ieri
      FROM public.ops_completezza_storico h
     WHERE h.company_id = r.id AND h.giorno < v_oggi
     ORDER BY h.giorno DESC LIMIT 1;

    v_righe := v_righe || jsonb_build_object(
      'company_id', r.id,
      'azienda', r.name,
      'giorno', v_oggi,
      'aperti', v_aperti,
      'euro', v_euro,
      'voci', v_voci,
      'copertura', v_copertura,
      'avvisi_spenti', NOT coalesce((v_soglie->>'attiva')::boolean, true),
      'ieri', CASE WHEN v_ieri.giorno IS NULL THEN NULL ELSE jsonb_build_object(
        'giorno', v_ieri.giorno, 'aperti', v_ieri.aperti,
        'euro', v_ieri.euro, 'voci', v_ieri.voci) END
    );
  END LOOP;

  IF p_registra THEN
    DELETE FROM public.ops_completezza_storico WHERE giorno < v_oggi - 400;
  END IF;

  RETURN v_righe;
END;
$function$;

REVOKE ALL ON FUNCTION public.ops_completezza_aziende(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_completezza_aziende(boolean) TO service_role;

COMMENT ON FUNCTION public.ops_completezza_aziende(boolean) IS
  'L''indice di completezza per azienda e le sue sette parti (uscite di banca senza documento, Ri.Ba. e RID senza distinta, distinte con scarto oltre la soglia dell''azienda, fatture ricevute senza costo, rate senza scadenza, note di credito scollegate, mesi senza copertura bancaria), con la misura precedente per l''andamento. Misura tutte le aziende con attività e le registra in ops_completezza_storico; restituisce solo quelle con qualcosa aperto. Con p_registra=false non scrive niente (anteprima).';

NOTIFY pgrst, 'reload schema';
