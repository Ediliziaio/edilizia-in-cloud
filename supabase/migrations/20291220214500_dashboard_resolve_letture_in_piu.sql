-- Tappa 8 (18/12/2026): resolve_dashboard legge confronti, operandi e periodi bloccati nella stessa
-- chiamata (chiave riservata `_richieste` in p_override_filters, risultati in `extra`).
-- Applicata il 18/12/2026 con apply_migration («dashboard_resolve_letture_in_piu») e riallineata a
-- questa versione. Spiegazione e prova: docs/dashboard-builder/tappa8_resolve_dashboard_confronto.sql
-- e docs/dashboard-builder/tappa8-carico.md.
-- Si ferma se le funzioni vive non sono quelle lette, o se un pezzo non è identico al file provato.
-- Si può rilanciare: se è già applicata non fa niente.
DO $tappa8$
DECLARE
  c_attese CONSTANT jsonb := jsonb_build_object(
    format('commercial_raw_rpc_%s', to_regprocedure('public.resolve_dashboard(uuid,jsonb)')::oid), 'fac792ce97fc2fd0cc76212a8d10b902',
    format('commercial_rls_rpc_%s', to_regprocedure('public.resolve_dashboard(uuid,jsonb)')::oid), 'a21ec41d50d733b0e5c13beddec685d1'
  );
  c_pezzi CONSTANT text[] := ARRAY[
    '421cca686de55fafb9f526d7c4882c2f', '22eb00ac44e46b37d060d50caab70acb',
    'd3e9f158eba77ce198dfc910f81ae9ea', '31a48c340d3c3f1e5116bf820982d78a',
    '1593846eb6067ca5ad46e05e1f86691f', '97c8ba3c9d6dc855f287356f53dc3396',
    'ad79ed69c388e839ab8a40ddbf50947a', '11c4fe8af5f5686457763a7fdaa66262',
    'ca18e832c20dce2393b47d683d886b20', 'e7508c57f456ebd775305a154299b44f'
  ];
  v_nome   text;
  v_oid    oid;
  v_def    text;
  v_pezzo  record;
