-- ============================================================================
-- Tappa 8 — resolve_dashboard: confronti, operandi e periodi bloccati nella
-- stessa chiamata. APPLICATA il 18/12/2026: supabase/migrations/20291220214500_dashboard_resolve_letture_in_piu.sql
-- ============================================================================
--
-- Oggi una dashboard salvata fa UNA chiamata per i valori dei widget
-- (resolve_dashboard) e poi una get_metric per ogni cosa che il valore non dà:
-- il confronto col periodo prima, ogni operando di una formula (e il suo
-- confronto), il valore di un widget col periodo bloccato. Una dashboard con
-- 8 KPI a confronto e 4 formule arriva a 25 richieste.
--
-- Con questa modifica quelle letture viaggiano dentro la stessa chiamata.
--
-- COME: senza cambiare la firma. Il client aggiunge ai filtri di chi guarda
-- (p_override_filters) una chiave riservata, `_richieste`: un elenco di
--   { "k": chiave, "m": metrica, "f": filtri, "a": aggregazione, "b": scomposizione }
-- cioè di get_metric già pronte. La funzione la toglie dai filtri, esegue ogni
-- lettura con la STESSA get_metric dei widget (stessi permessi, stessa azienda)
-- e restituisce i risultati in `extra`, per chiave. Niente logica dei periodi
-- nel database: l'intervallo del confronto lo calcola il client (periodi.ts,
-- una definizione sola) e arriva già come date.
--
-- PERCHÉ NON UN TERZO PARAMETRO: resolve_dashboard è quattro funzioni
-- (public.resolve_dashboard → public.commercial_guard_rpc_64981 →
-- private.commercial_raw_rpc_64981, oppure private.commercial_rls_rpc_64981).
-- Cambiare firma vuol dire ricrearle tutte e quattro coi loro permessi. Qui si
-- toccano solo i due corpi (raw e rls), che restano identici fra loro.
--
-- COMPATIBILITÀ, nei due versi:
--  · client nuovo + funzione di oggi: `_richieste` finisce fra i filtri passati
--    a get_metric, che non la conosce e la ignora (provato: stessi valori);
--    `extra` non torna e il client fa le letture una per una, come adesso.
--  · client di oggi + funzione nuova: senza `_richieste` la risposta è
--    identica a prima (nessun campo `extra`).
--
-- IN PIÙ: dentro una chiamata la stessa lettura (metrica + filtri +
-- aggregazione + scomposizione) si esegue una volta sola: cinque widget sulla
-- stessa metrica costano una get_metric, non cinque.
--
-- SICUREZZA: nessuna superficie nuova. Le letture in più sono get_metric con
-- filtri scelti dal client: la stessa cosa che il client può già chiamare
-- direttamente, e che p_override_filters già permette (si somma per ultimo ai
-- filtri di ogni widget). Tetto di 100 letture per chiamata. Un errore su una
-- lettura in più non tocca i widget: torna { "status": "error", "code": … }.
--
-- TEMPO: tutto in una chiamata vuol dire un solo limite di 8 secondi per
-- tutto. Su Demo Azienda 2 «Margine totale» (margin_total) impiega da sola
-- 4 secondi: il suo confronto nella stessa chiamata porterebbe a 8. Per questo
-- le letture in più cominciano solo se la chiamata è sotto i 3 secondi; quelle
-- non fatte non tornano in `extra` e il client le legge una per una, come oggi.
--
-- NON TOCCA: permessi, regole di riga, righe. Solo CREATE OR REPLACE di due
-- funzioni, ricostruite dal corpo vivo con sostituzioni puntuali; se il corpo
-- vivo non è quello atteso (qualcuno l'ha cambiato nel frattempo) si ferma.
-- Si può rilanciare: se è già applicata non fa niente.
--
-- PROVA (18/12/2026, transazione annullata, utente di Demo Azienda 2): letture in
-- più identiche alle get_metric singole, widget invariati. Come rifarla: in fondo
-- al file. Esiti: docs/dashboard-builder/tappa8-carico.md.
-- ============================================================================

DO $tappa8$
DECLARE
  c_attese CONSTANT jsonb := jsonb_build_object(
    'commercial_raw_rpc_64981', 'fac792ce97fc2fd0cc76212a8d10b902',
    'commercial_rls_rpc_64981', 'a21ec41d50d733b0e5c13beddec685d1'
  );
  v_nome   text;
  v_oid    oid;
  v_def    text;
  v_pezzo  record;
BEGIN
  FOR v_nome IN SELECT jsonb_object_keys(c_attese) LOOP
    SELECT p.oid INTO v_oid
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'private' AND p.proname = v_nome
       AND pg_get_function_identity_arguments(p.oid) = 'p_dashboard_id uuid, p_override_filters jsonb';
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'tappa 8: private.% (uuid, jsonb) non esiste', v_nome;
    END IF;

    v_def := pg_get_functiondef(v_oid);

    IF position('_richieste' IN v_def) > 0 THEN
      RAISE NOTICE 'tappa 8: private.% è già aggiornata, salto', v_nome;
      CONTINUE;
    END IF;
    IF md5(v_def) <> c_attese->>v_nome THEN
      RAISE EXCEPTION 'tappa 8: private.% non è più quella letta il 18/12/2026 (impronta %, attesa %): rileggere prima di sostituire',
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
      IF (length(v_def) - length(replace(v_def, v_pezzo.prima, ''))) / length(v_pezzo.prima) <> 1 THEN
        RAISE EXCEPTION 'tappa 8: private.%: il punto % da sostituire non c''è una volta sola', v_nome, v_pezzo.n;
      END IF;
      v_def := replace(v_def, v_pezzo.prima, v_pezzo.dopo);
    END LOOP;

    EXECUTE v_def;
    RAISE NOTICE 'tappa 8: private.% aggiornata', v_nome;
  END LOOP;
END
$tappa8$;

-- ============================================================================
-- Controllo dopo l'applicazione (sola lettura): i due corpi restano identici,
-- a parte l'intestazione (SECURITY DEFINER sul raw).
-- ============================================================================
-- select p.proname, p.prosecdef, md5(p.prosrc) as corpo, p.proacl::text
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'private' and p.proname in ('commercial_raw_rpc_64981', 'commercial_rls_rpc_64981');
--
-- ============================================================================
-- Come è stata provata (transazione annullata, niente resta nel database)
-- ============================================================================
-- begin;
-- set local statement_timeout = '10s';
-- <il blocco DO qui sopra>
-- -- la dashboard di Demo 2 è personale di un altro utente: per la prova, visibile all'azienda
-- update public.dashboards set scope = 'company' where id = '06b5fc4b-f5bb-4765-b091-8f16f26aa6af';
-- set local request.jwt.claims = '{"sub":"e592255e-0c82-86cd-7f7b-d3046317f9cd","role":"authenticated"}';
-- set local role authenticated;
-- select public.resolve_dashboard('06b5fc4b-f5bb-4765-b091-8f16f26aa6af',
--   '{"_richieste":[{"k":"c1","m":"revenue_total","f":{"period":"custom","from":"2025-01-01T00:00:00.000Z","to":"2025-12-18T10:00:00.000Z"},"a":"sum","b":"none"}]}'::jsonb);
-- select public.get_metric('revenue_total', '{"period":"custom","from":"2025-01-01T00:00:00.000Z","to":"2025-12-18T10:00:00.000Z"}'::jsonb, 'sum', 'none');
-- rollback;
--
-- Esito: vedi docs/dashboard-builder/tappa8-carico.md.
