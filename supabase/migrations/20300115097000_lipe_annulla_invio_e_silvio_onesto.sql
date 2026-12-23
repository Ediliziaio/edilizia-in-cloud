-- LIPE: un invio segnato si può annullare, e Silvio smette di dire cose non vere sul fisco (22/12/2026).
--
-- 1. «Registra protocollo» era senza ritorno: con un protocollo scritto male, un file scartato o una comunicazione da
--    rifare il trimestre restava bloccato («già stato inviato: non si riapre»). La comunicazione sostitutiva è ammessa.
--    Riaperto un periodo, gli importi scritti a mano restavano nel database ma la pagina ripartiva vuota: ora li rilegge.
-- 2. Quattro strumenti di Silvio promettevano un lavoro che non facevano: «Invia LIPE all'Agenzia» scriveva solo
--    «inviata» sul periodo; «Genera LIPE» creava una riga vuota; «Genera F24» dava sempre errore; «Verifica quadrature»
--    rispondeva «nessun avviso» senza leggere un numero. Ora leggono i dati veri e non scrivono niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- 1. Annulla l'invio di un trimestre: i periodi tornano confermati e la traccia resta nei loro dati.
CREATE OR REPLACE FUNCTION public.liquidazione_iva_annulla_invio(p_company uuid, p_dal date, p_al date, p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $annulla$
DECLARE
  v_n integer; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  IF private.fisco_puo_scrivere(p_company) IS NOT TRUE THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  IF public.utente_sola_lettura(p_company) THEN
    RAISE EXCEPTION 'Accesso in sola lettura' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_dal <> date_trunc('quarter', p_dal)::date
     OR p_al <> (p_dal + interval '3 months - 1 day')::date THEN
    RAISE EXCEPTION 'Seleziona un trimestre solare intero.' USING ERRCODE = '22023';
  END IF;
  IF length(v_motivo) NOT BETWEEN 5 AND 300 THEN
    RAISE EXCEPTION 'Scrivi perché annulli l''invio, da 5 a 300 caratteri.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text, 2811));
  UPDATE public.fiscal_reports
     SET status = CASE WHEN jsonb_typeof(data_summary -> 'righi') = 'object' THEN 'reviewed_commercialista' ELSE 'draft' END,
         ade_protocol_number = NULL, submitted_at = NULL, updated_at = now(),
         data_summary = coalesce(data_summary, '{}'::jsonb) || jsonb_build_object('invii_annullati',
           coalesce(data_summary -> 'invii_annullati', '[]'::jsonb) || jsonb_build_object(
             'protocollo', ade_protocol_number, 'inviata_il', submitted_at,
             'annullato_il', now(), 'annullato_da', auth.uid(), 'motivo', v_motivo))
   WHERE company_id = p_company AND report_type = 'lipe' AND period_start >= p_dal AND period_end <= p_al
     AND status IN ('submitted', 'accepted_ade', 'rejected_ade');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'In questo trimestre non c''è un invio da annullare.' USING ERRCODE = '22023';
  END IF;
  RETURN v_n;
END $annulla$;
REVOKE ALL ON FUNCTION public.liquidazione_iva_annulla_invio(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.liquidazione_iva_annulla_invio(uuid, date, date, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.liquidazione_iva_annulla_invio(uuid, date, date, text) IS
  'Toglie il protocollo da un trimestre LIPE segnato come inviato: i periodi tornano confermati (22/12/2026). All''Agenzia non ritira niente.';

-- I periodi riaperti con quello che ci era stato scritto a mano: chi riconferma riparte da lì, non da campi vuoti.
CREATE OR REPLACE FUNCTION public.liquidazioni_iva_riaperte(p_company uuid, p_anno integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $riaperte$
BEGIN
  IF auth.uid() IS NULL OR private.iva_puo_leggere(p_company) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('dal', f.period_start, 'al', f.period_end,
             'manuali', coalesce(f.data_summary -> 'manuali', '{}'::jsonb),
             'invii_annullati', coalesce(f.data_summary -> 'invii_annullati', '[]'::jsonb)) ORDER BY f.period_start)
      FROM public.fiscal_reports f
     WHERE f.company_id = p_company AND f.report_type = 'lipe' AND f.status = 'draft'
       AND f.period_start >= make_date(p_anno, 1, 1) AND f.period_end <= make_date(p_anno, 12, 31)
       AND f.data_summary ?| ARRAY['manuali', 'invii_annullati']), '[]'::jsonb);
END $riaperte$;
REVOKE ALL ON FUNCTION public.liquidazioni_iva_riaperte(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.liquidazioni_iva_riaperte(uuid, integer) TO authenticated, service_role;

-- Riconfermare un periodo riscrive i suoi dati: gli invii annullati restano.
DO $traccia$
DECLARE
  c_prima constant text := 'SET period_end = v_al, data_summary = r, status';
  c_dopo constant text := 'SET period_end = v_al, data_summary = CASE WHEN data_summary ? ''invii_annullati'' THEN r || jsonb_build_object(''invii_annullati'', data_summary -> ''invii_annullati'') ELSE r END, status';
  c_firma constant text := '(uuid,integer,integer,jsonb)';
  v_n text; v_firma text; v_def text; v_firme text[];
BEGIN
  v_n := substring(pg_get_functiondef(('public.liquidazione_iva_conferma' || c_firma)::regprocedure) from 'private\.commercial_r(?:ls|aw)_rpc_([0-9]+)\(');
  v_firme := CASE WHEN v_n IS NULL THEN ARRAY['public.liquidazione_iva_conferma' || c_firma]
    ELSE ARRAY[format('private.commercial_raw_rpc_%s%s', v_n, c_firma), format('private.commercial_rls_rpc_%s%s', v_n, c_firma)] END;
  FOREACH v_firma IN ARRAY v_firme LOOP
    CONTINUE WHEN to_regprocedure(v_firma) IS NULL;
    v_def := pg_get_functiondef(v_firma::regprocedure);
    CONTINUE WHEN strpos(v_def, c_dopo) > 0;
    IF strpos(v_def, c_prima) = 0 THEN RAISE EXCEPTION '% è cambiata, rileggere prima di correggerla', v_firma; END IF;
    EXECUTE replace(v_def, c_prima, c_dopo);
  END LOOP;
  IF v_n IS NOT NULL AND to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
    UPDATE private.commercial_rpc_versions SET original_definition = replace(original_definition, c_prima, c_dopo)
     WHERE strpos(signature, 'liquidazione_iva_conferma(') > 0 AND strpos(original_definition, c_prima) > 0;
  END IF;
END $traccia$;

-- 2. Silvio: solo letture, sui dati veri.
CREATE OR REPLACE FUNCTION private.silvio_importo(p numeric) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$ SELECT translate(to_char(coalesce(p, 0), 'FM999,999,999,990.00'), ',.', '.,') || ' €' $f$;
REVOKE ALL ON FUNCTION private.silvio_importo(numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.silvio_tool_invia_lipe_ade(p_company_id uuid, p_report_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $invia$
  SELECT jsonb_build_object('ok', false, 'error', 'invio_non_disponibile', 'inviata', false, 'user_message',
    'Da qui la LIPE non si trasmette: non ho inviato niente all''Agenzia. Il file XML si scarica da IVA → Liquidazione, lo presenta il titolare o il commercialista, poi si registra il protocollo della ricevuta.')
$invia$;

CREATE OR REPLACE FUNCTION public.silvio_tool_genera_lipe_trimestrale(p_company_id uuid, p_year integer, p_quarter integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $lipe$
DECLARE
  c_mesi constant text[] := ARRAY['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
  v_per text; v_durata interval; v_dal date; v_periodi jsonb; v_mancano text; v_inviati integer; v_tutti integer; v_protocollo text;
  v_link text := '/azienda/contabilita-fiscale?vista=iva&anno=' || p_year; v_scadenza date; v_finito boolean; v_messaggio text;
BEGIN
  IF p_company_id IS NULL OR p_year IS NULL OR p_year NOT BETWEEN 2017 AND 2100 OR p_quarter IS NULL OR p_quarter NOT BETWEEN 1 AND 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'trimestre_non_valido', 'user_message', 'Indica l''anno e il trimestre, da 1 a 4.');
  END IF;
  SELECT i.periodicita INTO v_per FROM public.fiscalita_impostazioni_iva i WHERE i.company_id = p_company_id AND i.anno = p_year;
  IF v_per IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'impostazioni_iva_mancanti', 'link', '/azienda/contabilita-fiscale?vista=impostazioni_iva&anno=' || p_year,
      'user_message', format('Per il %s mancano le impostazioni IVA: prima va detto se l''azienda liquida ogni mese o ogni trimestre.', p_year));
  END IF;
  v_dal := make_date(p_year, (p_quarter - 1) * 3 + 1, 1);
  v_durata := CASE WHEN v_per = 'mensile' THEN interval '1 month' ELSE interval '3 months' END;
  -- Ultimo giorno del secondo mese dopo il trimestre; il secondo trimestre ha tempo fino al 30 settembre.
  v_scadenza := public.giorno_lavorativo_successivo(CASE WHEN p_quarter = 2 THEN make_date(p_year, 9, 30)
    ELSE (make_date(p_year, p_quarter * 3, 1) + interval '3 months - 1 day')::date END);
  v_finito := (v_dal + interval '3 months')::date <= (now() AT TIME ZONE 'Europe/Rome')::date;

  SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('periodo', x.nome, 'stato', x.stato, 'iva_vendite', x.vp4, 'iva_acquisti', x.vp5,
           'da_versare', x.debito, 'a_credito', x.credito, 'protocollo', x.protocollo)) ORDER BY x.inizio),
         string_agg(x.nome, ', ' ORDER BY x.inizio) FILTER (WHERE x.stato IN ('da_confermare', 'scartata')),
         count(*) FILTER (WHERE x.stato = 'inviata'), count(*), max(x.protocollo)
    INTO v_periodi, v_mancano, v_inviati, v_tutti, v_protocollo
    FROM (
      SELECT g.inizio,
             CASE WHEN v_per = 'mensile' THEN c_mesi[extract(month FROM g.inizio)::int] ELSE p_quarter || '° trimestre' END || ' ' || p_year AS nome,
             CASE WHEN f.id IS NULL OR f.status = 'draft' OR jsonb_typeof(f.data_summary -> 'righi') IS DISTINCT FROM 'object' THEN 'da_confermare'
                  WHEN f.status = 'rejected_ade' THEN 'scartata'
                  WHEN f.status IN ('submitted', 'accepted_ade') THEN 'inviata' ELSE 'confermata' END AS stato,
             CASE WHEN f.status <> 'draft' THEN (f.data_summary #>> '{righi,vp4}')::numeric END AS vp4,
             CASE WHEN f.status <> 'draft' THEN (f.data_summary #>> '{righi,vp5}')::numeric END AS vp5,
             CASE WHEN f.status <> 'draft' THEN (f.data_summary #>> '{righi,vp14_debito}')::numeric END AS debito,
             CASE WHEN f.status <> 'draft' THEN (f.data_summary #>> '{righi,vp14_credito}')::numeric END AS credito,
             f.ade_protocol_number AS protocollo
        FROM generate_series(v_dal::timestamp, v_dal + interval '2 months', v_durata) AS g(inizio)
        LEFT JOIN public.fiscal_reports f ON f.company_id = p_company_id AND f.report_type = 'lipe' AND f.period_start = g.inizio::date
         AND f.period_end = (g.inizio + v_durata - interval '1 day')::date) x;

  v_messaggio := format('LIPE del %s° trimestre %s: ', p_quarter, p_year) || CASE
    WHEN v_inviati = v_tutti THEN format('risulta già inviata, protocollo %s.', coalesce(v_protocollo, 'da verificare'))
    WHEN v_mancano IS NOT NULL THEN format('manca la conferma di %s. Gli importi si controllano e si confermano dall''app.', v_mancano)
      || CASE WHEN v_finito THEN format(' Il file va presentato entro il %s.', to_char(v_scadenza, 'DD/MM/YYYY')) ELSE ' Il trimestre non è ancora finito.' END
    ELSE format('i periodi sono confermati. Il file XML si scarica dall''app, lo presenta il titolare o il commercialista entro il %s, poi si registra il protocollo. Da qui non parte niente.', to_char(v_scadenza, 'DD/MM/YYYY')) END;
  RETURN jsonb_build_object('ok', true, 'periodicita', v_per, 'periodi', v_periodi, 'scadenza', v_scadenza,
    'inviata', v_inviati = v_tutti, 'link', v_link, 'user_message', v_messaggio);
END $lipe$;

CREATE OR REPLACE FUNCTION public.silvio_tool_genera_f24_mese(p_company_id uuid, p_year integer, p_month integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f24$
DECLARE
  v_dal date; v_al date; v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_righe jsonb; v_da_pagare numeric; v_n integer; v_scaduti integer; v_pagato numeric; v_pagati integer;
BEGIN
  IF p_company_id IS NULL OR p_year IS NULL OR p_year NOT BETWEEN 2000 AND 2100 OR p_month IS NULL OR p_month NOT BETWEEN 1 AND 12 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'mese_non_valido', 'user_message', 'Indica l''anno e il mese, da 1 a 12.');
  END IF;
  v_dal := make_date(p_year, p_month, 1);
  v_al := (v_dal + interval '1 month - 1 day')::date;
  WITH f AS (
    SELECT e.*, e.stato = 'pagato' AS pagato FROM public.f24_entries e
     WHERE e.company_id = p_company_id
       -- da pagare entro la fine del mese, arretrati compresi; pagati nel mese.
       AND ((e.stato = 'da_pagare' AND coalesce(e.data_scadenza, v_al) <= v_al) OR (e.stato = 'pagato' AND e.data_pagamento BETWEEN v_dal AND v_al)))
  SELECT coalesce(sum(importo) FILTER (WHERE NOT pagato), 0), count(*) FILTER (WHERE NOT pagato), count(*) FILTER (WHERE NOT pagato AND data_scadenza < v_oggi),
         coalesce(sum(importo) FILTER (WHERE pagato), 0), count(*) FILTER (WHERE pagato),
         (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('tributo', r.tributo_code, 'descrizione', r.tributo_descrizione, 'importo', r.importo,
                   'stato', r.stato, 'scadenza', r.data_scadenza, 'pagato_il', r.data_pagamento)) ORDER BY r.pagato, r.data_scadenza, r.tributo_code)
            FROM (SELECT * FROM f ORDER BY pagato, data_scadenza, tributo_code LIMIT 40) r)
    INTO v_da_pagare, v_n, v_scaduti, v_pagato, v_pagati, v_righe FROM f;
  RETURN jsonb_build_object('ok', true, 'da_pagare', v_da_pagare, 'righe_da_pagare', v_n, 'scadute', v_scaduti, 'pagato_nel_mese', v_pagato,
    'righe', coalesce(v_righe, '[]'::jsonb), 'link', format('/azienda/contabilita-fiscale?vista=f24&anno=%s&mese=%s', p_year, p_month),
    'user_message', CASE WHEN v_n + v_pagati = 0
        THEN format('Nel registro F24 non c''è niente con scadenza entro il %s.', to_char(v_al, 'DD/MM/YYYY'))
        ELSE format('F24 a registro entro il %s: da pagare %s (righe %s%s); pagati nel mese %s.', to_char(v_al, 'DD/MM/YYYY'), private.silvio_importo(v_da_pagare), v_n,
               CASE WHEN v_scaduti > 0 THEN format(', di cui %s già scadute', v_scaduti) ELSE '' END, private.silvio_importo(v_pagato)) END
      || ' Il registro riporta gli F24 inseriti nell''app: il modello lo compone il consulente, da qui non si genera.');
END $f24$;

CREATE OR REPLACE FUNCTION public.silvio_tool_verifica_quadrature_contabili(p_company_id uuid, p_period_start date, p_period_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $quadra$
DECLARE
  v_n integer; v_dare numeric; v_avere numeric; v_storte jsonb; v_n_storte integer; v_avvisi text[] := '{}'; v_banca jsonb;
  v_lipe integer; v_da_guardare integer; e record; v_periodo text;
BEGIN
  IF p_company_id IS NULL OR p_period_start IS NULL OR p_period_end IS NULL OR p_period_end < p_period_start OR p_period_end - p_period_start > 366 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'periodo_non_valido', 'user_message', 'Indica un periodo fino a un anno.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.contabilita_generale_attiva) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'contabilita_spenta', 'user_message',
      'La contabilità generale in casa è spenta: non ci sono scritture da verificare. I libri li tiene il commercialista, oppure si accende da Contabilità generale.');
  END IF;
  v_periodo := to_char(p_period_start, 'DD/MM/YYYY') || ' – ' || to_char(p_period_end, 'DD/MM/YYYY');

  WITH s AS (
    SELECT w.id, w.numero, w.esercizio, w.data_registrazione, w.descrizione, coalesce(sum(r.dare), 0) AS dare, coalesce(sum(r.avere), 0) AS avere
      FROM public.contabilita_scritture w LEFT JOIN public.contabilita_righe r ON r.scrittura_id = w.id
     WHERE w.company_id = p_company_id AND w.data_registrazione BETWEEN p_period_start AND p_period_end
     GROUP BY w.id)
  SELECT count(*), coalesce(sum(dare), 0), coalesce(sum(avere), 0), count(*) FILTER (WHERE dare <> avere OR dare = 0),
         (SELECT jsonb_agg(jsonb_build_object('numero', x.numero, 'esercizio', x.esercizio, 'data', x.data_registrazione, 'descrizione', x.descrizione,
                   'dare', x.dare, 'avere', x.avere) ORDER BY x.data_registrazione, x.numero)
            FROM (SELECT * FROM s WHERE dare <> avere OR dare = 0 ORDER BY data_registrazione, numero LIMIT 20) x)
    INTO v_n, v_dare, v_avere, v_n_storte, v_storte FROM s;
  IF v_n_storte > 0 THEN
    v_avvisi := v_avvisi || CASE WHEN v_n_storte = 1 THEN 'Una scrittura non quadra.' ELSE format('%s scritture non quadrano.', v_n_storte) END;
  END IF;

  -- Quello che la generazione automatica ha lasciato indietro, esercizio per esercizio.
  FOR e IN SELECT z.anno, z.generato_il, coalesce(z.generato_esito, '{}'::jsonb) AS esito FROM public.contabilita_esercizi z
            WHERE z.company_id = p_company_id AND z.chiuso_il IS NULL
              AND z.anno BETWEEN extract(year FROM p_period_start)::int AND extract(year FROM p_period_end)::int ORDER BY z.anno LOOP
    IF e.esito ? 'errore' THEN v_avvisi := v_avvisi || format('%s: la generazione delle scritture è in errore (%s).', e.anno, left(e.esito ->> 'errore', 200)); END IF;
    IF jsonb_typeof(e.esito -> 'errori') = 'array' AND jsonb_array_length(e.esito -> 'errori') > 0 THEN
      v_avvisi := v_avvisi || format('%s: documenti non registrati per errore: %s. Il primo: %s', e.anno, jsonb_array_length(e.esito -> 'errori'), left(e.esito -> 'errori' ->> 0, 200));
    END IF;
    IF coalesce((e.esito ->> 'saltate_solo_testata')::int, 0) > 0 THEN
      v_avvisi := v_avvisi || format('%s: fatture col solo totale, fuori dal giornale finché non si scrivono gli importi: %s.', e.anno, e.esito ->> 'saltate_solo_testata');
    END IF;
    v_da_guardare := CASE WHEN jsonb_typeof(e.esito -> 'avvisi') = 'array' THEN jsonb_array_length(e.esito -> 'avvisi') ELSE 0 END;
    IF v_da_guardare > 0 THEN v_avvisi := v_avvisi || format('%s: registrazioni da guardare: %s. La prima: %s', e.anno, v_da_guardare, left(e.esito -> 'avvisi' ->> 0, 200)); END IF;
    IF e.generato_il IS NULL OR e.generato_il < now() - interval '2 days' THEN
      v_avvisi := v_avvisi || format('%s: le scritture non si aggiornano dal %s.', e.anno, coalesce(to_char(e.generato_il AT TIME ZONE 'Europe/Rome', 'DD/MM/YYYY'), 'primo giorno'));
    END IF;
  END LOOP;

  -- Liquidazioni IVA confermate che in contabilità non ci sono ancora.
  SELECT count(*) INTO v_lipe FROM public.fiscal_reports f
   WHERE f.company_id = p_company_id AND f.report_type = 'lipe' AND f.status IN ('reviewed_commercialista', 'submitted', 'accepted_ade')
     AND f.period_end BETWEEN p_period_start AND p_period_end AND jsonb_typeof(f.data_summary -> 'righi') = 'object'
     AND (coalesce((f.data_summary #>> '{righi,vp4}')::numeric, 0) <> 0 OR coalesce((f.data_summary #>> '{righi,vp5}')::numeric, 0) <> 0)
     AND NOT public.contabilita_documento_registrato(p_company_id, 'liquidazione_iva',
           md5('liquidazione-iva:' || p_company_id || ':' || f.period_start || ':' || f.period_end)::uuid);
  IF v_lipe > 0 THEN v_avvisi := v_avvisi || format('Liquidazioni IVA confermate e non ancora registrate in contabilità: %s.', v_lipe); END IF;

  -- La banca dei libri contro i conti collegati, alla fine del periodo.
  IF v_n > 0 THEN v_banca := public.contabilita_quadratura_banca(p_company_id, p_period_end); END IF;
  IF jsonb_array_length(coalesce(v_banca -> 'conti', '[]'::jsonb)) = 0 THEN v_banca := NULL;
  ELSIF abs((v_banca ->> 'differenza')::numeric) >= 0.01 THEN
    v_avvisi := v_avvisi || format('Al %s la banca in contabilità è %s, sui conti %s: differenza %s.', to_char(p_period_end, 'DD/MM/YYYY'),
      private.silvio_importo((v_banca ->> 'contabile')::numeric), private.silvio_importo((v_banca ->> 'banca')::numeric), private.silvio_importo((v_banca ->> 'differenza')::numeric));
  END IF;

  RETURN jsonb_build_object('ok', true, 'period_start', p_period_start, 'period_end', p_period_end, 'scritture', v_n, 'dare', v_dare, 'avere', v_avere,
    'quadra', CASE WHEN v_n > 0 THEN v_dare = v_avere AND v_n_storte = 0 END, 'scritture_non_quadrate', coalesce(v_storte, '[]'::jsonb),
    'banca', CASE WHEN v_banca IS NOT NULL THEN v_banca - 'conti' END, 'warnings', to_jsonb(v_avvisi), 'link', '/azienda/contabilita-generale?vista=scritture',
    'user_message', CASE WHEN v_n = 0 THEN format('Nel periodo %s non ci sono scritture: non c''è niente da verificare.', v_periodo)
      ELSE format('Periodo %s: %s, Dare %s e Avere %s, %s.', v_periodo, CASE WHEN v_n = 1 THEN 'una scrittura' ELSE v_n || ' scritture' END, private.silvio_importo(v_dare), private.silvio_importo(v_avere),
        CASE WHEN v_dare = v_avere AND v_n_storte = 0 THEN 'in quadratura' ELSE 'NON in quadratura' END) END
      || CASE cardinality(v_avvisi) WHEN 0 THEN '' WHEN 1 THEN ' Una cosa da guardare.' ELSE format(' Cose da guardare: %s.', cardinality(v_avvisi)) END);
END $quadra$;

DO $permessi$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['silvio_tool_invia_lipe_ade(uuid,uuid)', 'silvio_tool_genera_lipe_trimestrale(uuid,integer,integer)',
                           'silvio_tool_genera_f24_mese(uuid,integer,integer)', 'silvio_tool_verifica_quadrature_contabili(uuid,date,date)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $permessi$;