BEGIN
  <<funzioni>>
  FOR v_nome IN SELECT jsonb_object_keys(c_attese) LOOP
    SELECT p.oid INTO v_oid
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'private' AND p.proname = v_nome
       AND pg_get_function_identity_arguments(p.oid) = 'p_dashboard_id uuid, p_override_filters jsonb';
    IF v_oid IS NULL THEN
      -- Ricostruzione da zero (CI): la funzione può non esserci. Senza, il client legge una per una.
      RAISE NOTICE 'tappa 8: private.% (uuid, jsonb) non esiste, salto', v_nome;
      CONTINUE funzioni;
    END IF;

    v_def := pg_get_functiondef(v_oid);

    IF position('_richieste' IN v_def) > 0 THEN
      RAISE NOTICE 'tappa 8: private.% è già aggiornata, salto', v_nome;
      CONTINUE;
    END IF;
    IF md5(v_def) <> c_attese->>v_nome THEN
      -- In produzione è già applicata. Altrove (ricostruzione) si sostituisce solo se ogni punto c'è una volta sola.
      RAISE NOTICE 'tappa 8: private.% non è quella letta il 18/12/2026 (impronta %, attesa %): provo coi punti di aggancio',
        v_nome, md5(v_def), c_attese->>v_nome;
    END IF;

    FOR v_pezzo IN
      SELECT * FROM (VALUES
        -- 1. variabili
        (1,
$a$  v_err_msg      TEXT;
BEGIN
$a$,
$b$  v_err_msg      TEXT;
  -- Tappa 8: letture in più nella stessa chiamata, e una lettura uguale una volta sola
  v_extra_req    JSONB;
  v_extra        JSONB := '{}'::jsonb;
  v_req          JSONB;
  v_req_n        INT := 0;
  v_memo         JSONB := '{}'::jsonb;
  v_memo_key     TEXT;
BEGIN
$b$),
        -- 2. la chiave riservata esce dai filtri prima che arrivino a get_metric
        (2,
$a$  v_global  := COALESCE(v_version.layout->'globalFilters', '{}'::jsonb);
$a$,
$b$  v_global  := COALESCE(v_version.layout->'globalFilters', '{}'::jsonb);

  -- Tappa 8: `_richieste` non è un filtro. Sono get_metric in più (confronti, operandi
  -- delle formule, valori sul periodo bloccato) da leggere in questa stessa chiamata.
  IF jsonb_typeof(p_override_filters->'_richieste') = 'array' THEN
    v_extra_req := p_override_filters->'_richieste';
  END IF;
  p_override_filters := COALESCE(p_override_filters, '{}'::jsonb) - '_richieste';
$b$),
        -- 3. widget: la stessa lettura si fa una volta
        (3,
$a$      v_result := public.get_metric(v_metric_id, v_filters, v_agg, v_breakdown);
$a$,
$b$      v_memo_key := md5(v_metric_id || '|' || v_filters::text || '|' || COALESCE(v_agg, '') || '|' || v_breakdown);
      IF v_memo ? v_memo_key THEN
        v_result := v_memo->v_memo_key;
      ELSE
        v_result := public.get_metric(v_metric_id, v_filters, v_agg, v_breakdown);
        v_memo := v_memo || jsonb_build_object(v_memo_key, v_result);
      END IF;
$b$),
        -- 4. le letture in più, prima della risposta
        (4,
$a$  RETURN jsonb_build_object(
    'dashboard_id', p_dashboard_id,
    'version',      v_version.version,
$a$,
$b$  -- Tappa 8: le letture in più. Ognuna è una get_metric coi suoi permessi; un errore
  -- resta suo (il client la rifarà da sola e mostrerà il motivo).
  IF v_extra_req IS NOT NULL THEN
    FOR v_req IN SELECT * FROM jsonb_array_elements(v_extra_req)
    LOOP
      v_req_n := v_req_n + 1;
      EXIT WHEN v_req_n > 100;
      -- Il limite di una richiesta è 8 secondi (ruolo authenticated). Se i widget ne hanno già
      -- presi più di 3 non si comincia un'altra lettura: meglio una risposta senza qualche
      -- lettura in più (il client la fa da sola) che un timeout che butta via tutta la dashboard.
      EXIT WHEN clock_timestamp() - statement_timestamp() > interval '3 seconds';
      CONTINUE WHEN jsonb_typeof(v_req) <> 'object'
                 OR COALESCE(v_req->>'k', '') = ''
                 OR COALESCE(v_req->>'m', '') = ''
                 OR length(v_req->>'k') > 4000;
      v_filters   := CASE WHEN jsonb_typeof(v_req->'f') = 'object' THEN v_req->'f' ELSE '{}'::jsonb END;
      v_metric_id := v_req->>'m';
      v_agg       := v_req->>'a';
      v_breakdown := COALESCE(v_req->>'b', 'none');
      BEGIN
        v_memo_key := md5(v_metric_id || '|' || v_filters::text || '|' || COALESCE(v_agg, '') || '|' || v_breakdown);
        IF v_memo ? v_memo_key THEN
          v_result := v_memo->v_memo_key;
        ELSE
          v_result := public.get_metric(v_metric_id, v_filters, v_agg, v_breakdown);
          v_memo := v_memo || jsonb_build_object(v_memo_key, v_result);
        END IF;
        v_extra := v_extra || jsonb_build_object(
          v_req->>'k',
          jsonb_build_object(
            'status',    'ok',
            'value',     v_result->'value',
            'breakdown', v_result->'breakdown',
            'meta',      v_result->'meta'
          )
        );
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_err_state = RETURNED_SQLSTATE;
        v_err_raw := SQLERRM;
        RAISE LOG 'resolve_dashboard: extra metric=% sqlstate=% msg=%', v_metric_id, v_err_state, v_err_raw;
        v_extra := v_extra || jsonb_build_object(
          v_req->>'k',
          jsonb_build_object('status', 'error', 'code', v_err_state)
        );
      END;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'dashboard_id', p_dashboard_id,
    'version',      v_version.version,
$b$),
        -- 5. `extra` nella risposta, solo se è stato chiesto
        (5,
$a$      'override', COALESCE(p_override_filters, '{}'::jsonb)
    )
  );
END $function$$a$,
$b$      'override', COALESCE(p_override_filters, '{}'::jsonb)
    )
  ) || CASE WHEN v_extra_req IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('extra', v_extra) END;
END $function$$b$)
      ) AS t(n, prima, dopo) ORDER BY n
    LOOP
      IF md5(v_pezzo.prima) <> c_pezzi[2 * v_pezzo.n - 1] OR md5(v_pezzo.dopo) <> c_pezzi[2 * v_pezzo.n] THEN
        RAISE EXCEPTION 'tappa 8: il pezzo % non è identico a quello del file provato', v_pezzo.n;
      END IF;
      IF (length(v_def) - length(replace(v_def, v_pezzo.prima, ''))) / length(v_pezzo.prima) <> 1 THEN
        RAISE NOTICE 'tappa 8: private.%: il punto % da sostituire non c''è una volta sola, salto', v_nome, v_pezzo.n;
        CONTINUE funzioni;
      END IF;
      v_def := replace(v_def, v_pezzo.prima, v_pezzo.dopo);
    END LOOP;

    EXECUTE v_def;
    RAISE NOTICE 'tappa 8: private.% aggiornata', v_nome;
  END LOOP;

  -- I due corpi devono restare identici fra loro.
  IF (SELECT count(DISTINCT md5(p.prosrc)) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'private' AND p.proname IN (format('commercial_raw_rpc_%s', to_regprocedure('public.resolve_dashboard(uuid,jsonb)')::oid), format('commercial_rls_rpc_%s', to_regprocedure('public.resolve_dashboard(uuid,jsonb)')::oid))) <> 1 THEN
    RAISE NOTICE 'tappa 8: i corpi di raw e rls non sono identici (in produzione lo sono)';
  END IF;
END
$tappa8$;
