-- L12 — Pro-rata: dove si applica e dove no (30/11/2026)
--
-- Fino a oggi il motore faceva `vp5 := round(vp5 * pro_rata_percentuale / 100, 2)`:
-- moltiplicava il TOTALE dell'IVA detratta per la percentuale. Non è un buco, è un
-- numero errato per chiunque abbia compilato quel campo.
--
-- La norma (art. 19 c. 5 e art. 19-bis DPR 633/72; dal 1° gennaio 2027 Testo unico
-- IVA, D.Lgs. 19 gennaio 2026 n. 10) riduce con la percentuale di detrazione solo
-- l'imposta sugli acquisti a utilizzo PROMISCUO. L'art. 19 c. 2 toglie del tutto la
-- detrazione all'imposta afferente specificamente operazioni esenti o non soggette, e
-- l'imposta afferente specificamente operazioni imponibili si detrae intera: ridurla
-- col pro-rata la ridurrebbe due volte.
--
-- Quindi tre categorie, e il pro-rata tocca solo la seconda:
--   specifica_detraibile      → l'imposta si detrae intera (al netto dell'eventuale
--                               indetraibilità per oggetto indicata sulla fattura)
--   promiscuo                 → si applica la percentuale di pro-rata
--   specifica_non_detraibile  → l'imposta non si detrae per niente
--
-- Il valore predefinito è `promiscuo`: è il comportamento di oggi, è il prudente, e
-- non cambia nessun numero finché qualcuno non sceglie diversamente. Quali categorie di
-- acquisto siano, in concreto, afferenza specifica per un'impresa edile è la domanda 2
-- di docs/domande-commercialista-iva-20261130.md: APERTA. Qui c'è il meccanismo, non
-- l'elenco — l'elenco lo scrive chi risponde.
--
-- Percentuale provvisoria e definitiva sono due campi distinti: in corso d'anno si
-- applica la definitiva dell'anno precedente (proposta da `iva_pro_rata`), a fine anno
-- la definitiva dell'anno determina il conguaglio (`iva_pro_rata_conguaglio`), che sta
-- nella dichiarazione annuale e non nella LIPE: il prodotto lo calcola e lo dice, non
-- lo mette in un rigo.

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. L'afferenza, sul documento d'acquisto
-- ───────────────────────────────────────────────────────────────────────────────

alter table public.fatture_ricevute
  add column if not exists afferenza_iva text;

alter table public.fatture_ricevute
  drop constraint if exists fatture_ricevute_afferenza_iva_check;
alter table public.fatture_ricevute
  add constraint fatture_ricevute_afferenza_iva_check
  check (afferenza_iva is null
         or afferenza_iva in ('promiscuo', 'specifica_detraibile', 'specifica_non_detraibile'));

comment on column public.fatture_ricevute.afferenza_iva is
  'Afferenza dell''acquisto ai fini del pro-rata (art. 19 c. 2 e 5 DPR 633/72): specifica_detraibile = afferente a operazioni imponibili, l''IVA si detrae intera; promiscuo = il pro-rata si applica; specifica_non_detraibile = afferente a operazioni esenti, l''IVA non si detrae. NULL vale promiscuo, che è il prudente.';

-- Il GRANT di fatture_ricevute è di livello tabella: la colonna nuova è già
-- leggibile e scrivibile da `authenticated`. Verificato il 30/11/2026.

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. La classificazione: una sola funzione, e un valore sconosciuto vale promiscuo
-- ───────────────────────────────────────────────────────────────────────────────

create or replace function public.iva_afferenza(p_documento text, p_riga jsonb)
returns text language sql immutable set search_path to 'public' as $$
  with v as (
    select coalesce(
      nullif(lower(btrim(coalesce(p_riga ->> 'afferenza', ''))), ''),
      nullif(lower(btrim(coalesce(p_documento, ''))), ''),
      'promiscuo') as a
  )
  select case when v.a in ('promiscuo', 'specifica_detraibile', 'specifica_non_detraibile')
              then v.a else 'promiscuo' end
    from v;
$$;

comment on function public.iva_afferenza(text, jsonb) is
  'Afferenza di una riga d''acquisto ai fini del pro-rata: vince la riga del riepilogo IVA (chiave «afferenza»), poi il documento, poi «promiscuo». Un valore che non riconosce diventa «promiscuo»: il prudente, mai un errore silenzioso.';

revoke all on function public.iva_afferenza(text, jsonb) from public, anon;
grant execute on function public.iva_afferenza(text, jsonb) to authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Percentuale provvisoria e definitiva
-- ───────────────────────────────────────────────────────────────────────────────

alter table public.fiscalita_impostazioni_iva
  add column if not exists pro_rata_definitivo_percentuale numeric(5,2);

alter table public.fiscalita_impostazioni_iva
  drop constraint if exists fiscalita_impostazioni_iva_pro_rata_definitivo_check;
alter table public.fiscalita_impostazioni_iva
  add constraint fiscalita_impostazioni_iva_pro_rata_definitivo_check
  check (pro_rata_definitivo_percentuale is null
         or pro_rata_definitivo_percentuale between 0 and 100);

comment on column public.fiscalita_impostazioni_iva.pro_rata_percentuale is
  'Percentuale di pro-rata applicata nelle liquidazioni dell''anno (provvisoria, art. 19-bis). NULL = nessun pro-rata, salvo che l''anno precedente abbia una definitiva, che allora si propone.';
comment on column public.fiscalita_impostazioni_iva.pro_rata_definitivo_percentuale is
  'Percentuale definitiva dell''anno, quella della dichiarazione annuale. Serve a due cose: proporre la provvisoria dell''anno dopo e calcolare il conguaglio dell''anno (iva_pro_rata_conguaglio).';

-- Il GRANT di questa tabella è per colonna: senza questo, la colonna nuova non si
-- scrive dal browser e la pagina salva «senza errori» lasciando il campo com'era.
grant insert (pro_rata_definitivo_percentuale),
      update (pro_rata_definitivo_percentuale)
  on public.fiscalita_impostazioni_iva to authenticated;

-- Quale percentuale si applica, e da dove viene. SECURITY INVOKER: dentro il motore
-- (SECURITY DEFINER) legge la riga, da fuori la legge chi ha accesso all'azienda.
create or replace function public.iva_pro_rata(p_company uuid, p_anno integer)
returns jsonb language sql stable set search_path to 'public' as $$
  with a as (
    select pro_rata_percentuale as p, pro_rata_definitivo_percentuale as d
      from public.fiscalita_impostazioni_iva
     where company_id = p_company and anno = p_anno
  ), prec as (
    select pro_rata_definitivo_percentuale as d
      from public.fiscalita_impostazioni_iva
     where company_id = p_company and anno = p_anno - 1
  )
  select jsonb_build_object(
    'anno', p_anno,
    'percentuale', coalesce((select p from a), (select d from prec)),
    'fonte', case
      when (select p from a) is not null then 'anno'
      when (select d from prec) is not null then 'definitiva_anno_precedente'
      end,
    'definitiva_anno', (select d from a),
    'proposta_anno_precedente', (select d from prec));
$$;

comment on function public.iva_pro_rata(uuid, integer) is
  'La percentuale di pro-rata da applicare nelle liquidazioni dell''anno e la sua provenienza: la provvisoria scritta sull''anno, oppure la definitiva dell''anno precedente (art. 19-bis c. 5 DPR 633/72, percentuale provvisoria). NULL = nessun pro-rata.';

