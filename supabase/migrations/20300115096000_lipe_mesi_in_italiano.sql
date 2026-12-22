-- I mesi della liquidazione IVA in italiano.
--
-- `to_char(…, 'TMMonth')` segue la lingua del server, che è l'inglese: l'F24 nato dalla liquidazione si chiamava
-- «IVA January 2025» nel registro e nelle sue stampe, e il previsionale scriveva «IVA da versare · January».
-- Le liquidazioni già confermate hanno il nome inglese nei loro dati: non si toccano, il mese lo scrive chi le legge.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $mesi$
DECLARE
  c_mesi constant text := '(ARRAY[''Gennaio'',''Febbraio'',''Marzo'',''Aprile'',''Maggio'',''Giugno'',''Luglio'',''Agosto'',''Settembre'',''Ottobre'',''Novembre'',''Dicembre''])';
  r record; v_n text; v_firma text; v_def text; v_firme text[];
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.liquidazione_iva_righi', '(uuid,integer,integer,jsonb)',
     'v_etichetta := initcap(to_char(v_dal, ''TMMonth''));',
     'v_etichetta := ' || c_mesi || '[p_periodo];'),
    ('public.previsionale_liquidazioni_iva', '(uuid,date)',
     'coalesce(v_r->>''etichetta'',to_char(v_report.dal,''MM/YYYY''))',
     'CASE WHEN v_r->>''etichetta'' LIKE ''%trimestre%'' THEN v_r->>''etichetta'' ELSE ' || c_mesi || '[extract(month FROM v_report.dal)::int] END'),
    ('private.f24_iva_sincronizza', '(public.fiscal_reports,boolean,uuid)',
     'coalesce(p_report.data_summary ->> ''etichetta'', v_codice)',
     'CASE WHEN p_report.data_summary ->> ''etichetta'' LIKE ''%trimestre%'' THEN p_report.data_summary ->> ''etichetta'' ELSE '
       || c_mesi || '[extract(month FROM p_report.period_start)::int] END')
  ) AS x(funzione, argomenti, prima, dopo) LOOP
    -- La funzione pubblica può essere un involucro: il corpo vero sta nelle due copie interne.
    v_n := substring(pg_get_functiondef((r.funzione || r.argomenti)::regprocedure) from 'private\.commercial_r(?:ls|aw)_rpc_([0-9]+)\(');
    v_firme := CASE WHEN v_n IS NULL THEN ARRAY[r.funzione || r.argomenti]
      ELSE ARRAY[format('private.commercial_raw_rpc_%s%s', v_n, r.argomenti), format('private.commercial_rls_rpc_%s%s', v_n, r.argomenti)] END;
    FOREACH v_firma IN ARRAY v_firme LOOP
      CONTINUE WHEN to_regprocedure(v_firma) IS NULL;
      v_def := pg_get_functiondef(v_firma::regprocedure);
      CONTINUE WHEN strpos(v_def, r.dopo) > 0;
      IF strpos(v_def, r.prima) = 0 THEN RAISE EXCEPTION '% è cambiata, rileggere prima di correggerla', v_firma; END IF;
      EXECUTE replace(v_def, r.prima, r.dopo);
    END LOOP;
    IF v_n IS NOT NULL AND to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
      UPDATE private.commercial_rpc_versions SET original_definition = replace(original_definition, r.prima, r.dopo)
       WHERE strpos(signature, substring(r.funzione from '\.(.*)$') || '(') > 0 AND strpos(original_definition, r.prima) > 0;
    END IF;
  END LOOP;
END $mesi$;
