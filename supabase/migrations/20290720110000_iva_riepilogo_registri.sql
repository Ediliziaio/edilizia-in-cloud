-- Riepilogo per registri IVA: la prima pagina del foglio dello studio (30/11/2026).
--
-- Lo studio commercialista di Edilizia Scavolo non stampa un riepilogo per
-- aliquota: stampa quattro registri, e dentro ogni registro una riga per
-- CODICE IVA (lotto 1, `iva_codici`). Le colonne sono sei — imponibile,
-- imposta, di cui detraibile, di cui indetraibile, di cui differita,
-- non imponibile/esente — più i totali per registro e per lato.
--
-- I quattro registri:
--   Acquisti 1 — ACQUISTI
--   Vendite 1  — VENDITE
--   Vendite 2  — AUTOFATTURE      (integrazioni intra CEE: TD17, TD18, TD19)
--   Vendite 3  — REVERSE CHARGE   (art. 17 c. 6)
--
-- IL DOPPIO PASSAGGIO. Un codice di reverse charge o di autofattura compare
-- in DUE registri nello stesso periodo, con lo stesso imponibile e la stessa
-- imposta: una volta in Acquisti 1 e una volta in Vendite 2 o Vendite 3. Non
-- è un errore, è il modo in cui l'IVA a debito e a credito si pareggiano. La
-- riga del registro vendite è una PROIEZIONE calcolata dalle righe di
-- acquisto, non una registrazione a sé: così i due numeri non possono
-- divergere. Quali codici si proiettano, e dove, lo dice il campo `registro`
-- dell'anagrafica (`reverse_charge`, `autofatture`); per lo storico di
-- un'azienda che l'anagrafica non l'ha ancora caricata risponde
-- `iva_registro_del_codice`, sulla forma del codice standard.
--
-- COSA ENTRA IN OGNI REGISTRO. La scomposizione è la stessa di
-- `liquidazione_iva_periodo` (`acq_tutte`), che NON si tocca: le righe di
-- acquisto portano imponibile e imposta; le integrazioni che emettiamo noi e
-- il reverse charge non integrato portano la sola imposta, perché il loro
-- imponibile è già sulla fattura integrata. Sommate per codice, imponibile e
-- imposta tornano al totale del registro.
--
-- LE COLONNE. `imposta` è l'imposta lorda: `imposta_detraibile` +
-- `imposta_indetraibile` fanno esattamente `imposta` (la quota indetraibile
-- viene dalla detraibilità scritta sulla fattura: è `ND10` e compagnia).
-- `imposta_differita` è invece un SOTTOINSIEME di `imposta`, non un addendo:
-- è l'IVA a esigibilità differita già registrata e non ancora esigibile.
-- L'IVA in scissione dei pagamenti resta dentro `imposta` del registro
-- vendite: la fattura è registrata, ed è la liquidazione a togliere l'imposta
-- che versa il committente (il motore la scorpora già nel VP4). Un registro
-- che non la stampasse non somiglierebbe più al registro.
-- `non_imponibile_esente` tiene gli importi che un'imponibile non sono —
-- esente art. 10, escluso art. 15, fuori campo — e per questo NON entra nella
-- colonna imponibile: è così che il totale di ottobre fa 221.974,51 con
-- 73,67 di non imponibile fuori dal conto.
--
-- LE RIGHE VUOTE. Lo studio elenca un codice anche a zero quando è stato
-- movimentato nell'anno: a marzo `4RE` c'è, senza movimenti. Lo riproduciamo,
-- perché una riga che compare e spare da un mese all'altro costringe a
-- ricontrollare se è un calo o un codice perso, e perché il foglio dei dodici
-- mesi resta confrontabile colonna per colonna. Costa una scansione
-- dell'anno invece del periodo: le righe si selezionano sull'anno con un
-- flag `nel_periodo`, e le somme filtrano su quello.
--
-- IL CODICE DELLA RIGA. Nessuna colonna nuova e nessuna migrazione di dati:
-- il codice si deduce in lettura (`iva_codice_deduci`), e se qualcuno l'ha
-- confermato scrivendolo nel riepilogo IVA della riga (`codice_iva`) quello
-- salvato vince — la stessa regola di `codiceIvaDellaRiga` in TypeScript.
-- Il riepilogo è già jsonb: confermare un codice è una scrittura sul
-- documento, non un ALTER TABLE su 628 tabelle.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Dove un codice standard compare ANCHE nel registro vendite, quando
-- l'anagrafica dell'azienda non lo dice (storico, azienda senza precarica).
-- Pura: sulla forma del codice, non sui dati.
CREATE OR REPLACE FUNCTION public.iva_registro_del_codice(p_codice text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT CASE
    WHEN upper(btrim(coalesce(p_codice, ''))) ~ '^[0-9]+(\.[0-9]+)?RE$' THEN 'reverse_charge'
    WHEN upper(btrim(coalesce(p_codice, ''))) ~ '^C[ES][0-9]+(\.[0-9]+)?$' THEN 'autofatture'
  END;
$function$;
REVOKE ALL ON FUNCTION public.iva_registro_del_codice(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_registro_del_codice(text) TO authenticated, service_role;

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
    SELECT f.id, f.data_fattura, f.imponibile_totale, f.iva_totale, f.riepilogo_iva AS riepilogo,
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
    SELECT a.id, a.integrazione, a.nel_periodo, a.detraibile_pct,
           upper(coalesce(r.value ->> 'natura', '')) AS natura,
           nullif(public.num_da_json(coalesce(nullif(r.value ->> 'aliquota', ''), nullif(r.value ->> 'aliquota_iva', ''))), 0) AS aliquota,
           upper(btrim(coalesce(r.value ->> 'codice_iva', ''))) AS codice_salvato,
           a.tipo_doc, a.tipo_integrazione, a.aliquota_integrazione, a.aliquota_reverse_charge,
           a.fattore * coalesce(public.num_da_json(r.value ->> 'imponibile'), 0) AS imponibile,
           a.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0) AS imposta
    FROM acq_doc a
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN public.iva_ha_riepilogo(a.riepilogo) THEN a.riepilogo ELSE '[]'::jsonb END) r
    WHERE public.iva_ha_riepilogo(a.riepilogo)
    UNION ALL
    SELECT a.id, a.integrazione, a.nel_periodo, a.detraibile_pct, '', NULL::numeric, '',
           a.tipo_doc, a.tipo_integrazione, a.aliquota_integrazione, a.aliquota_reverse_charge,
           a.fattore * coalesce(a.imponibile_totale, 0), a.fattore * coalesce(a.iva_totale, 0)
    FROM acq_doc a
    WHERE NOT (public.iva_ha_riepilogo(a.riepilogo))
  ),
  -- Reverse charge non integrato da un documento nostro: l'imposta la mette
  -- qui il motore, con l'aliquota della fattura o il 22% presunto.
  rc AS (
    SELECT a.id, r.nel_periodo, a.detraibile_pct,
           coalesce(a.aliquota_reverse_charge, 22) AS aliquota,
           round(r.imponibile * coalesce(a.aliquota_reverse_charge, 22) / 100, 2) AS imposta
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
             CASE WHEN r.natura LIKE 'N6%' THEN coalesce(r.aliquota_reverse_charge, r.aliquota_integrazione, r.aliquota, 22)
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
         (SELECT count(*)::int FROM righe WHERE codice = '—' AND (imponibile <> 0 OR imposta <> 0 OR non_imp <> 0))
    INTO v_registri, v_senza_codice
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
    'calcolabile', true, 'anno', p_anno, 'periodo', p_periodo,
    'periodicita', imp.periodicita, 'etichetta', v_etichetta, 'dal', v_dal, 'al', v_al,
    'registri', coalesce(v_registri, '[]'::jsonb));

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
    v_out := v_out || jsonb_build_object('avvisi', jsonb_build_array(
      'Alcuni movimenti non hanno un codice IVA deducibile: compaiono sotto «—». Scrivi il codice sulla riga del documento per attribuirli.'));
  END IF;
  RETURN v_out;
END $function$;

REVOKE ALL ON FUNCTION public.iva_riepilogo_registri(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_riepilogo_registri(uuid, integer, integer) TO authenticated, service_role;