revoke all on function public.iva_pro_rata(uuid, integer) from public, anon;
grant execute on function public.iva_pro_rata(uuid, integer) to authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 4. Il motore: il pro-rata non moltiplica più il totale
-- ───────────────────────────────────────────────────────────────────────────────
--
-- Da qui in avanti `liquidazione_iva_periodo` e `liquidazione_iva_righi` sono scritte
-- per intero, non per sostituzione testuale come le migrazioni dal 20290721170000 al
-- 20290723120000. Il corpo qui sotto è quello di produzione del 30/11/2026 con le sole
-- modifiche dell'afferenza: chi le toccherà dopo parta da questo file, che è l'unico
-- posto dove la funzione si legge intera.

create or replace function public.liquidazione_iva_periodo(
  p_company_id uuid, p_periodo text, p_anno integer,
  p_mese integer default null, p_trimestre integer default null)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
DECLARE
  v_tipi_vendite text[] := ARRAY[
    'fattura','fattura_pa','nota_credito','nota_debito','autofattura',
    'fattura_riepilogativa','parcella','fattura_accompagnatoria',
    'integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue',
    'reverse_charge_interno'];
  v_tipi_integrazione text[] := ARRAY[
    'reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'];
  v_dal        date;
  v_al         date;
  v_etichetta  text;
  v_mesi       text[] := ARRAY['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno',
                               'Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
  v_out        jsonb;
  v_doc        jsonb;
BEGIN
  IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_anno IS NULL OR p_anno < 2000 OR p_anno > 2100 THEN
    RAISE EXCEPTION 'anno non valido: %', p_anno USING ERRCODE = '22023';
  END IF;
  IF p_periodo = 'mensile' THEN
    IF p_mese IS NULL OR p_mese < 1 OR p_mese > 12 THEN
      RAISE EXCEPTION 'mese non valido: %', p_mese USING ERRCODE = '22023';
    END IF;
    v_dal := make_date(p_anno, p_mese, 1);
    v_al  := (v_dal + interval '1 month' - interval '1 day')::date;
    v_etichetta := v_mesi[p_mese] || ' ' || p_anno;
  ELSIF p_periodo = 'trimestrale' THEN
    IF p_trimestre IS NULL OR p_trimestre < 1 OR p_trimestre > 4 THEN
      RAISE EXCEPTION 'trimestre non valido: %', p_trimestre USING ERRCODE = '22023';
    END IF;
    v_dal := make_date(p_anno, (p_trimestre - 1) * 3 + 1, 1);
    v_al  := (v_dal + interval '3 months' - interval '1 day')::date;
    v_etichetta := p_trimestre || '° Trimestre ' || p_anno;
  ELSE
    RAISE EXCEPTION 'periodo non valido: % (attesi "mensile" o "trimestrale")', p_periodo
      USING ERRCODE = '22023';
  END IF;
  WITH
  vend_doc AS (
    SELECT d.id, d.numero, d.data_emissione, d.origine,
           (d.tipo = ANY(v_tipi_integrazione)) AS integrazione,
           CASE WHEN d.tipo = 'nota_credito'
                 AND coalesce(d.totale_documento, coalesce(d.imponibile_totale, 0) + coalesce(d.iva_totale, 0)) > 0
                THEN -1 ELSE 1 END AS fattore,
           coalesce(nullif(d.esigibilita_iva, ''), 'I') AS esig_doc,
           d.imponibile_totale, d.iva_totale, d.riepilogo_iva,
           originale.id AS originale_id, coalesce(originale.detraibilita_percentuale, 100) AS detraibile_lipe,
           -- L'integrazione segue l'afferenza della fattura che integra: è lo stesso acquisto.
           originale.afferenza_iva AS afferenza_doc
    FROM public.fatture_vendite_iva d
    LEFT JOIN public.documenti_fiscali integrazione
      ON d.origine = 'nativa' AND d.tipo = ANY(v_tipi_integrazione)
      AND integrazione.id = d.id AND integrazione.company_id = d.company_id
    LEFT JOIN public.fatture_ricevute originale
      ON originale.id = integrazione.fattura_ricevuta_id AND originale.company_id = d.company_id
      AND originale.stato IN ('non_letta', 'letta', 'contabilizzata')
    WHERE d.company_id = p_company_id
      AND d.deleted_at IS NULL
      AND d.tipo = ANY(v_tipi_vendite)
      AND d.stato NOT IN ('bozza', 'annullata')
      AND d.data_emissione BETWEEN v_dal AND v_al
      AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali s WHERE s.id = d.id AND upper(coalesce(s.sdi_stato, '')) = 'NS')
  ),
  vend_righe AS (
    SELECT v.id, v.integrazione,
           upper(coalesce(r.value ->> 'natura', '')) AS natura,
           coalesce(nullif(r.value ->> 'aliquota', ''), nullif(r.value ->> 'aliquota_iva', ''), '—') AS aliquota,
           upper(coalesce(nullif(r.value ->> 'esigibilita', ''), v.esig_doc)) AS esigibilita,
           v.fattore * coalesce(public.num_da_json(r.value ->> 'imponibile'), 0) AS imponibile,
           v.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0)    AS imposta,
           public.iva_afferenza(v.afferenza_doc, r.value) AS afferenza
    FROM vend_doc v
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN public.iva_ha_riepilogo(v.riepilogo_iva) THEN v.riepilogo_iva ELSE '[]'::jsonb END) r
    WHERE public.iva_ha_riepilogo(v.riepilogo_iva)
    UNION ALL
    SELECT v.id, v.integrazione, '', '—', upper(v.esig_doc),
           v.fattore * coalesce(v.imponibile_totale, 0), v.fattore * coalesce(v.iva_totale, 0),
           public.iva_afferenza(v.afferenza_doc, NULL)
    FROM vend_doc v
    WHERE NOT (public.iva_ha_riepilogo(v.riepilogo_iva))
  ),
  acq_doc AS (
    SELECT f.id, f.numero_fattura, f.cedente_ragione_sociale AS fornitore, f.data_fattura, f.imponibile_totale,
           regexp_replace(upper(coalesce(f.cedente_piva, '')), '^IT', '') AS piva,
           f.integrazione,
           CASE WHEN (upper(coalesce(f.tipo_documento, '')) = 'TD04'
                      OR upper(coalesce(f.tipo_documento, '')) LIKE '%CREDIT%')
                 AND coalesce(f.totale_documento, coalesce(f.imponibile_totale, 0) + coalesce(f.iva_totale, 0)) > 0
                THEN -1 ELSE 1 END AS fattore,
           f.iva_totale,
           f.riepilogo_iva AS riepilogo,
           f.aliquota_reverse_charge, coalesce(f.detraibilita_percentuale, 100) AS detraibile_pct,
           f.afferenza_iva AS afferenza_doc,
           (f.afferenza_iva IS NULL) AS afferenza_non_indicata,
           (f.data_ricezione_sdi IS NULL AND f.ricezione_dichiarata_il IS NULL) AS senza_ricezione,
           (f.ricezione_origine = 'da_verificare') AS da_verificare,
           public.iva_detrazione_stato(extract(year from f.data_fattura)::int) AS termine_detrazione
    FROM public.fatture_ricevute_periodo_iva f
    WHERE f.company_id = p_company_id
      AND f.stato IN ('non_letta', 'letta', 'contabilizzata')
      AND f.data_fattura <= v_al
      AND f.data_fattura >= (v_dal - interval '13 months')::date
      AND f.data_detrazione BETWEEN v_dal AND v_al
      AND NOT (f.integrazione AND EXISTS (
            SELECT 1 FROM public.fatture_vendite_iva v
             WHERE v.company_id = f.company_id AND v.deleted_at IS NULL
               AND v.tipo = ANY(v_tipi_integrazione)
               AND v.numero = f.numero_fattura AND v.data_emissione = f.data_fattura))
  ),
  acq_righe AS (
    SELECT a.id, a.integrazione,
           coalesce(nullif(r.value ->> 'aliquota', ''), nullif(r.value ->> 'aliquota_iva', ''), '—') AS aliquota,
           upper(coalesce(r.value ->> 'natura', '')) AS natura,
           a.fattore * coalesce(public.num_da_json(r.value ->> 'imponibile'), 0) AS imponibile,
           a.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0) AS imposta, a.detraibile_pct,
           public.iva_afferenza(a.afferenza_doc, r.value) AS afferenza, r.value AS riga
    FROM acq_doc a
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN public.iva_ha_riepilogo(a.riepilogo) THEN a.riepilogo ELSE '[]'::jsonb END) r
    WHERE public.iva_ha_riepilogo(a.riepilogo)
    UNION ALL
    SELECT a.id, a.integrazione, '—', '',
           a.fattore * coalesce(a.imponibile_totale, 0), a.fattore * coalesce(a.iva_totale, 0), a.detraibile_pct,
           public.iva_afferenza(a.afferenza_doc, NULL), NULL::jsonb FROM acq_doc a
    WHERE NOT (public.iva_ha_riepilogo(a.riepilogo))
  ),
  rc AS (
    SELECT coalesce(public.iva_aliquota_testo(
             public.iva_rc_aliquota(p_company_id, a.aliquota_reverse_charge, r.riga)), '—') AS aliquota,
           (public.iva_rc_aliquota(p_company_id, a.aliquota_reverse_charge, r.riga) IS NULL) AS ignota,
           a.id, a.numero_fattura, a.fornitore, a.data_fattura,
           r.imponibile,
           round(r.imponibile * coalesce(
             public.iva_rc_aliquota(p_company_id, a.aliquota_reverse_charge, r.riga), 0) / 100, 2) AS imposta,
           a.detraibile_pct, r.afferenza
    FROM acq_doc a
    JOIN acq_righe r ON r.id = a.id AND r.natura LIKE 'N6%'
    WHERE NOT a.integrazione
      -- Integrata da qui: l'IVA è già nella TD16, contarla anche qui la raddoppia.
      AND NOT EXISTS (
        SELECT 1 FROM public.documenti_fiscali i
         WHERE i.fattura_ricevuta_id = a.id AND i.deleted_at IS NULL
           AND i.tipo = ANY(v_tipi_integrazione) AND i.stato NOT IN ('bozza', 'annullata'))
      AND NOT EXISTS (
        SELECT 1 FROM public.fatture_ricevute g
         WHERE g.company_id = p_company_id
           AND public.iva_ricevuta_e_integrazione(g.tipo_documento)
           AND regexp_replace(upper(coalesce(g.cedente_piva, '')), '^IT', '') = a.piva AND a.piva <> ''
           AND abs(abs(coalesce(g.imponibile_totale, 0)) - abs(coalesce(a.imponibile_totale, 0))) < 0.01
           AND g.data_fattura BETWEEN a.data_fattura AND a.data_fattura + 180)
  ),
  vend_tutte AS (
    SELECT aliquota, esigibilita, imponibile, imposta, 'documento' AS fonte FROM vend_righe
    UNION ALL
    SELECT aliquota, 'I', 0::numeric, imposta, 'integrazione_ricevuta' FROM acq_righe WHERE integrazione
    UNION ALL
    SELECT aliquota, 'I', 0::numeric, imposta, 'reverse_charge' FROM rc
  ),
  acq_tutte AS (
    SELECT aliquota, imponibile, round(imposta * detraibile_pct / 100, 2) AS imposta, afferenza FROM acq_righe
    UNION ALL
    SELECT aliquota, 0::numeric, imposta, afferenza FROM vend_righe WHERE integrazione
    UNION ALL
    SELECT aliquota, 0::numeric, round(imposta * detraibile_pct / 100, 2), afferenza FROM rc
  ),
  -- Le quote del VP5 per afferenza. Somma identica al VP5 di prima — l'IVA degli
  -- acquisti al netto dell'indetraibilità per oggetto, con le integrazioni già nette —
  -- ma divisa in tre, perché il pro-rata ne tocca una sola.
  vp5_quote AS (
    SELECT r.afferenza, round(r.imposta * r.detraibile_pct / 100, 2) AS imposta FROM acq_righe r
    UNION ALL
    SELECT r.afferenza, round(r.imposta * v.detraibile_lipe / 100, 2)
      FROM vend_righe r JOIN vend_doc v ON v.id = r.id WHERE r.integrazione
    UNION ALL
    SELECT afferenza, round(imposta * detraibile_pct / 100, 2) FROM rc
  ),
  tot AS (
    SELECT
      (SELECT coalesce(sum(imposta)    FILTER (WHERE esigibilita <> 'S'), 0) FROM vend_tutte) AS iva_vendite,
      (SELECT coalesce(sum(imponibile) FILTER (WHERE esigibilita <> 'S'), 0) FROM vend_tutte) AS imp_vendite,
      (SELECT coalesce(sum(imposta)    FILTER (WHERE esigibilita =  'S'), 0) FROM vend_tutte) AS iva_split,
      (SELECT coalesce(sum(imposta)    FILTER (WHERE esigibilita =  'D'), 0) FROM vend_tutte) AS iva_differita,
      (SELECT coalesce(sum(imposta)    FILTER (WHERE fonte = 'integrazione_ricevuta'), 0) FROM vend_tutte) AS iva_integrazioni,
      (SELECT coalesce(sum(imposta)    FILTER (WHERE fonte = 'reverse_charge'), 0) FROM vend_tutte) AS iva_rc,
      -- L'IVA afferente specificamente a operazioni esenti non è detraibile (art. 19 c. 2):
      -- non entra negli acquisti detratti e compare fra l'IVA indetraibile del periodo.
      (SELECT coalesce(sum(imposta) FILTER (WHERE afferenza <> 'specifica_non_detraibile'), 0) FROM acq_tutte) AS iva_acquisti,
      (SELECT coalesce(sum(imposta - round(imposta * detraibile_pct / 100, 2)), 0) FROM acq_righe)
        + (SELECT coalesce(sum(imposta - round(imposta * detraibile_pct / 100, 2)), 0) FROM rc)
        + (SELECT coalesce(sum(imposta) FILTER (WHERE afferenza = 'specifica_non_detraibile'), 0) FROM acq_tutte) AS iva_indetraibile,
      (SELECT coalesce(sum(imponibile), 0) FROM acq_tutte) AS imp_acquisti,
      (SELECT coalesce(sum(imposta) FILTER (WHERE afferenza <> 'specifica_non_detraibile'), 0) FROM vp5_quote) AS vp5_tot,
      (SELECT coalesce(sum(imposta) FILTER (WHERE afferenza = 'specifica_detraibile'), 0) FROM vp5_quote) AS vp5_specifica,
      (SELECT coalesce(sum(imposta) FILTER (WHERE afferenza = 'promiscuo'), 0) FROM vp5_quote) AS vp5_promiscuo,
      (SELECT coalesce(sum(imposta) FILTER (WHERE afferenza = 'specifica_non_detraibile'), 0) FROM vp5_quote) AS vp5_esclusa,
      (SELECT count(*) FROM vend_doc) AS n_vendite,
      (SELECT count(*) FROM acq_doc) + (SELECT count(*) FROM vend_doc WHERE integrazione) AS n_acquisti,
      (SELECT count(*) FROM acq_doc WHERE senza_ricezione) AS n_senza_ricezione,
      (SELECT count(*) FROM acq_doc WHERE da_verificare) AS n_da_verificare,
      (SELECT count(*) FROM acq_doc WHERE termine_detrazione = 'fuori_termine') AS n_fuori_termine,
      (SELECT count(*) FROM acq_doc WHERE termine_detrazione = 'termine_incerto') AS n_termine_incerto,
      (SELECT count(*) FROM acq_doc WHERE afferenza_non_indicata) AS n_afferenza_non_indicata,
      (SELECT count(*) FROM acq_doc WHERE integrazione) AS n_integrazioni,
      (SELECT count(DISTINCT id) FROM rc) AS n_rc,
      (SELECT count(DISTINCT id) FROM rc WHERE ignota) AS n_rc_ignota,
      (SELECT count(*) FROM acq_doc WHERE NOT (public.iva_ha_riepilogo(riepilogo))) AS n_acq_senza_riepilogo,
      (SELECT count(*) FROM vend_doc WHERE NOT (public.iva_ha_riepilogo(riepilogo_iva))) AS n_vend_senza_riepilogo
  ),
  aliquote AS (
    SELECT jsonb_agg(x ORDER BY x ->> 'lato', x ->> 'aliquota') AS righe FROM (
      SELECT jsonb_build_object('lato','vendite','aliquota',aliquota,
               'imponibile', round(sum(imponibile), 2), 'imposta', round(sum(imposta), 2)) AS x
      FROM vend_tutte GROUP BY aliquota
      UNION ALL
      SELECT jsonb_build_object('lato','acquisti','aliquota',aliquota,
               'imponibile', round(sum(imponibile), 2), 'imposta', round(sum(imposta), 2))
      FROM acq_tutte GROUP BY aliquota
    ) s
  )
  SELECT jsonb_build_object(
    'periodo', jsonb_build_object(
      'tipo', p_periodo, 'anno', p_anno, 'mese', p_mese, 'trimestre', p_trimestre,
      'dal', v_dal, 'al', v_al, 'etichetta', v_etichetta),
    'iva_vendite',        round(t.iva_vendite, 2),
    'iva_acquisti',       round(t.iva_acquisti, 2),
    'imponibile_vendite', round(t.imp_vendite, 2),
    'imponibile_acquisti',round(t.imp_acquisti, 2),
    'lipe', jsonb_build_object(
      'vp2', round((SELECT coalesce(sum(r.imponibile), 0) FROM vend_righe r
        WHERE NOT r.integrazione AND r.natura NOT IN ('N1', 'N2.2')), 2),
      'vp3', round((SELECT coalesce(sum(r.imponibile), 0) FROM acq_righe r
        WHERE NOT r.integrazione AND r.natura NOT IN ('N1', 'N2.2')), 2),
      'vp5', round(t.vp5_tot, 2),
      -- Il pro-rata si applica SOLO a vp5_promiscuo, e lo fa liquidazione_iva_righi.
      'vp5_afferenza_specifica', round(t.vp5_specifica, 2),
      'vp5_promiscuo', round(t.vp5_promiscuo, 2),
      'vp5_esclusa_afferenza', round(t.vp5_esclusa, 2),
      'vendite_importate_da_verificare', EXISTS (
        SELECT 1
          FROM vend_doc v
          CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN public.iva_ha_riepilogo(v.riepilogo_iva) THEN v.riepilogo_iva ELSE '[]'::jsonb END
          ) riepilogo
         WHERE v.origine = 'importata'
           AND coalesce(public.num_da_json(riepilogo.value ->> 'imposta'), 0) <> 0
           AND upper(coalesce(riepilogo.value ->> 'esigibilita', '')) NOT IN ('I', 'D', 'S')
      ),
      'integrazioni_senza_originale', (SELECT count(*) FROM vend_doc WHERE integrazione AND originale_id IS NULL),
      'esigibilita_differita', EXISTS (SELECT 1 FROM vend_righe WHERE esigibilita = 'D')
        OR EXISTS (
          SELECT 1 FROM public.documenti_fiscali d
          WHERE d.company_id = p_company_id AND d.deleted_at IS NULL
            AND d.tipo = ANY(v_tipi_vendite) AND d.stato NOT IN ('bozza', 'annullata')
            AND upper(coalesce(d.sdi_stato, '')) <> 'NS' AND d.data_emissione < v_dal
            AND (d.pagato_at IS NULL OR (d.pagato_at AT TIME ZONE 'Europe/Rome')::date >= v_dal)
            AND (upper(coalesce(d.esigibilita_iva, '')) = 'D'
              OR d.riepilogo_iva @> '[{"esigibilita":"D"}]'::jsonb)
        )
    ),
    'saldo', round(t.iva_vendite - t.iva_acquisti, 2), 'iva_indetraibile', round(t.iva_indetraibile, 2),
    'documenti', jsonb_build_object('vendite', t.n_vendite, 'acquisti', t.n_acquisti,
                                    'acquisti_senza_data_ricezione', t.n_senza_ricezione,
                                    'acquisti_ricezione_da_verificare', t.n_da_verificare,
                                    'acquisti_fuori_termine_detrazione', t.n_fuori_termine,
                                    'acquisti_termine_detrazione_incerto', t.n_termine_incerto,
                                    'acquisti_afferenza_non_indicata', t.n_afferenza_non_indicata,
                                    'integrazioni_ricevute', t.n_integrazioni,
                                    'reverse_charge', t.n_rc,
                                    'reverse_charge_aliquota_presunta', t.n_rc_ignota,
                                    'reverse_charge_aliquota_ignota', t.n_rc_ignota,
                                    'reverse_charge_da_chiedere', coalesce((
                                      SELECT jsonb_agg(s.x ORDER BY s.x ->> 'data', s.x ->> 'numero')
                                        FROM (SELECT jsonb_build_object(
                                                       'id', q.id, 'numero', q.numero_fattura,
                                                       'data', q.data_fattura, 'fornitore', q.fornitore,
                                                       'imponibile', round(sum(q.imponibile), 2)) AS x
                                                FROM rc q WHERE q.ignota
                                               GROUP BY q.id, q.numero_fattura, q.data_fattura, q.fornitore) s),
                                      '[]'::jsonb),
                                    'acquisti_senza_riepilogo', t.n_acq_senza_riepilogo,
                                    'vendite_senza_riepilogo', t.n_vend_senza_riepilogo),
    'escluso', jsonb_build_object(
      'split_payment', round(t.iva_split, 2),
      'nota', 'IVA in scissione dei pagamenti: la versa il committente'),
    'integrazioni', jsonb_build_object(
      'iva_integrazioni_ricevute', round(t.iva_integrazioni, 2),
      'iva_reverse_charge', round(t.iva_rc, 2),
      'nota', 'IVA di integrazioni, autofatture e reverse charge: a debito e a credito per lo stesso importo'),
    'esigibilita_differita', round(t.iva_differita, 2),
    'dettaglio_aliquote', coalesce(a.righe, '[]'::jsonb)
  ), to_jsonb(t)
  INTO v_out, v_doc
  FROM tot t CROSS JOIN aliquote a;
  IF (v_doc ->> 'n_vendite')::int = 0 AND (v_doc ->> 'n_acquisti')::int = 0 THEN
    RETURN v_out || jsonb_build_object(
      'calcolabile', false,
      'motivo', format(
        'Nessun documento fiscale nel periodo %s: non c''è nulla da liquidare e non è possibile confermare un saldo. Verifica che le fatture emesse e il cassetto SdI siano aggiornati.',
        v_etichetta)
    );
  END IF;
  RETURN v_out || jsonb_build_object(
    'calcolabile', true,
    'ipotesi', jsonb_build_array(
      'IVA sugli acquisti al netto della quota indetraibile indicata su ogni fattura; senza indicazione è detraibile al 100%',
      'Esigibilità differita (IVA per cassa) conteggiata alla data del documento, non a quella dell''incasso',
      'Acquisti nel periodo in cui sono stati ricevuti dallo SDI (o nel mese della fattura se ricevuti entro il 15 del mese dopo). '
        || CASE WHEN (v_doc ->> 'n_senza_ricezione')::int > 0
             THEN (v_doc ->> 'n_senza_ricezione') || ' senza data di ricezione (importati da gestionali o caricati a mano): collocati alla data della fattura'
                  || CASE WHEN (v_doc ->> 'n_da_verificare')::int > 0
                       THEN ', di cui ' || (v_doc ->> 'n_da_verificare') || ' di fine dicembre da verificare: se arrivati a gennaio vanno nell''anno dopo'
                       ELSE '' END
             ELSE 'Tutti con data di ricezione (dallo SDI o dichiarata)' END
    )
    || CASE WHEN (v_doc ->> 'n_rc_ignota')::int > 0 THEN jsonb_build_array(
         (v_doc ->> 'n_rc_ignota') || ' fatture in reverse charge senza aliquota di integrazione: NON integrate, perché l''aliquota non si presume. Indicala sul documento — in edilizia (art. 17 c. 6 DPR 633/72) è spesso il 4% o il 10% — oppure metti il codice IVA sulla riga (4RE, 10RE, 22RE)')
       ELSE '[]'::jsonb END
    || CASE WHEN (v_doc ->> 'n_acq_senza_riepilogo')::int + (v_doc ->> 'n_vend_senza_riepilogo')::int > 0 THEN jsonb_build_array(
         ((v_doc ->> 'n_acq_senza_riepilogo')::int + (v_doc ->> 'n_vend_senza_riepilogo')::int) || ' documenti senza dettaglio per aliquota (righe assenti o che non tornano col totale): contati sul totale IVA')
       ELSE '[]'::jsonb END
  );
