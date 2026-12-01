-- P0-2 dell'audit del 30/11/2026: un periodo senza dati non può dichiararsi
-- calcolabile.
--
-- Marzo 2026 di Edilizia Scavolo ha 69 acquisti e 3 vendite col `riepilogo_iva`
-- vuoto e `imponibile_totale`/`iva_totale` NULL. Il motore della liquidazione
-- lo vede e si blocca. `iva_riepilogo_registri` rispondeva
-- `"calcolabile": true`, stampava quattro registri con ogni riga a 0,00 e
-- nessun avviso: 1.146.911,37 € di imponibile attivo noto fuori dai conti, e
-- il foglio che si porta allo studio non diceva una parola.
--
-- La causa era il guardiano: contava le righe «senza codice IVA E con importo
-- diverso da zero». Un documento a cui mancano gli importi non accende né un
-- criterio né l'altro — doppiamente invisibile.
--
-- Da qui si contano i DOCUMENTI senza riepilogo IVA per aliquota (lo stesso
-- numero che il motore mette in `acquisti_senza_riepilogo` e
-- `vendite_senza_riepilogo`), e separatamente quelli che non hanno nemmeno gli
-- importi totali: quelli entrano per 0,00, e un periodo in cui gli importi
-- mancano non è un periodo a zero. In quel caso il riepilogo non si dichiara
-- calcolabile, dice quanti sono e perché. Un periodo DAVVERO senza documenti
-- resta calcolabile: zero è il suo numero, e lo dicono i contatori.
--
-- Il corpo della funzione è quello di 20290725100000 (P0-1), dove sta la
-- ragione dell'aliquota del reverse charge: `CREATE OR REPLACE` per intero,
-- non una sostituzione testuale su `pg_get_functiondef`.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $guardia$
BEGIN
  IF to_regclass('public.iva_codici') IS NULL THEN
    RAISE EXCEPTION 'manca public.iva_codici: applica prima 20290720100000_iva_codici_anagrafica';
  END IF;
  IF to_regprocedure('public.iva_rc_aliquota(uuid,numeric,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'manca public.iva_rc_aliquota: applica prima 20290725100000_iva_riepilogo_registri_aliquota_reverse_charge';
  END IF;
END $guardia$;

CREATE OR REPLACE FUNCTION public.iva_riepilogo_registri(p_company uuid, p_anno integer, p_periodo integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_tipi_vendite text[] := ARRAY[
    'fattura','fattura_pa','nota_credito','nota_debito','autofattura',
    'fattura_riepilogativa','parcella','fattura_accompagnatoria',
    'integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue',
    'reverse_charge_interno'];
  v_tipi_integrazione text[] := ARRAY[
    'reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'];
  -- I nomi dei mesi a mano: `to_char(…, 'TMMonth')` segue il locale del
  -- server, che qui è inglese, e stampava «October 2026» sul foglio.
  v_mesi text[] := ARRAY['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno',
                         'Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
  imp public.fiscalita_impostazioni_iva;
  v_mensile boolean; v_max integer; v_dal date; v_al date; v_etichetta text;
  v_anno_dal date; v_anno_al date;
  v_registri jsonb; v_senza_codice integer; v_out jsonb;
  v_rc integer; v_rc_ignota integer; v_rc_elenco jsonb;
  v_acq integer; v_vend integer;
  v_acq_senza_riep integer; v_vend_senza_riep integer; v_senza_importi integer;
  v_avvisi jsonb := '[]'::jsonb; v_motivi text[] := ARRAY[]::text[];
BEGIN
  IF p_company IS NULL OR auth.uid() IS NULL OR public.contabilita_puo_leggere(p_company) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_anno IS NULL OR p_anno < 2000 OR p_anno > 2100 THEN
    RAISE EXCEPTION 'anno non valido: %', p_anno USING ERRCODE = '22023';
  END IF;

  SELECT * INTO imp FROM public.fiscalita_impostazioni_iva WHERE company_id = p_company AND anno = p_anno;
  IF imp.company_id IS NULL OR imp.periodicita IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo', 'Compila le Impostazioni IVA dell''anno.');
  END IF;
  v_mensile := imp.periodicita = 'mensile';
  v_max := CASE WHEN v_mensile THEN 12 ELSE 4 END;
  IF p_periodo IS NULL OR p_periodo < 1 OR p_periodo > v_max THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;
  IF v_mensile THEN
    v_dal := make_date(p_anno, p_periodo, 1);
    v_al := (v_dal + interval '1 month - 1 day')::date;
    v_etichetta := v_mesi[p_periodo] || ' ' || p_anno;
  ELSE
    v_dal := make_date(p_anno, (p_periodo - 1) * 3 + 1, 1);
    v_al := (v_dal + interval '3 months - 1 day')::date;
    v_etichetta := p_periodo || '° trimestre ' || p_anno;
  END IF;
  v_anno_dal := make_date(p_anno, 1, 1);
  v_anno_al := make_date(p_anno, 12, 31);

  WITH
  -- Documenti di vendita dell'anno. Selezione identica a quella del motore.
  vend_doc AS (
    SELECT d.id, d.tipo,
           (d.tipo = ANY(v_tipi_integrazione)) AS integrazione,
           CASE WHEN d.tipo = 'nota_credito'
                 AND coalesce(d.totale_documento, coalesce(d.imponibile_totale, 0) + coalesce(d.iva_totale, 0)) > 0
                THEN -1 ELSE 1 END AS fattore,
           coalesce(nullif(d.esigibilita_iva, ''), 'I') AS esig_doc,
           d.imponibile_totale, d.iva_totale, d.riepilogo_iva,
           (d.data_emissione BETWEEN v_dal AND v_al) AS nel_periodo
    FROM public.fatture_vendite_iva d
    WHERE d.company_id = p_company
      AND d.deleted_at IS NULL
      AND d.tipo = ANY(v_tipi_vendite)
      AND d.stato NOT IN ('bozza', 'annullata')
      AND d.data_emissione BETWEEN v_anno_dal AND v_anno_al
      AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali s WHERE s.id = d.id AND upper(coalesce(s.sdi_stato, '')) = 'NS')
  ),
  vend_righe AS (
    SELECT v.id, v.integrazione, v.tipo, v.nel_periodo,
           upper(coalesce(r.value ->> 'natura', '')) AS natura,
           nullif(public.num_da_json(coalesce(nullif(r.value ->> 'aliquota', ''), nullif(r.value ->> 'aliquota_iva', ''))), 0) AS aliquota,
           upper(coalesce(nullif(r.value ->> 'esigibilita', ''), v.esig_doc)) AS esigibilita,
           upper(btrim(coalesce(r.value ->> 'codice_iva', ''))) AS codice_salvato,
           v.fattore * coalesce(public.num_da_json(r.value ->> 'imponibile'), 0) AS imponibile,
           v.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0) AS imposta
    FROM vend_doc v
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN public.iva_ha_riepilogo(v.riepilogo_iva) THEN v.riepilogo_iva ELSE '[]'::jsonb END) r
    WHERE public.iva_ha_riepilogo(v.riepilogo_iva)
    UNION ALL
    SELECT v.id, v.integrazione, v.tipo, v.nel_periodo, '', NULL::numeric, upper(v.esig_doc), '',
           v.fattore * coalesce(v.imponibile_totale, 0), v.fattore * coalesce(v.iva_totale, 0)
    FROM vend_doc v
    WHERE NOT (public.iva_ha_riepilogo(v.riepilogo_iva))
  ),
  -- L'integrazione che abbiamo emesso noi su una fattura ricevuta: dice come
  -- va letta la riga dell'acquisto integrato (TD16 reverse charge, TD17/18/19
  -- intra) e con quale aliquota, quando la fattura del fornitore non ce l'ha.
  integrazione_di AS (
    SELECT df.fattura_ricevuta_id AS acq_id,
           max(upper(df.tipo)) AS tipo,
           max(nullif(public.num_da_json(coalesce(nullif(r.value ->> 'aliquota', ''), nullif(r.value ->> 'aliquota_iva', ''))), 0)) AS aliquota
    FROM public.documenti_fiscali df
    LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN public.iva_ha_riepilogo(df.riepilogo_iva) THEN df.riepilogo_iva ELSE '[]'::jsonb END) r ON true
    WHERE df.company_id = p_company AND df.deleted_at IS NULL
      AND df.tipo = ANY(v_tipi_integrazione) AND df.stato NOT IN ('bozza', 'annullata')
      AND df.fattura_ricevuta_id IS NOT NULL
    GROUP BY df.fattura_ricevuta_id
  ),
  acq_doc AS (
    SELECT f.id, f.numero_fattura, f.data_fattura, f.imponibile_totale, f.iva_totale, f.riepilogo_iva AS riepilogo,
           regexp_replace(upper(coalesce(f.cedente_piva, '')), '^IT', '') AS piva,
           f.integrazione,
           CASE WHEN (upper(coalesce(f.tipo_documento, '')) = 'TD04'
                      OR upper(coalesce(f.tipo_documento, '')) LIKE '%CREDIT%')
                 AND coalesce(f.totale_documento, coalesce(f.imponibile_totale, 0) + coalesce(f.iva_totale, 0)) > 0
                THEN -1 ELSE 1 END AS fattore,
           f.aliquota_reverse_charge,
           coalesce(f.detraibilita_percentuale, 100) AS detraibile_pct,
           upper(coalesce(f.tipo_documento, '')) AS tipo_doc,
           i.tipo AS tipo_integrazione, i.aliquota AS aliquota_integrazione,
           (f.data_detrazione BETWEEN v_dal AND v_al) AS nel_periodo
    FROM public.fatture_ricevute_periodo_iva f
    LEFT JOIN integrazione_di i ON i.acq_id = f.id
    WHERE f.company_id = p_company
      AND f.stato IN ('non_letta', 'letta', 'contabilizzata')
      AND f.data_fattura <= v_anno_al
      AND f.data_fattura >= (v_anno_dal - interval '13 months')::date
      AND f.data_detrazione BETWEEN v_anno_dal AND v_anno_al
      AND NOT (f.integrazione AND EXISTS (
            SELECT 1 FROM public.fatture_vendite_iva v
             WHERE v.company_id = f.company_id AND v.deleted_at IS NULL
               AND v.tipo = ANY(v_tipi_integrazione)
               AND v.numero = f.numero_fattura AND v.data_emissione = f.data_fattura))
  ),
  acq_righe AS (
    -- `riga` è la riga grezza del riepilogo: `iva_rc_aliquota` ci cerca
    -- l'aliquota e il codice IVA, come nel motore.
    SELECT a.id, a.integrazione, a.nel_periodo, a.detraibile_pct,
           upper(coalesce(r.value ->> 'natura', '')) AS natura,
           nullif(public.num_da_json(coalesce(nullif(r.value ->> 'aliquota', ''), nullif(r.value ->> 'aliquota_iva', ''))), 0) AS aliquota,
           upper(btrim(coalesce(r.value ->> 'codice_iva', ''))) AS codice_salvato,
           a.tipo_doc, a.tipo_integrazione, a.aliquota_integrazione, a.aliquota_reverse_charge,
           a.fattore * coalesce(public.num_da_json(r.value ->> 'imponibile'), 0) AS imponibile,
           a.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0) AS imposta,
           r.value AS riga
    FROM acq_doc a
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN public.iva_ha_riepilogo(a.riepilogo) THEN a.riepilogo ELSE '[]'::jsonb END) r
    WHERE public.iva_ha_riepilogo(a.riepilogo)
    UNION ALL
    SELECT a.id, a.integrazione, a.nel_periodo, a.detraibile_pct, '', NULL::numeric, '',
           a.tipo_doc, a.tipo_integrazione, a.aliquota_integrazione, a.aliquota_reverse_charge,
           a.fattore * coalesce(a.imponibile_totale, 0), a.fattore * coalesce(a.iva_totale, 0), NULL::jsonb
    FROM acq_doc a
    WHERE NOT (public.iva_ha_riepilogo(a.riepilogo))
  ),
  -- Reverse charge non integrato da un documento nostro: l'imposta la mette
  -- qui il motore, con l'aliquota che `iva_rc_aliquota` riesce a prendere.
  -- Dove non la prende (`ignota`) l'imposta è zero e il documento va
  -- nell'elenco di quelli da chiedere: non si presume il 22%.
  rc AS (
    SELECT a.id, a.numero_fattura, a.data_fattura, r.nel_periodo, a.detraibile_pct,
           public.iva_rc_aliquota(p_company, a.aliquota_reverse_charge, r.riga) AS aliquota,
           (public.iva_rc_aliquota(p_company, a.aliquota_reverse_charge, r.riga) IS NULL) AS ignota,
           r.imponibile,
           round(r.imponibile * coalesce(
             public.iva_rc_aliquota(p_company, a.aliquota_reverse_charge, r.riga), 0) / 100, 2) AS imposta
    FROM acq_doc a
    JOIN acq_righe r ON r.id = a.id AND r.natura LIKE 'N6%'
    WHERE NOT a.integrazione
      AND NOT EXISTS (
        SELECT 1 FROM public.documenti_fiscali i
         WHERE i.fattura_ricevuta_id = a.id AND i.deleted_at IS NULL
           AND i.tipo = ANY(v_tipi_integrazione) AND i.stato NOT IN ('bozza', 'annullata'))
      AND NOT EXISTS (
        SELECT 1 FROM public.fatture_ricevute g
         WHERE g.company_id = p_company
           AND public.iva_ricevuta_e_integrazione(g.tipo_documento)
           AND regexp_replace(upper(coalesce(g.cedente_piva, '')), '^IT', '') = a.piva AND a.piva <> ''
           AND abs(abs(coalesce(g.imponibile_totale, 0)) - abs(coalesce(a.imponibile_totale, 0))) < 0.01
           AND g.data_fattura BETWEEN a.data_fattura AND a.data_fattura + 180)
  ),
  -- Le righe del registro ACQUISTI, nei tre pezzi del motore. La natura di
  -- comodo (TD16…TD19) serve solo a far dire alla deduzione «questo è un
  -- reverse charge» o «questa è un'autofattura intra».
  acq_tutte AS (
    SELECT r.nel_periodo, r.detraibile_pct, r.natura,
           coalesce(nullif(r.codice_salvato, ''), public.iva_codice_deduci(
             -- L'aliquota del reverse charge non si presume nemmeno per
             -- dedurre il codice: senza aliquota il codice è NULL, cioè «—».
             CASE WHEN r.natura LIKE 'N6%'
                  THEN coalesce(public.iva_rc_aliquota(p_company, r.aliquota_reverse_charge, r.riga),
                                r.aliquota_integrazione)
                  ELSE coalesce(r.aliquota, r.aliquota_integrazione) END,
             coalesce(nullif(r.natura, ''),
                      CASE r.tipo_doc WHEN 'TD16' THEN 'N6.7' WHEN 'TD17' THEN 'TD17' WHEN 'TD18' THEN 'TD18' WHEN 'TD19' THEN 'TD19' END,
                      CASE r.tipo_integrazione WHEN 'REVERSE_CHARGE_INTERNO' THEN 'N6.7'
                           WHEN 'INTEGRAZIONE_SERVIZI_ESTERO' THEN 'TD17'
                           WHEN 'INTEGRAZIONE_BENI_UE' THEN 'TD18'
                           WHEN 'INTEGRAZIONE_BENI_EXTRA_UE' THEN 'TD19' END),
             r.detraibile_pct, 'acquisti')) AS codice,
           r.imponibile, r.imposta
    FROM acq_righe r
    UNION ALL
    -- L'integrazione che emettiamo noi: solo imposta, l'imponibile è già
    -- sulla fattura integrata.
    SELECT r.nel_periodo, 100::numeric, r.natura,
           coalesce(nullif(r.codice_salvato, ''), public.iva_codice_deduci(r.aliquota,
             coalesce(nullif(r.natura, ''),
                      CASE r.tipo WHEN 'reverse_charge_interno' THEN 'N6.7'
                           WHEN 'integrazione_servizi_estero' THEN 'TD17'
                           WHEN 'integrazione_beni_ue' THEN 'TD18'
                           WHEN 'integrazione_beni_extra_ue' THEN 'TD19' END),
             100, 'acquisti')) AS codice,
           0::numeric, r.imposta
    FROM vend_righe r WHERE r.integrazione
    UNION ALL
    SELECT r.nel_periodo, r.detraibile_pct, 'N6.7',
           public.iva_codice_deduci(r.aliquota, 'N6.7', r.detraibile_pct, 'acquisti'),
           0::numeric, r.imposta
    FROM rc r
  ),
  -- Le righe del registro VENDITE 1: i documenti emessi, integrazioni escluse
  -- (quelle stanno in Vendite 2 e 3, come proiezione degli acquisti).
  vend_tutte AS (
    SELECT r.nel_periodo, r.natura, r.esigibilita,
           coalesce(nullif(r.codice_salvato, ''), public.iva_codice_deduci(r.aliquota, nullif(r.natura, ''), 100, 'vendite')) AS codice,
           r.imponibile, r.imposta
    FROM vend_righe r WHERE NOT r.integrazione
  ),
  -- Una riga per registro, codice e movimento. Le colonne si decidono qui:
  -- un importo con una natura che non è reverse charge non è un imponibile.
  mov AS (
    SELECT 'acquisti_1' AS reg, coalesce(nullif(codice, ''), '—') AS codice, nel_periodo,
           CASE WHEN natura <> '' AND natura NOT LIKE 'N6%' THEN 0 ELSE imponibile END AS imponibile,
           CASE WHEN natura <> '' AND natura NOT LIKE 'N6%' THEN imponibile ELSE 0 END AS non_imp,
           imposta,
           round(imposta * detraibile_pct / 100, 2) AS detraibile,
           imposta - round(imposta * detraibile_pct / 100, 2) AS indetraibile,
           0::numeric AS differita
      FROM acq_tutte
    UNION ALL
    SELECT 'vendite_1', coalesce(nullif(codice, ''), '—'), nel_periodo,
           CASE WHEN natura <> '' AND natura NOT LIKE 'N6%' THEN 0 ELSE imponibile END,
           CASE WHEN natura <> '' AND natura NOT LIKE 'N6%' THEN imponibile ELSE 0 END,
           imposta, 0, 0,
           CASE WHEN esigibilita = 'D' THEN imposta ELSE 0 END
      FROM vend_tutte
    UNION ALL
    -- Il doppio passaggio: la stessa riga di acquisto, proiettata nel registro
    -- vendite che il codice indica. Stesso imponibile, stessa imposta.
    SELECT CASE coalesce(ic.registro, public.iva_registro_del_codice(a.codice))
             WHEN 'autofatture' THEN 'vendite_2' WHEN 'reverse_charge' THEN 'vendite_3' END,
           coalesce(nullif(a.codice, ''), '—'), a.nel_periodo,
           CASE WHEN a.natura <> '' AND a.natura NOT LIKE 'N6%' THEN 0 ELSE a.imponibile END,
           CASE WHEN a.natura <> '' AND a.natura NOT LIKE 'N6%' THEN a.imponibile ELSE 0 END,
           a.imposta, 0, 0, 0
      FROM acq_tutte a
      LEFT JOIN public.iva_codici ic ON ic.company_id = p_company AND ic.codice = a.codice
     WHERE coalesce(ic.registro, public.iva_registro_del_codice(a.codice)) IN ('autofatture', 'reverse_charge')
  ),
  righe AS (
    SELECT m.reg, m.codice,
           round(coalesce(sum(m.imponibile) FILTER (WHERE m.nel_periodo), 0), 2) AS imponibile,
           round(coalesce(sum(m.imposta) FILTER (WHERE m.nel_periodo), 0), 2) AS imposta,
           round(coalesce(sum(m.detraibile) FILTER (WHERE m.nel_periodo), 0), 2) AS detraibile,
           round(coalesce(sum(m.indetraibile) FILTER (WHERE m.nel_periodo), 0), 2) AS indetraibile,
           round(coalesce(sum(m.differita) FILTER (WHERE m.nel_periodo), 0), 2) AS differita,
           round(coalesce(sum(m.non_imp) FILTER (WHERE m.nel_periodo), 0), 2) AS non_imp,
           max(ic.descrizione) AS descrizione
      FROM mov m
      LEFT JOIN public.iva_codici ic ON ic.company_id = p_company AND ic.codice = m.codice
     WHERE m.reg IS NOT NULL
     GROUP BY m.reg, m.codice
  ),
  elenco(reg, nome, lato, ordine) AS (
    VALUES ('acquisti_1', 'Acquisti 1 — ACQUISTI', 'acquisti', 1),
           ('vendite_1', 'Vendite 1 — VENDITE', 'vendite', 2),
           ('vendite_2', 'Vendite 2 — AUTOFATTURE', 'vendite', 3),
           ('vendite_3', 'Vendite 3 — REVERSE CHARGE', 'vendite', 4)
  )
  SELECT jsonb_agg(jsonb_build_object(
           'chiave', e.reg, 'nome', e.nome, 'lato', e.lato, 'ordine', e.ordine,
           'righe', coalesce(d.righe, '[]'::jsonb),
           'totale', jsonb_build_object(
             'imponibile', coalesce(d.imponibile, 0), 'imposta', coalesce(d.imposta, 0),
             'imposta_detraibile', coalesce(d.detraibile, 0), 'imposta_indetraibile', coalesce(d.indetraibile, 0),
             'imposta_differita', coalesce(d.differita, 0), 'non_imponibile_esente', coalesce(d.non_imp, 0))
         ) ORDER BY e.ordine),
         (SELECT count(*)::int FROM righe WHERE codice = '—' AND (imponibile <> 0 OR imposta <> 0 OR non_imp <> 0)),
         (SELECT count(DISTINCT id)::int FROM rc WHERE nel_periodo),
         (SELECT count(DISTINCT id)::int FROM rc WHERE nel_periodo AND ignota),
         coalesce((SELECT jsonb_agg(s.x ORDER BY s.x ->> 'data', s.x ->> 'numero')
                     FROM (SELECT jsonb_build_object(
                                    'id', q.id, 'numero', q.numero_fattura,
                                    'data', q.data_fattura,
                                    'imponibile', round(sum(q.imponibile), 2)) AS x
                             FROM rc q WHERE q.nel_periodo AND q.ignota
                            GROUP BY q.id, q.numero_fattura, q.data_fattura) s),
                  '[]'::jsonb),
         -- I documenti del periodo, e quelli che non hanno il riepilogo per
         -- aliquota: lo stesso conteggio del motore, sui documenti e non sulle
         -- righe con importo diverso da zero.
         (SELECT count(*)::int FROM acq_doc WHERE nel_periodo),
         (SELECT count(*)::int FROM vend_doc WHERE nel_periodo),
         (SELECT count(*)::int FROM acq_doc
           WHERE nel_periodo AND NOT public.iva_ha_riepilogo(riepilogo)),
         (SELECT count(*)::int FROM vend_doc
           WHERE nel_periodo AND NOT public.iva_ha_riepilogo(riepilogo_iva)),
         -- Senza riepilogo E senza totali: entrano per 0,00. Sono questi a
         -- rendere un registro vuoto indistinguibile da un registro a zero.
         (SELECT count(*)::int FROM acq_doc
           WHERE nel_periodo AND NOT public.iva_ha_riepilogo(riepilogo)
             AND coalesce(imponibile_totale, 0) = 0 AND coalesce(iva_totale, 0) = 0)
       + (SELECT count(*)::int FROM vend_doc
           WHERE nel_periodo AND NOT public.iva_ha_riepilogo(riepilogo_iva)
             AND coalesce(imponibile_totale, 0) = 0 AND coalesce(iva_totale, 0) = 0)
    INTO v_registri, v_senza_codice, v_rc, v_rc_ignota, v_rc_elenco,
         v_acq, v_vend, v_acq_senza_riep, v_vend_senza_riep, v_senza_importi
    FROM elenco e
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
               'codice', r.codice, 'descrizione', coalesce(r.descrizione, ''),
               'imponibile', r.imponibile, 'imposta', r.imposta,
               'imposta_detraibile', r.detraibile, 'imposta_indetraibile', r.indetraibile,
               'imposta_differita', r.differita, 'non_imponibile_esente', r.non_imp)
             ORDER BY r.codice) AS righe,
             sum(r.imponibile) AS imponibile, sum(r.imposta) AS imposta,
             sum(r.detraibile) AS detraibile, sum(r.indetraibile) AS indetraibile,
             sum(r.differita) AS differita, sum(r.non_imp) AS non_imp
        FROM righe r
       WHERE r.reg = e.reg
         -- La riga vuota ha senso per un codice: dice «questo mese niente».
         -- Per i movimenti senza codice deducibile non dice nulla.
         AND (r.codice <> '—' OR r.imponibile <> 0 OR r.imposta <> 0 OR r.non_imp <> 0)
    ) d ON true;

  v_out := jsonb_build_object(
    'anno', p_anno, 'periodo', p_periodo,
    'periodicita', imp.periodicita, 'etichetta', v_etichetta, 'dal', v_dal, 'al', v_al,
    'registri', coalesce(v_registri, '[]'::jsonb),
    'documenti', jsonb_build_object(
      'acquisti', coalesce(v_acq, 0),
      'vendite', coalesce(v_vend, 0),
      'acquisti_senza_riepilogo', coalesce(v_acq_senza_riep, 0),
      'vendite_senza_riepilogo', coalesce(v_vend_senza_riep, 0),
      'documenti_senza_importi', coalesce(v_senza_importi, 0),
      'reverse_charge', coalesce(v_rc, 0),
      'reverse_charge_aliquota_ignota', coalesce(v_rc_ignota, 0),
      'reverse_charge_da_chiedere', coalesce(v_rc_elenco, '[]'::jsonb)));

  SELECT v_out || jsonb_build_object('totali_lato', coalesce(jsonb_object_agg(lato, tot), '{}'::jsonb))
    INTO v_out
    FROM (
      SELECT reg ->> 'lato' AS lato,
             jsonb_build_object(
               'imponibile', round(sum((reg #>> '{totale,imponibile}')::numeric), 2),
               'imposta', round(sum((reg #>> '{totale,imposta}')::numeric), 2),
               'imposta_detraibile', round(sum((reg #>> '{totale,imposta_detraibile}')::numeric), 2),
               'imposta_indetraibile', round(sum((reg #>> '{totale,imposta_indetraibile}')::numeric), 2),
               'imposta_differita', round(sum((reg #>> '{totale,imposta_differita}')::numeric), 2),
               'non_imponibile_esente', round(sum((reg #>> '{totale,non_imponibile_esente}')::numeric), 2)) AS tot
        FROM jsonb_array_elements(v_out -> 'registri') reg
       GROUP BY 1
    ) s;

  IF coalesce(v_senza_codice, 0) > 0 THEN
    v_avvisi := v_avvisi || jsonb_build_array(
      'Alcuni movimenti non hanno un codice IVA deducibile: compaiono sotto «—». Scrivi il codice sulla riga del documento per attribuirli.');
  END IF;

  -- Lo stesso cancello del motore, con le stesse parole di
  -- `liquidazione_iva_righi`: senza l'aliquota l'imposta del reverse charge
  -- non c'è, e un registro che la stampasse comunque mentirebbe.
  IF coalesce(v_rc_ignota, 0) > 0 THEN
    -- `::text` esplicito: `text[] || 'letterale'` Postgres lo legge come
    -- concatenazione di due array e si ferma con «malformed array literal».
    v_motivi := v_motivi || 'Nel registro ci sono fatture reverse charge senza aliquota di integrazione: indicala sul documento o col codice IVA della riga.'::text;
    v_avvisi := v_avvisi || jsonb_build_array(
      v_rc_ignota || CASE WHEN v_rc_ignota = 1 THEN ' fattura' ELSE ' fatture' END
      || ' in reverse charge senza aliquota di integrazione: NON integrate, perché l''aliquota non si presume.'
      || ' Indicala sul documento — in edilizia (art. 17 c. 6 DPR 633/72) è spesso il 4% o il 10% —'
      || ' oppure metti il codice IVA sulla riga (4RE, 10RE, 22RE).');
  END IF;

  -- Documenti senza il dettaglio per aliquota: quelli coi totali entrano sul
  -- totale IVA, quelli senza nemmeno i totali entrano per 0,00. In entrambi i
  -- casi il registro è incompleto, e un registro incompleto non si certifica.
  IF coalesce(v_acq_senza_riep, 0) + coalesce(v_vend_senza_riep, 0) > 0 THEN
    v_motivi := v_motivi || format(
      '%s documenti del periodo non hanno il riepilogo IVA per aliquota: il registro non è completo.',
      v_acq_senza_riep + v_vend_senza_riep)::text;
    v_avvisi := v_avvisi || jsonb_build_array(format(
      '%s documenti senza dettaglio per aliquota (%s acquisti, %s vendite): entrano nei registri col solo totale IVA.%s'
      || ' Completa il riepilogo IVA del documento perché i registri tornino.',
      v_acq_senza_riep + v_vend_senza_riep, v_acq_senza_riep, v_vend_senza_riep,
      CASE WHEN coalesce(v_senza_importi, 0) > 0
           THEN format(' Di questi %s non hanno nemmeno gli importi totali e entrano per 0,00: un periodo in cui gli importi mancano non è un periodo a zero.',
                       v_senza_importi)
           ELSE '' END));
  END IF;

  v_out := v_out || jsonb_build_object('calcolabile', cardinality(v_motivi) = 0);
  IF cardinality(v_motivi) > 0 THEN
    -- Tutti i motivi, non il più lieve: chi ne risolve uno deve vedere l'altro.
    v_out := v_out || jsonb_build_object('motivo', array_to_string(v_motivi, ' '),
                                         'motivi', to_jsonb(v_motivi));
  END IF;
  IF jsonb_array_length(v_avvisi) > 0 THEN
    v_out := v_out || jsonb_build_object('avvisi', v_avvisi);
  END IF;
  RETURN v_out;
END $function$;

REVOKE ALL ON FUNCTION public.iva_riepilogo_registri(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_riepilogo_registri(uuid, integer, integer) TO authenticated, service_role;