END;
$function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 5. I righi: il pro-rata sulla sola quota promiscua
-- ───────────────────────────────────────────────────────────────────────────────

create or replace function public.liquidazione_iva_righi(
  p_company uuid, p_anno integer, p_periodo integer, p_manuali jsonb default '{}'::jsonb)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
DECLARE
  imp public.fiscalita_impostazioni_iva;
  v_mensile boolean; v_trim_lipe int; v_dal date; v_al date; v_max int; b jsonb; prec jsonb;
  vp2 numeric; vp3 numeric; vp4 numeric; vp5 numeric; a numeric;
  vp6d numeric; vp6c numeric; vp7 numeric := 0; vp8 numeric := 0; vp9 numeric; vp10 numeric; vp11 numeric; vp12 numeric := 0;
  vp13 numeric; v_metodo int; base numeric; tot numeric; v_usato numeric; v_disp numeric;
  v_avvisi jsonb := '[]'::jsonb;
  v_etichetta text;
  v_cassa jsonb; v_motivo_registro text; v_motivo_riporto text;
  v_totali_registro boolean; v_campo text; v_fuori_norma text;
  v_versamento_prec jsonb;
  v_anteprima jsonb;
  v_debito_riportabile numeric := 0; v_credito_riportabile numeric := 0;
  v_prorata jsonb; v_prorata_pct numeric;
  v_vp5_specifica numeric; v_vp5_promiscuo numeric; v_vp5_esclusa numeric;
  m jsonb := coalesce(p_manuali, '{}'::jsonb);
BEGIN
  IF auth.uid() IS NULL OR public.user_can_access_company(p_company) IS NOT TRUE
     OR NOT (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
             OR public.user_can_write_accountant_company(p_company)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO imp FROM public.fiscalita_impostazioni_iva WHERE company_id = p_company AND anno = p_anno;
  IF imp.company_id IS NULL OR imp.periodicita IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo', 'Compila le Impostazioni IVA dell''anno.');
  END IF;

  IF imp.regime = 'forfettario' THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo', 'Il regime forfettario non fa la liquidazione IVA né la comunicazione LIPE.');
  END IF;
  IF imp.attivita_separate OR imp.regime = 'altro' THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo',
      'Per contabilità separate e regimi IVA speciali occorre predisporre la comunicazione con il consulente.');
  END IF;
  v_mensile := imp.periodicita = 'mensile';
  v_max := CASE WHEN v_mensile THEN 12 ELSE 4 END;
  IF p_periodo IS NULL OR p_periodo < 1 OR p_periodo > v_max THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;
  IF v_mensile THEN
    v_dal := make_date(p_anno, p_periodo, 1);
    v_al := (v_dal + interval '1 month - 1 day')::date;
    v_etichetta := initcap(to_char(v_dal, 'TMMonth'));
  ELSE
    v_dal := make_date(p_anno, (p_periodo - 1) * 3 + 1, 1);
    v_al := (v_dal + interval '3 months - 1 day')::date;
    v_etichetta := p_periodo || '° trimestre';
    v_trim_lipe := CASE WHEN p_periodo = 4 AND imp.periodicita = 'trimestrale' THEN 5 ELSE p_periodo END;
  END IF;

  -- La percentuale applicabile: quella scritta sull'anno o, se manca, la definitiva
  -- dell'anno precedente (percentuale provvisoria, art. 19-bis c. 5 DPR 633/72).
  v_prorata := public.iva_pro_rata(p_company, p_anno);
  v_prorata_pct := (v_prorata ->> 'percentuale')::numeric;

  -- Stima dalle fatture (24/11/2026): anche quando il periodo non si può ancora confermare
  -- (precedente non confermato, date di ricezione incerte, riepiloghi mancanti) la persona
  -- deve vedere i numeri. Non si conferma da qui: serve solo a leggere.
  b := public.liquidazione_iva_periodo(p_company,
         CASE WHEN v_mensile THEN 'mensile' ELSE 'trimestrale' END, p_anno,
         CASE WHEN v_mensile THEN p_periodo END, CASE WHEN v_mensile THEN NULL ELSE p_periodo END);
  v_cassa := private.lipe_corrispettivi_cassa(p_company,v_dal,v_al);
  v_vp5_specifica := coalesce((b #>> '{lipe,vp5_afferenza_specifica}')::numeric, 0);
  v_vp5_promiscuo := coalesce((b #>> '{lipe,vp5_promiscuo}')::numeric, 0);
  v_vp5_esclusa   := coalesce((b #>> '{lipe,vp5_esclusa_afferenza}')::numeric, 0);
  v_anteprima := jsonb_build_object(
    'vp2', coalesce((b #>> '{lipe,vp2}')::numeric, 0) + coalesce((v_cassa->>'imponibile')::numeric, 0),
    'vp3', coalesce((b #>> '{lipe,vp3}')::numeric, 0),
    'vp4', coalesce((b ->> 'iva_vendite')::numeric, 0) + coalesce((v_cassa->>'iva')::numeric, 0),
    'vp5', CASE WHEN v_prorata_pct IS NOT NULL
                THEN v_vp5_specifica + round(v_vp5_promiscuo * v_prorata_pct / 100, 2)
                ELSE coalesce((b #>> '{lipe,vp5}')::numeric, 0) END,
    'documenti', b -> 'documenti');

  IF p_periodo > 1 THEN
    SELECT data_summary INTO prec FROM public.fiscal_reports
     WHERE company_id = p_company AND report_type = 'lipe'
       AND period_end = v_dal - 1 AND status IN ('reviewed_commercialista', 'submitted', 'accepted_ade');
    IF prec IS NULL THEN
      RETURN jsonb_build_object('calcolabile', false, 'etichetta', v_etichetta, 'dal', v_dal, 'al', v_al,
        'motivo', 'Conferma prima il periodo precedente.', 'anteprima', v_anteprima);
    END IF;
  END IF;

  v_totali_registro := coalesce(m -> 'totali_registro' = 'true'::jsonb, false);
  v_motivo_registro := CASE
    WHEN imp.iva_per_cassa THEN 'L’IVA per cassa dipende dagli incassi e dai pagamenti del periodo.'
    WHEN (v_cassa->>'presente')::boolean AND NOT (v_cassa->>'completa')::boolean
      THEN 'Verifica e registra le chiusure di Cassa in Cloud o riporta i totali del Registro IVA.'
    WHEN coalesce((b #>> '{documenti,reverse_charge_aliquota_presunta}')::int, 0) > 0
      THEN 'Nel registro ci sono fatture reverse charge senza aliquota di integrazione: indicala sul documento o col codice IVA della riga.'
    WHEN coalesce((b #>> '{documenti,acquisti_fuori_termine_detrazione}')::int, 0) > 0
      THEN 'Nel periodo ci sono acquisti il cui termine di detrazione è scaduto (art. 19 c. 1 DPR 633/72): togli la detrazione o chiedi al commercialista.'
    WHEN coalesce((b #>> '{documenti,acquisti_senza_data_ricezione}')::int, 0) > 0
      THEN 'Verifica il periodo di registrazione degli acquisti senza data di ricezione certa.'
    WHEN coalesce((b #>> '{documenti,acquisti_senza_riepilogo}')::int, 0)
        + coalesce((b #>> '{documenti,vendite_senza_riepilogo}')::int, 0) > 0
      THEN 'Manca il riepilogo IVA di alcuni documenti.'
    WHEN coalesce((b #>> '{documenti,integrazioni_ricevute}')::int, 0)
        + coalesce((b #>> '{lipe,integrazioni_senza_originale}')::int, 0) > 0
      THEN 'Verifica le integrazioni e le fatture originali nel registro, per contare ogni imponibile una sola volta.'
    WHEN coalesce((b #>> '{lipe,vendite_importate_da_verificare}')::boolean, false)
      THEN 'Per alcune fatture di vendita importate manca l’esigibilità IVA. Verifica i totali sul Registro IVA.'
    WHEN coalesce((b #>> '{lipe,esigibilita_differita}')::boolean, false) THEN
      'Verifica l’IVA a esigibilità differita in base al periodo in cui è divenuta esigibile.'
    WHEN coalesce((b ->> 'calcolabile')::boolean, false) IS NOT TRUE AND NOT (
      (v_cassa->>'presente')::boolean AND (v_cassa->>'completa')::boolean
      AND coalesce((b#>>'{documenti,vendite}')::int,-1)=0 AND coalesce((b#>>'{documenti,acquisti}')::int,-1)=0
    ) THEN
      coalesce(b ->> 'motivo', 'Dati insufficienti per il calcolo.')
    END;

  IF v_totali_registro THEN
    FOREACH v_campo IN ARRAY ARRAY['vp2', 'vp3', 'vp4', 'vp5'] LOOP
      IF jsonb_typeof(m -> v_campo) IS DISTINCT FROM 'number'
         OR abs((m ->> v_campo)::numeric) >= 1000000000000 THEN
        RETURN jsonb_build_object('calcolabile', false, 'richiede_registro', true,
          'motivo', coalesce(v_motivo_registro || ' ', '') || 'Inserisci tutti i righi da VP2 a VP5 verificati sul registro IVA.');
      END IF;
      -- Un numero possibile, non soltanto un numero: VP2–VP5 sono ammontari.
      v_fuori_norma := public.lipe_rigo_motivo(v_campo, (m ->> v_campo)::numeric);
      IF v_fuori_norma IS NOT NULL THEN
        RETURN jsonb_build_object('calcolabile', false, 'richiede_registro', true,
          'dal', v_dal, 'al', v_al, 'motivo', v_fuori_norma, 'anteprima', v_anteprima);
      END IF;
    END LOOP;
    vp2 := round((m ->> 'vp2')::numeric, 2);
    vp3 := round((m ->> 'vp3')::numeric, 2);
    vp4 := round((m ->> 'vp4')::numeric, 2);
    vp5 := round((m ->> 'vp5')::numeric, 2);
  ELSIF v_motivo_registro IS NOT NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'richiede_registro', true, 'dal', v_dal, 'al', v_al,
      'motivo', v_motivo_registro, 'anteprima', v_anteprima);
  ELSE
    vp2 := (b #>> '{lipe,vp2}')::numeric;
    vp3 := (b #>> '{lipe,vp3}')::numeric;
    vp2 := vp2 + coalesce((v_cassa->>'imponibile')::numeric,0);
    vp4 := (b ->> 'iva_vendite')::numeric + coalesce((v_cassa->>'iva')::numeric,0);
    IF (v_cassa->>'presente')::boolean THEN
      v_avvisi:=v_avvisi||jsonb_build_array('Incluse le chiusure registrate di Cassa in Cloud.');
    END IF;
    vp5 := (b #>> '{lipe,vp5}')::numeric;
  END IF;

  -- Il pro-rata (art. 19 c. 5 DPR 633/72) riduce la SOLA quota promiscua, e la riduce
  -- dopo l'indetraibilità per oggetto, che il motore ha già tolto: un acquisto
  -- detraibile al 40% con pro-rata al 60% si detrae al 24%, non al 36% né al 60%.
  -- L'imposta afferente specificamente a operazioni imponibili resta intera; quella
  -- afferente a operazioni esenti è già fuori dal VP5 (art. 19 c. 2).
  IF NOT v_totali_registro AND v_prorata_pct IS NOT NULL THEN
    vp5 := v_vp5_specifica + round(v_vp5_promiscuo * v_prorata_pct / 100, 2);
    v_avvisi := v_avvisi || to_jsonb(format(
      'Pro-rata al %s%%: ridotta la sola IVA degli acquisti a utilizzo promiscuo (%s €). L''IVA afferente specificamente a operazioni imponibili (%s €) resta intera.',
      trim_scale(v_prorata_pct), trim_scale(round(v_vp5_promiscuo, 2)), trim_scale(round(v_vp5_specifica, 2))));
    IF v_prorata ->> 'fonte' = 'definitiva_anno_precedente' THEN
      v_avvisi := v_avvisi || to_jsonb(format(
        'La percentuale è quella definitiva del %s, applicata in via provvisoria: il conguaglio si fa in dichiarazione annuale.',
        p_anno - 1));
    END IF;
    IF coalesce((b #>> '{documenti,acquisti_afferenza_non_indicata}')::int, 0) > 0 THEN
      v_avvisi := v_avvisi || to_jsonb(format(
        '%s fatture d''acquisto senza afferenza indicata: contate come promiscue, quindi ridotte dal pro-rata. Indica l''afferenza dove l''acquisto riguarda solo operazioni imponibili.',
        (b #>> '{documenti,acquisti_afferenza_non_indicata}')));
    END IF;
  END IF;
  IF NOT v_totali_registro AND v_vp5_esclusa > 0 THEN
    v_avvisi := v_avvisi || to_jsonb(format(
      'Esclusa dalla detrazione l''IVA di acquisti afferenti specificamente a operazioni esenti: %s € (art. 19 c. 2 DPR 633/72).',
      trim_scale(round(v_vp5_esclusa, 2))));
  END IF;

  a := vp4 - vp5;
  vp6d := greatest(a, 0);
  vp6c := greatest(-a, 0);

  IF prec IS NOT NULL THEN
    v_versamento_prec := private.f24_iva_da_liquidazione(prec, v_dal - 1);
    IF v_versamento_prec ->> 'stato' = 'riporto' AND NOT EXISTS (
      SELECT 1 FROM public.f24_entries f WHERE f.company_id = p_company AND f.anno = p_anno
        AND f.mese = (v_versamento_prec->>'mese')::int AND f.tributo_code = v_versamento_prec->>'codice'
        AND (f.stato = 'pagato' OR f.data_pagamento IS NOT NULL)
    ) THEN
      v_debito_riportabile := (prec #>> '{righi,vp14_debito}')::numeric;
    END IF;
    v_credito_riportabile := coalesce((prec #>> '{righi,vp14_credito}')::numeric, 0);
  END IF;

  vp7 := round(coalesce((m ->> 'vp7')::numeric, 0), 2);
  vp8 := round(coalesce((m ->> 'vp8')::numeric, v_credito_riportabile), 2);
  IF v_debito_riportabile > 0 AND m ->> 'vp7' IS NULL THEN
    v_motivo_riporto := 'Indica in VP7 il debito del periodo precedente effettivamente rinviato, oppure 0 se già versato.';
  ELSIF vp7 < 0 OR vp7 > v_debito_riportabile THEN
    v_motivo_riporto := format('Il debito riportabile in VP7 è al massimo %s €.', v_debito_riportabile);
  ELSIF vp8 < 0 OR vp8 > v_credito_riportabile THEN
    v_motivo_riporto := format('Il credito riportabile in VP8 è al massimo %s €.', v_credito_riportabile);
  END IF;
  IF v_motivo_riporto IS NOT NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo', v_motivo_riporto,
      'dal', v_dal, 'al', v_al, 'richiede_registro', v_motivo_registro IS NOT NULL,
      'debito_riportabile', v_debito_riportabile, 'credito_riportabile', v_credito_riportabile);
  END IF;

  SELECT coalesce(sum((data_summary #>> '{righi,vp9}')::numeric), 0) INTO v_usato
    FROM public.fiscal_reports
   WHERE company_id = p_company AND report_type = 'lipe' AND period_start >= make_date(p_anno, 1, 1)
     AND period_end < v_dal AND status IN ('reviewed_commercialista', 'submitted', 'accepted_ade');
  v_disp := greatest(coalesce(imp.credito_anno_precedente, 0) - v_usato, 0);
  vp9 := round(coalesce((m ->> 'vp9')::numeric, least(v_disp, greatest(vp6d - vp6c + vp7 - vp8, 0))), 2);
  IF vp9 < -least(greatest(v_usato, 0), vp8) OR vp9 > v_disp THEN
    RETURN jsonb_build_object('calcolabile', false, 'etichetta', v_etichetta, 'dal', v_dal, 'al', v_al,
      'motivo', format('Nel VP9 il credito utilizzabile è %s € e si possono estromettere fino a %s €.', v_disp, least(greatest(v_usato, 0), vp8)),
      'debito_riportabile', v_debito_riportabile, 'credito_riportabile', v_credito_riportabile);
  END IF;
  vp10 := round(coalesce((m ->> 'vp10')::numeric, 0), 2);
  vp11 := round(coalesce((m ->> 'vp11')::numeric, 0), 2);
  vp13 := round(coalesce((m ->> 'vp13')::numeric, 0), 2);
  IF least(vp10, vp11, vp13) < 0 THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo', 'VP10, VP11 e VP13 non ammettono importi negativi.');
  END IF;

  base := vp6d - vp6c + vp7 - vp8 - vp9 - vp10;
  IF vp11 > 0 AND (vp11 > vp6d + vp7 - vp8 - vp9 - vp10 OR v_trim_lipe = 5) THEN
    RETURN jsonb_build_object('calcolabile', false, 'etichetta', v_etichetta, 'dal', v_dal, 'al', v_al,
      'motivo', 'I crediti d''imposta non possono superare il dovuto del periodo.');
  END IF;
  base := base - vp11;

  IF imp.periodicita = 'trimestrale' AND p_periodo <= 3 AND base > 0 THEN
    vp12 := round(base * 0.01, 2);
  END IF;

  IF vp13 > 0 THEN
    IF NOT ((v_mensile AND p_periodo = 12) OR (NOT v_mensile AND p_periodo = 4)) THEN
      RETURN jsonb_build_object('calcolabile', false, 'motivo',
        'VP13 si può compilare solo a dicembre o nel quarto trimestre.');
    ELSIF vp13 < 103.29 THEN
      RETURN jsonb_build_object('calcolabile', false, 'etichetta', v_etichetta, 'dal', v_dal, 'al', v_al,
        'motivo', 'L''acconto si indica solo da 103,29 €.');
    ELSE
      v_metodo := CASE imp.metodo_acconto WHEN 'storico' THEN 1 WHEN 'previsionale' THEN 2 WHEN 'analitico' THEN 3 ELSE 1 END;
    END IF;
  END IF;

  tot := vp6d - vp6c + vp7 + vp12 - vp11 - vp8 - vp9 - vp10 - vp13;

  IF v_trim_lipe = 5 THEN
    v_avvisi := v_avvisi || to_jsonb('Quarto trimestre: il saldo si determina nella dichiarazione annuale.'::text);
  END IF;
  IF v_totali_registro THEN
    v_avvisi := v_avvisi || to_jsonb('VP2–VP5 inseriti dai registri IVA. Il pro-rata deve essere già incluso nel VP5.'::text);
  ELSIF coalesce((b ->> 'iva_indetraibile')::numeric, 0) > 0 THEN
    v_avvisi := v_avvisi || to_jsonb(format('IVA non detraibile del periodo: %s € (indicata sulle singole fatture).', b ->> 'iva_indetraibile'));
  END IF;

  RETURN jsonb_build_object(
    'calcolabile', true, 'etichetta', v_etichetta,
    'versamento', private.f24_iva_versamento(p_anno, CASE WHEN v_mensile THEN p_periodo END, v_trim_lipe, greatest(tot,0)), 'dal', v_dal, 'al', v_al, 'anno', p_anno,
    'periodicita', imp.periodicita,
    'mese', CASE WHEN v_mensile THEN p_periodo END,
    'trimestre', v_trim_lipe,
    'trimestre_solare', CASE WHEN v_mensile THEN ((p_periodo - 1) / 3) + 1 ELSE p_periodo END,
    'credito_anno_disponibile', v_disp,
    'debito_riportabile', v_debito_riportabile, 'credito_riportabile', v_credito_riportabile,
    'fonte_lipe', CASE WHEN v_totali_registro THEN 'registro' ELSE 'fatture' END,
    'avvisi', v_avvisi,
    'documenti', b -> 'documenti',
    'ipotesi', b -> 'ipotesi',
    'pro_rata', v_prorata || jsonb_build_object(
      'applicato', NOT v_totali_registro AND v_prorata_pct IS NOT NULL,
      'vp5_afferenza_specifica', v_vp5_specifica,
      'vp5_promiscuo', v_vp5_promiscuo,
      'vp5_esclusa_afferenza', v_vp5_esclusa),
    'righi', jsonb_build_object(
      'vp2', vp2, 'vp3', vp3, 'vp4', vp4, 'vp5', vp5, 'vp6_debito', vp6d, 'vp6_credito', vp6c,
      'vp7', vp7, 'vp8', vp8, 'vp9', vp9, 'vp10', vp10, 'vp11', vp11, 'vp12', vp12,
      'vp13', vp13, 'vp13_metodo', v_metodo,
      'vp14_debito', greatest(tot, 0), 'vp14_credito', greatest(-tot, 0)));
END $function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 6. Il conguaglio di fine anno
-- ───────────────────────────────────────────────────────────────────────────────
--
-- Differenza fra la percentuale definitiva dell'anno e quella applicata nelle
-- liquidazioni, sulla quota promiscua dell'anno. Il rigo sta nella dichiarazione
-- annuale, non nella LIPE: qui si produce il numero, da portare al commercialista.
-- Chiama il motore una volta per periodo: è un calcolo annuale, su richiesta.

create or replace function public.iva_pro_rata_conguaglio(p_company uuid, p_anno integer)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
DECLARE
  imp public.fiscalita_impostazioni_iva;
  v_prorata jsonb; v_applicata numeric; v_definitiva numeric;
  v_mensile boolean; v_max int; i int;
  b jsonb; v_promiscuo numeric := 0; v_specifica numeric := 0; v_esclusa numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR public.user_can_access_company(p_company) IS NOT TRUE
     OR NOT (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
             OR public.user_can_write_accountant_company(p_company)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO imp FROM public.fiscalita_impostazioni_iva WHERE company_id = p_company AND anno = p_anno;
  IF imp.company_id IS NULL OR imp.periodicita IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'motivo', 'Compila le Impostazioni IVA dell''anno.');
  END IF;

  v_prorata := public.iva_pro_rata(p_company, p_anno);
  v_applicata := (v_prorata ->> 'percentuale')::numeric;
  v_definitiva := imp.pro_rata_definitivo_percentuale;

  IF v_definitiva IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'anno', p_anno,
      'percentuale_applicata', v_applicata,
      'motivo', 'Indica la percentuale di pro-rata definitiva dell''anno, quella della dichiarazione annuale.');
  END IF;

  v_mensile := imp.periodicita = 'mensile';
  v_max := CASE WHEN v_mensile THEN 12 ELSE 4 END;
  FOR i IN 1..v_max LOOP
    b := public.liquidazione_iva_periodo(p_company,
           CASE WHEN v_mensile THEN 'mensile' ELSE 'trimestrale' END, p_anno,
           CASE WHEN v_mensile THEN i END, CASE WHEN v_mensile THEN NULL ELSE i END);
    v_promiscuo := v_promiscuo + coalesce((b #>> '{lipe,vp5_promiscuo}')::numeric, 0);
    v_specifica := v_specifica + coalesce((b #>> '{lipe,vp5_afferenza_specifica}')::numeric, 0);
    v_esclusa   := v_esclusa   + coalesce((b #>> '{lipe,vp5_esclusa_afferenza}')::numeric, 0);
  END LOOP;

  RETURN jsonb_build_object(
    'calcolabile', true, 'anno', p_anno,
    'percentuale_applicata', v_applicata,
    'percentuale_definitiva', v_definitiva,
    'iva_promiscua_anno', round(v_promiscuo, 2),
    'iva_afferenza_specifica_anno', round(v_specifica, 2),
    'iva_esclusa_afferenza_anno', round(v_esclusa, 2),
    'detratta_con_provvisoria', round(coalesce(v_applicata, 100) * v_promiscuo / 100, 2),
    'detraibile_con_definitiva', round(v_definitiva * v_promiscuo / 100, 2),
    -- Positivo: si è detratto meno del dovuto, c'è un recupero. Negativo: si è
    -- detratto di più, va restituito.
    'conguaglio', round(v_definitiva * v_promiscuo / 100, 2) - round(coalesce(v_applicata, 100) * v_promiscuo / 100, 2),
    'nota', 'Il conguaglio del pro-rata si indica nella dichiarazione IVA annuale, non nella comunicazione liquidazioni periodiche.');
END $function$;

comment on function public.iva_pro_rata_conguaglio(uuid, integer) is
  'Conguaglio annuale del pro-rata: differenza fra la percentuale definitiva dell''anno e quella applicata nelle liquidazioni, sulla quota promiscua dell''anno. Da portare in dichiarazione annuale.';

revoke all on function public.iva_pro_rata_conguaglio(uuid, integer) from public, anon;
grant execute on function public.iva_pro_rata_conguaglio(uuid, integer) to authenticated, service_role;

-- Chi può scrivere l'afferenza, e a quali fatture: la stessa porta della
-- detraibilità (`fiscalita_imposta_detraibilita`), stesso controllo di periodo chiuso.
create or replace function public.fiscalita_imposta_afferenza(
  p_company uuid, p_ids uuid[], p_afferenza text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
DECLARE
  v_ids uuid[]; v_richieste integer; v_aggiornate integer;
  -- NULL torna al valore predefinito (promiscuo), che e' una scelta legittima:
  -- «non lo so ancora» si scrive cosi', e il prudente vale di nuovo. Anche
  -- 'promiscuo' scritto a mano si registra come NULL: lo stesso significato in un
  -- solo modo, cosi' il conteggio delle fatture senza afferenza indicata non mente.
  v_valore text := nullif(nullif(lower(btrim(coalesce(p_afferenza, ''))), ''), 'promiscuo');
BEGIN
  PERFORM public.fiscalita_verifica_scrittura(p_company);
  IF v_valore IS NOT NULL
     AND v_valore NOT IN ('specifica_detraibile', 'specifica_non_detraibile') THEN
    RAISE EXCEPTION 'Afferenza non valida: %', p_afferenza USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_ids FROM unnest(p_ids) x WHERE x IS NOT NULL;
  v_richieste := cardinality(v_ids);
  IF v_richieste = 0 THEN RAISE EXCEPTION 'Nessuna fattura indicata' USING ERRCODE = '22023'; END IF;
  IF v_richieste > 2000 THEN RAISE EXCEPTION 'Al massimo 2000 fatture per volta' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.fatture_ricevute f WHERE f.company_id = p_company AND f.id = ANY(v_ids) ORDER BY f.id FOR UPDATE;
  UPDATE public.fatture_ricevute f SET afferenza_iva = v_valore
   WHERE f.company_id = p_company AND f.id = ANY(v_ids)
     AND f.afferenza_iva IS DISTINCT FROM v_valore;
  GET DIAGNOSTICS v_aggiornate = ROW_COUNT;
  RETURN jsonb_build_object('aggiornate', v_aggiornate, 'saltate', v_richieste - v_aggiornate,
                            'afferenza', coalesce(v_valore, 'promiscuo'));
END $function$;

comment on function public.fiscalita_imposta_afferenza(uuid, uuid[], text) is
  'Scrive l''afferenza ai fini del pro-rata su un gruppo di fatture d''acquisto. Stessa porta della detraibilita'': fiscalita_verifica_scrittura. «promiscuo» e NULL sono la stessa cosa e si registrano come NULL.';

revoke all on function public.fiscalita_imposta_afferenza(uuid, uuid[], text) from public, anon;
grant execute on function public.fiscalita_imposta_afferenza(uuid, uuid[], text) to authenticated;
