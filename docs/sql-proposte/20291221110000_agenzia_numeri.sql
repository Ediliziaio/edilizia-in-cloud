-- PROPOSTA, NON APPLICATA. Va dopo 20291221100000_agenzia_identita_e_deleghe (la proposta
-- precedente) e cambia funzioni già in produzione (20291216170000, 20291217190000,
-- 20291217190100), che qui sono ricopiate per intero con le sole correzioni sotto. Versione
-- libera nel registro di produzione il 18/12/2026: ricontrollarla prima di applicare.
--
-- I numeri dell'area agenzia (revisione del 18/12, punti B5, B7, B8, B9, B10, C15, D19):
--   B5  «senza risposta» sugli ultimi 30 giorni, non sul mese: il primo del mese non si azzera.
--   B7  lead col solo nome della campagna abbinati alla spesa che ha l'id (nome normalizzato).
--   B8  «venduto» fra gli esiti di appuntamento svolto, come vendite_appuntamenti.
--   B9  una definizione sola fra Panoramica e Commerciale: appuntamenti di vendite_appuntamenti,
--       vendite vinte per won_at, valore visibile (commercial_reporting_value) anche in Commerciale.
--   B10 tempo al primo contatto: mediana fino alla prima azione di una persona (agenzia_lead_stato).
--   C15 percorso «periodo» guidato dagli eventi del periodo; storico in una chiamata sola.
--   D19 qualità dei lead per campagna: persi, non qualificati, assenze.
-- Le funzioni sono di sola lettura: niente righe scritte, nessun lock sulle tabelle.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- B7. Il lead porta spesso solo il nome della campagna (utm_campaign), la spesa porta l'id:
-- la stessa campagna finiva su due righe, una con la spesa e niente lead, l'altra al contrario.
-- Il nome si confronta normalizzato (minuscole, spazi compressi) e vale solo se nel cliente
-- indica UNA campagna sola: con due campagne omonime resta il nome, non si indovina.
CREATE OR REPLACE FUNCTION private.agenzia_nome_campagna(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT nullif(lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')), '');
$function$;

CREATE OR REPLACE FUNCTION private.agenzia_nomi_campagne(p_aziende uuid[])
RETURNS TABLE (company_id uuid, nome text, chiave text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT x.cid, x.nome, min(x.k)
    FROM (SELECT DISTINCT s.company_id AS cid, private.agenzia_nome_campagna(s.campagna_nome) AS nome, s.campagna_id AS k
            FROM public.mkt_spesa_inserzione s
           WHERE s.company_id = ANY (p_aziende) AND s.campagna_id IS NOT NULL AND s.giorno >= current_date - 400
          UNION
          SELECT k.company_id, private.agenzia_nome_campagna(k.name), coalesce(k.google_campaign_id, k.id::text)
            FROM public.google_ads_campaigns k WHERE k.company_id = ANY (p_aziende)) x
   WHERE x.nome IS NOT NULL
   GROUP BY x.cid, x.nome
  HAVING count(DISTINCT x.k) = 1;
$function$;

CREATE OR REPLACE FUNCTION private.agenzia_campagne(p_aziende uuid[], p_dal date, p_al date)
RETURNS TABLE (company_id uuid, chiave text, campagna text, canale text, notorieta boolean,
               lead bigint, vendite bigint, valore numeric, spesa numeric, ultima_spesa date)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH nom AS MATERIALIZED (SELECT * FROM private.agenzia_nomi_campagne(p_aziende)),
  con AS (
    SELECT mc.id, mc.company_id AS cid,
           coalesce(nullif(btrim(mc.meta_campaign_id), ''), nullif(btrim(mc.google_campaign_id), ''), nm.chiave, nullif(btrim(mc.attr_campaign), '')) AS k,
           nullif(btrim(mc.attr_campaign), '') AS nome,
           CASE WHEN nullif(btrim(mc.meta_campaign_id), '') IS NOT NULL THEN 'meta' WHEN nullif(btrim(mc.google_campaign_id), '') IS NOT NULL THEN 'google'
                ELSE private.agenzia_canale(mc.source, mc.source_channel, mc.meta_lead_id, mc.fbclid, mc.gclid) END AS canale
      FROM public.marketing_contacts mc
      LEFT JOIN nom nm ON nm.company_id = mc.company_id AND nm.nome = private.agenzia_nome_campagna(mc.attr_campaign)
                      AND nullif(btrim(mc.meta_campaign_id), '') IS NULL AND nullif(btrim(mc.google_campaign_id), '') IS NULL
     WHERE mc.company_id = ANY (p_aziende) AND mc.deleted_at IS NULL
       AND mc.created_at >= p_dal::timestamp AT TIME ZONE 'Europe/Rome' AND mc.created_at < (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome'
       AND coalesce(mc.source, '') NOT ILIKE 'fatturazione%'
       AND coalesce(mc.source_channel, '') NOT IN ('cold_import', 'cliente_servizio')
  ),
  led AS (SELECT c.cid, c.k, max(c.nome) AS nome, max(c.canale) AS canale, count(*) AS n FROM con c WHERE c.k IS NOT NULL GROUP BY c.cid, c.k),
  vin AS (
    SELECT c.cid, c.k, count(*) AS n, sum(coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0)) AS v
      FROM con c JOIN public.marketing_opportunities o ON o.contact_id = c.id AND o.company_id = c.cid
     WHERE c.k IS NOT NULL AND o.deleted_at IS NULL AND o.status = 'won' GROUP BY c.cid, c.k
  ),
  -- Ogni inserzione una volta per giorno: se il giorno ha anche le righe di
  -- campagna o di gruppo, sommarle tutte conterebbe la stessa spesa più volte.
  spe AS (
    SELECT r.company_id AS cid, r.campagna_id AS k, max(r.campagna_nome) AS nome, max(r.canale) AS canale, sum(r.spesa)::numeric AS v,
           max(r.giorno) FILTER (WHERE r.spesa > 0) AS ultima,
           -- Una campagna di notorietà che porta comunque lead si giudica come le altre.
           public.mkt_obiettivo_awareness(max(r.obiettivo)) AND coalesce(sum(r.lead_dichiarati), 0) = 0 AS notorieta
      FROM (SELECT s.*, dense_rank() OVER (PARTITION BY s.company_id, s.campagna_id, s.giorno ORDER BY
                     CASE WHEN s.inserzione_id IS NOT NULL THEN 1 WHEN s.gruppo_id IS NOT NULL THEN 2 ELSE 3 END) AS liv
              FROM public.mkt_spesa_inserzione s
             WHERE s.company_id = ANY (p_aziende) AND s.giorno >= p_dal AND s.giorno <= p_al AND s.campagna_id IS NOT NULL) r
     WHERE r.liv = 1 GROUP BY r.company_id, r.campagna_id
    UNION ALL
    SELECT g.company_id, coalesce(k.google_campaign_id, k.id::text), max(k.name), 'google', (sum(coalesce(g.cost_micros, 0)) / 1e6)::numeric,
           max(g.date_start) FILTER (WHERE g.cost_micros > 0), false
      FROM public.google_ads_insights_cache g JOIN public.google_ads_campaigns k ON k.id = g.campaign_id AND k.company_id = g.company_id
     WHERE g.company_id = ANY (p_aziende) AND g.date_start >= p_dal AND g.date_start <= p_al AND g.ad_group_id IS NULL AND g.ad_id IS NULL
     GROUP BY g.company_id, coalesce(k.google_campaign_id, k.id::text)
  )
  SELECT coalesce(led.cid, spe.cid), coalesce(led.k, spe.k), coalesce(spe.nome, led.nome, led.k, spe.k), coalesce(spe.canale, led.canale),
         coalesce(spe.notorieta, false) AND coalesce(led.n, 0) = 0,
         coalesce(led.n, 0), coalesce(vin.n, 0), coalesce(vin.v, 0), spe.v, spe.ultima
    FROM led FULL JOIN spe ON spe.k = led.k AND spe.cid = led.cid LEFT JOIN vin ON vin.k = led.k AND vin.cid = led.cid
   WHERE coalesce(led.n, 0) > 0 OR coalesce(spe.v, 0) > 0;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_riepilogo_clienti(p_dal date, p_al date, p_azienda uuid DEFAULT NULL)
RETURNS TABLE (
  company_id uuid, nome text, logo_url text, citta text, propria boolean, livello text,
  lead bigint, lead_prec bigint, lead_meta bigint, lead_google bigint, lead_sito bigint, lead_altri bigint,
  opportunita bigint, lavorate bigint, ferme bigint, ore_primo_contatto numeric,
  appuntamenti bigint, vendite bigint, vendite_prec bigint, valore_vendite numeric, valore_vendite_prec numeric,
  trattative_aperte bigint, spesa_meta numeric, spesa_google numeric, spesa_altro numeric,
  giorni_senza_lead integer, meta_stato text, lead_giorni jsonb
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_tutte uuid[]; v_livelli text[]; v_aziende uuid[];
  v_prec date; v_da timestamptz; v_a timestamptz; v_dap timestamptz;
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_30 timestamptz := now() - interval '30 days';
BEGIN
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  SELECT array_agg(x.cid), array_agg(x.livello) INTO v_tutte, v_livelli
    FROM private.agenzia_aziende() x WHERE p_azienda IS NULL OR x.cid = p_azienda;
  IF v_tutte IS NULL THEN RETURN; END IF;
  SELECT coalesce(array_agg(u.cid), '{}') INTO v_aziende
    FROM unnest(v_tutte, v_livelli) AS u(cid, liv) WHERE u.liv = 'completo';

  v_prec := p_dal - (p_al - p_dal + 1);
  v_da := p_dal::timestamp AT TIME ZONE 'Europe/Rome';
  v_a := (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome';
  v_dap := v_prec::timestamp AT TIME ZONE 'Europe/Rome';

  RETURN QUERY
  WITH cli AS (SELECT u.cid, u.liv FROM unnest(v_tutte, v_livelli) AS u(cid, liv)),
  -- Stesse definizioni della console clienti marketing (admin_clienti_marketing_riepilogo):
  -- lead = contatto nato nel periodo, escluse anagrafiche dalle fatture e liste a freddo.
  con AS (
    SELECT mc.company_id AS cid, mc.created_at,
           private.agenzia_canale(mc.source, mc.source_channel, mc.meta_lead_id, mc.fbclid, mc.gclid) AS canale
      FROM public.marketing_contacts mc
     WHERE mc.company_id = ANY (v_aziende) AND mc.deleted_at IS NULL AND mc.created_at >= v_dap AND mc.created_at < v_a
       AND coalesce(mc.source, '') NOT ILIKE 'fatturazione%'
       AND coalesce(mc.source_channel, '') NOT IN ('cold_import', 'cliente_servizio')
  ),
  led AS (
    SELECT c.cid, count(*) FILTER (WHERE c.created_at >= v_da) AS n, count(*) FILTER (WHERE c.created_at < v_da) AS prec,
           count(*) FILTER (WHERE c.created_at >= v_da AND c.canale = 'meta') AS meta,
           count(*) FILTER (WHERE c.created_at >= v_da AND c.canale = 'google') AS google,
           count(*) FILTER (WHERE c.created_at >= v_da AND c.canale = 'sito') AS sito,
           count(*) FILTER (WHERE c.created_at >= v_da AND c.canale = 'altro') AS altro
      FROM con c GROUP BY c.cid
  ),
  gio AS (
    SELECT k.cid, jsonb_agg(jsonb_build_object('giorno', k.g, 'lead', coalesce(n.n, 0)) ORDER BY k.g) AS serie
      FROM (SELECT a.cid, d::date AS g FROM unnest(v_aziende) AS a(cid), generate_series(p_dal::timestamp, p_al::timestamp, interval '1 day') d) k
      LEFT JOIN (SELECT c.cid, (c.created_at AT TIME ZONE 'Europe/Rome')::date AS g, count(*) AS n
                   FROM con c WHERE c.created_at >= v_da GROUP BY 1, 2) n ON n.cid = k.cid AND n.g = k.g
     GROUP BY k.cid
  ),
  ult AS (
    SELECT a.cid, v_oggi - (SELECT (max(mc.created_at) AT TIME ZONE 'Europe/Rome')::date FROM public.marketing_contacts mc
             WHERE mc.company_id = a.cid AND mc.deleted_at IS NULL AND coalesce(mc.source, '') NOT ILIKE 'fatturazione%'
               AND coalesce(mc.source_channel, '') NOT IN ('cold_import', 'cliente_servizio')) AS giorni
      FROM unnest(v_aziende) AS a(cid)
  ),
  opp AS (
    SELECT o.company_id AS cid, o.created_at,
           least((SELECT min(h.entered_at) FROM public.marketing_opportunity_stage_history h
                   WHERE h.opportunity_id = o.id AND h.entered_at > o.created_at + interval '2 minutes'),
                 (SELECT min(t.created_at) FROM public.marketing_contact_activities t
                   WHERE t.contact_id = o.contact_id AND t.company_id = o.company_id AND t.created_at > o.created_at + interval '2 minutes'
                     AND t.activity_type NOT IN ('contact_created', 'opportunity_created', 'contact_assigned', 'opportunity_assigned', 'updated'))) AS prima
      FROM public.marketing_opportunities o
     WHERE o.company_id = ANY (v_aziende) AND o.deleted_at IS NULL AND o.created_at >= v_da AND o.created_at < v_a
  ),
  lav AS (
    SELECT o.cid, count(*) AS n, count(*) FILTER (WHERE o.prima IS NOT NULL) AS lavorate
      FROM opp o GROUP BY o.cid
  ),
  -- B10: la mediana (non la media) dall'arrivo del lead alla prima azione di una PERSONA,
  -- con la stessa regola dello stato dei lead: messaggi automatici e note di sistema non contano.
  pri AS (
    SELECT l.company_id AS cid,
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (l.prima_azione - l.creato)) / 3600.0))::numeric, 1) AS ore
      FROM private.agenzia_lead_stato(v_aziende, v_da, v_a) l WHERE l.prima_azione IS NOT NULL GROUP BY l.company_id
  ),
  -- B5: «senza risposta» è uno stato di adesso, sui lead degli ultimi 30 giorni, qualunque sia
  -- il periodo scelto: il primo del mese i lead di ieri non spariscono.
  fer AS (
    SELECT l.company_id AS cid, count(*) AS n FROM private.agenzia_lead_stato(v_aziende, v_30, now()) l
     WHERE l.stato = 'senza_risposta' GROUP BY l.company_id
  ),
  -- B9: gli appuntamenti sono quelli di Reportistica → Venditori e della pagina Commerciale.
  app AS (
    SELECT a.cid, count(*) AS n FROM unnest(v_aziende) AS a(cid) CROSS JOIN LATERAL public.vendite_appuntamenti(a.cid, p_dal, p_al) x GROUP BY a.cid
  ),
  -- B9: vendita = opportunità vinta con won_at nel periodo, come vendite_opportunita (vinta);
  -- il valore è quello che chi legge può vedere, come in Commerciale.
  vin AS (
    SELECT o.company_id AS cid,
           count(*) FILTER (WHERE o.won_at >= v_da) AS n,
           count(*) FILTER (WHERE o.won_at < v_da) AS prec,
           sum(coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0)) FILTER (WHERE o.won_at >= v_da) AS val,
           sum(coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0)) FILTER (WHERE o.won_at < v_da) AS val_prec
      FROM public.marketing_opportunities o
     WHERE o.company_id = ANY (v_aziende) AND o.deleted_at IS NULL AND o.status = 'won'
       AND o.won_at >= v_dap AND o.won_at < v_a
     GROUP BY o.company_id
  ),
  ape AS (
    SELECT o.company_id AS cid, count(*) AS n FROM public.marketing_opportunities o
     WHERE o.company_id = ANY (v_aziende) AND o.deleted_at IS NULL AND o.status = 'open' GROUP BY o.company_id
  ),
  met AS (
    SELECT d.company_id AS cid, sum(d.spesa)::numeric AS v FROM public.mkt_spesa_giornaliera d
     WHERE d.company_id = ANY (v_aziende) AND d.canale = 'meta' AND d.giorno >= p_dal AND d.giorno <= p_al GROUP BY d.company_id
  ),
  goo AS (
    SELECT g.company_id AS cid, (sum(coalesce(g.cost_micros, 0)) / 1e6)::numeric AS v FROM public.google_ads_insights_cache g
     WHERE g.company_id = ANY (v_aziende) AND g.date_start >= p_dal AND g.date_start <= p_al
       AND g.ad_group_id IS NULL AND g.ad_id IS NULL GROUP BY g.company_id
  ),
  man AS (
    SELECT k.company_id AS cid, sum(coalesce(k.spend_amount, 0))::numeric AS v FROM public.campaign_costs k
     WHERE k.company_id = ANY (v_aziende) AND k.date >= p_dal AND k.date <= p_al GROUP BY k.company_id
  ),
  col AS (
    SELECT DISTINCT ON (i.company_id) i.company_id AS cid, i.status::text AS stato FROM public.integrations i
     WHERE i.company_id = ANY (v_aziende) AND i.provider = 'meta'
     ORDER BY i.company_id, (i.status = 'connected') DESC, i.updated_at DESC
  )
  SELECT cli.cid, c.name, c.logo_url, c.legal_city,
         c.id IS NOT DISTINCT FROM (SELECT p.company_id FROM public.profiles p WHERE p.id = v_uid), cli.liv,
         coalesce(led.n, 0), coalesce(led.prec, 0), coalesce(led.meta, 0), coalesce(led.google, 0), coalesce(led.sito, 0), coalesce(led.altro, 0),
         coalesce(lav.n, 0), coalesce(lav.lavorate, 0), coalesce(fer.n, 0), pri.ore,
         coalesce(app.n, 0), coalesce(vin.n, 0), coalesce(vin.prec, 0), coalesce(vin.val, 0), coalesce(vin.val_prec, 0),
         coalesce(ape.n, 0), coalesce(met.v, 0), coalesce(goo.v, 0), coalesce(man.v, 0),
         ult.giorni, col.stato, coalesce(gio.serie, '[]'::jsonb)
    FROM cli JOIN public.companies c ON c.id = cli.cid
    LEFT JOIN led ON led.cid = cli.cid LEFT JOIN gio ON gio.cid = cli.cid LEFT JOIN ult ON ult.cid = cli.cid
    LEFT JOIN lav ON lav.cid = cli.cid LEFT JOIN pri ON pri.cid = cli.cid LEFT JOIN fer ON fer.cid = cli.cid LEFT JOIN app ON app.cid = cli.cid LEFT JOIN vin ON vin.cid = cli.cid
    LEFT JOIN ape ON ape.cid = cli.cid LEFT JOIN met ON met.cid = cli.cid LEFT JOIN goo ON goo.cid = cli.cid
    LEFT JOIN man ON man.cid = cli.cid LEFT JOIN col ON col.cid = cli.cid
   ORDER BY c.name;
END;
$function$;

CREATE OR REPLACE FUNCTION private.agenzia_commerciale_dati(p_aziende uuid[], p_dal date, p_al date)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH az AS (SELECT a.cid, c.name AS azienda FROM unnest(p_aziende) AS a(cid) JOIN public.companies c ON c.id = a.cid),
  opp AS MATERIALIZED (
    SELECT az.cid, v.*, (v.aperta AND greatest(o.last_activity_at, o.stage_changed_at, o.created_at)
                          < now() - make_interval(days => coalesce(s.stalled_threshold_days, 14))) AS ferma,
           coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0) AS val
      FROM az CROSS JOIN LATERAL public.vendite_opportunita(az.cid, p_dal, p_al) v
      JOIN public.marketing_opportunities o ON o.id = v.id
      LEFT JOIN public.marketing_pipeline_stages s ON s.id = v.stage_id
     WHERE v.aperta OR v.creata OR v.vinta OR v.persa
  ),
  app AS MATERIALIZED (
    SELECT az.cid, x.* FROM az CROSS JOIN LATERAL public.vendite_appuntamenti(az.cid, p_dal, p_al) x
  ),
  chi AS (SELECT o.cid, o.venditore FROM opp o UNION SELECT a.cid, a.venditore FROM app a),
  ov AS (
    SELECT o.cid, o.venditore, count(*) FILTER (WHERE o.creata) AS nuove, count(*) FILTER (WHERE o.creata AND o.stato = 'won') AS convertite,
           count(*) FILTER (WHERE o.vinta) AS vinte, count(*) FILTER (WHERE o.persa) AS perse, count(*) FILTER (WHERE o.aperta) AS aperte,
           count(*) FILTER (WHERE o.ferma) AS ferme, coalesce(sum(o.val) FILTER (WHERE o.vinta), 0) AS venduto,
           coalesce(sum(o.val) FILTER (WHERE o.aperta), 0) AS in_trattativa, coalesce(sum(o.giorni_ciclo) FILTER (WHERE o.vinta), 0) AS giorni_vinte
      FROM opp o GROUP BY o.cid, o.venditore
  ),
  av AS (
    SELECT a.cid, a.venditore, count(*) AS appuntamenti, count(*) FILTER (WHERE a.effettuato) AS effettuati,
           count(*) FILTER (WHERE a.no_show) AS non_presentati, count(*) FILTER (WHERE a.senza_esito) AS senza_esito
      FROM app a GROUP BY a.cid, a.venditore
  ),
  ven AS (
    SELECT az.azienda, chi.cid, chi.venditore, coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email) AS nome,
           coalesce(ov.nuove, 0) AS nuove, coalesce(ov.convertite, 0) AS convertite, coalesce(ov.vinte, 0) AS vinte, coalesce(ov.perse, 0) AS perse,
           coalesce(ov.aperte, 0) AS aperte, coalesce(ov.ferme, 0) AS ferme, coalesce(ov.venduto, 0) AS venduto, coalesce(ov.in_trattativa, 0) AS in_trattativa,
           coalesce(ov.giorni_vinte, 0) AS giorni_vinte, coalesce(av.appuntamenti, 0) AS appuntamenti, coalesce(av.effettuati, 0) AS effettuati,
           coalesce(av.non_presentati, 0) AS non_presentati, coalesce(av.senza_esito, 0) AS senza_esito
      FROM chi JOIN az ON az.cid = chi.cid
      LEFT JOIN ov ON ov.cid = chi.cid AND ov.venditore IS NOT DISTINCT FROM chi.venditore
      LEFT JOIN av ON av.cid = chi.cid AND av.venditore IS NOT DISTINCT FROM chi.venditore
      LEFT JOIN public.profiles p ON p.id = chi.venditore
  ),
  fas AS (
    SELECT o.cid, o.stage_id, count(*) AS n, count(*) FILTER (WHERE o.ferma) AS ferme, sum(o.val) AS valore FROM opp o WHERE o.aperta GROUP BY o.cid, o.stage_id
  ),
  mot AS (
    SELECT o.cid, coalesce(nullif(btrim(m.lost_reason_category), ''), CASE WHEN m.loss_reason ~ '[[:alnum:]]' THEN left(btrim(m.loss_reason), 80) END,
                           CASE WHEN m.lost_reason ~ '[[:alnum:]]' THEN left(btrim(m.lost_reason), 80) END) AS motivo, count(*) AS n
      FROM opp o JOIN public.marketing_opportunities m ON m.id = o.id WHERE o.persa GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'venditori', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', v.cid, 'azienda', v.azienda, 'venditore_id', v.venditore, 'nome', v.nome,
        'nuove', v.nuove, 'convertite', v.convertite, 'vinte', v.vinte, 'perse', v.perse, 'aperte', v.aperte, 'ferme', v.ferme, 'venduto', v.venduto, 'in_trattativa', v.in_trattativa,
        'giorni_vinte', v.giorni_vinte, 'appuntamenti', v.appuntamenti, 'effettuati', v.effettuati, 'non_presentati', v.non_presentati, 'senza_esito', v.senza_esito)
        ORDER BY v.venduto DESC, v.vinte DESC, v.aperte DESC, v.nome) FROM ven v), '[]'),
    'fasi', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', f.cid, 'pipeline', k.name, 'fase', s.name, 'n', f.n, 'ferme', f.ferme, 'valore', f.valore)
        ORDER BY f.cid, k.position, k.name, s.position) FROM fas f LEFT JOIN public.marketing_pipeline_stages s ON s.id = f.stage_id LEFT JOIN public.marketing_pipelines k ON k.id = s.pipeline_id), '[]'),
    'motivi', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', m.cid, 'motivo', m.motivo, 'n', m.n) ORDER BY m.n DESC, m.motivo) FROM mot m), '[]'));
$function$;

CREATE OR REPLACE FUNCTION private.agenzia_commerciale_prima(p_aziende uuid[], p_dal date, p_al date)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('company_id', a.cid, 'nuove', o.nuove, 'vinte', o.vinte, 'perse', o.perse, 'venduto', o.venduto, 'appuntamenti', x.n)), '[]')
    FROM unnest(p_aziende) AS a(cid)
    CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE v.creata) AS nuove, count(*) FILTER (WHERE v.vinta) AS vinte, count(*) FILTER (WHERE v.persa) AS perse,
                               coalesce(sum(private.commercial_reporting_value(a.cid, v.id, m.value)) FILTER (WHERE v.vinta), 0) AS venduto
                          FROM public.vendite_opportunita(a.cid, p_dal, p_al) v JOIN public.marketing_opportunities m ON m.id = v.id) o
    CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.vendite_appuntamenti(a.cid, p_dal, p_al)) x;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_percorso(p_azienda uuid, p_dal date, p_al date, p_modo text DEFAULT 'coorte', p_finestra integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_da timestamptz := p_dal::timestamp AT TIME ZONE 'Europe/Rome';
  v_a timestamptz := (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome';
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_fin interval;
  v_out jsonb;
  v_importi boolean;
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  IF p_modo NOT IN ('coorte', 'periodo') OR p_finestra NOT IN (30, 60, 90, 180) THEN
    RAISE EXCEPTION 'Lettura non valida' USING ERRCODE = '22023';
  END IF;
  v_fin := make_interval(days => p_finestra);
  v_importi := coalesce((private.office_diritti_commessa_visibile(p_azienda) ->> 'amounts')::boolean, false);

  WITH base AS MATERIALIZED (
    -- coorte: solo i lead del periodo. periodo: anche i lead vecchi con un evento nel periodo.
    SELECT mc.id, mc.created_at, mc.created_at >= v_da AND mc.created_at < v_a AS nuovo,
           coalesce(nullif(btrim(mc.meta_campaign_id), ''), nullif(btrim(mc.google_campaign_id), ''), nm.chiave, nullif(btrim(mc.attr_campaign), '')) AS k,
           nullif(btrim(mc.attr_campaign), '') AS nome,
           CASE WHEN nullif(btrim(mc.meta_campaign_id), '') IS NOT NULL THEN 'meta' WHEN nullif(btrim(mc.google_campaign_id), '') IS NOT NULL THEN 'google'
                ELSE private.agenzia_canale(mc.source, mc.source_channel, mc.meta_lead_id, mc.fbclid, mc.gclid) END AS canale,
           CASE WHEN p_modo = 'coorte' THEN mc.created_at ELSE v_da END AS w_da,
           CASE WHEN p_modo = 'coorte' THEN least(mc.created_at + v_fin, now()) ELSE least(v_a, now()) END AS w_a
      FROM public.marketing_contacts mc
      LEFT JOIN private.agenzia_nomi_campagne(ARRAY[p_azienda]) nm ON nm.nome = private.agenzia_nome_campagna(mc.attr_campaign)
                AND nullif(btrim(mc.meta_campaign_id), '') IS NULL AND nullif(btrim(mc.google_campaign_id), '') IS NULL
     WHERE mc.company_id = p_azienda AND mc.deleted_at IS NULL
       AND coalesce(mc.source, '') NOT ILIKE 'fatturazione%'
       AND coalesce(mc.source_channel, '') NOT IN ('cold_import', 'cliente_servizio')
       AND ((mc.created_at >= v_da AND mc.created_at < v_a)
         -- C15: i lead con un evento nel periodo si cercano partendo dagli eventi del periodo
         -- (tabelle filtrate per data), non provando ogni contatto del cliente.
         OR (p_modo = 'periodo' AND mc.created_at < v_a AND mc.id IN (
              SELECT p.contact_id FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id IS NOT NULL
                 AND ((p.created_at >= v_da AND p.created_at < v_a) OR (p.appointment_date BETWEEN p_dal AND p_al))
              UNION
              SELECT q.contact_id FROM public.quotes q WHERE q.company_id = p_azienda AND q.deleted_at IS NULL AND q.contact_id IS NOT NULL
                 AND coalesce(q.sent_at, q.created_at) >= v_da AND coalesce(q.sent_at, q.created_at) < v_a
              UNION
              SELECT o.contact_id FROM public.marketing_opportunities o WHERE o.company_id = p_azienda AND o.deleted_at IS NULL
                 AND o.won_at >= v_da AND o.won_at < v_a
              UNION
              SELECT o.contact_id FROM public.orders r JOIN public.marketing_opportunities o ON o.id = r.opportunity_id AND o.company_id = p_azienda AND o.deleted_at IS NULL
               WHERE r.company_id = p_azienda AND r.created_at >= v_da AND r.created_at < v_a
              UNION
              SELECT o.contact_id FROM public.quotes q JOIN public.marketing_opportunities o ON o.id = q.opportunity_id AND o.company_id = p_azienda AND o.deleted_at IS NULL
               WHERE q.company_id = p_azienda AND q.deleted_at IS NULL AND coalesce(q.sent_at, q.created_at) >= v_da AND coalesce(q.sent_at, q.created_at) < v_a)))
  ),
  stato AS (
    SELECT s.contact_id, s.prima_azione FROM private.agenzia_lead_stato(ARRAY[p_azienda], v_da, v_a) s
  ),
  opp AS MATERIALIZED (
    SELECT o.id, o.contact_id, o.status, o.won_at, o.lost_at, private.commercial_reporting_value(o.company_id, o.id, o.value) AS valore
      FROM public.marketing_opportunities o JOIN base b ON b.id = o.contact_id
     WHERE o.company_id = p_azienda AND o.deleted_at IS NULL
  ),
  quo AS MATERIALIZED (
    SELECT DISTINCT q.id, coalesce(q.contact_id, op.contact_id) AS contact_id, coalesce(q.sent_at, q.created_at) AS quando
      FROM public.quotes q LEFT JOIN opp op ON op.id = q.opportunity_id
     WHERE q.company_id = p_azienda AND q.deleted_at IS NULL AND coalesce(q.status, '') <> 'bozza'
       AND (q.contact_id IN (SELECT id FROM base) OR op.id IS NOT NULL)
  ),
  ord AS MATERIALIZED (
    SELECT DISTINCT ON (r.id) r.id, coalesce(op.contact_id, qq.contact_id) AS contact_id, r.created_at, CASE WHEN v_importi THEN coalesce(r.total_amount, 0) END AS valore
      FROM public.orders r
      LEFT JOIN opp op ON op.id = r.opportunity_id
      LEFT JOIN public.quotes qq ON qq.id = r.quote_id AND qq.company_id = p_azienda
     WHERE r.company_id = p_azienda AND r.deleted_at IS NULL AND coalesce(r.status, '') <> 'bozza'
       AND coalesce(op.contact_id, qq.contact_id) IN (SELECT id FROM base)
     ORDER BY r.id
  ),
  per_lead AS (
    SELECT b.id, b.k, b.nome, b.canale, b.nuovo,
           b.nuovo AND st.prima_azione IS NOT NULL AND st.prima_azione < b.w_a AS contattato,
           EXISTS (SELECT 1 FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND NOT coalesce(p.is_blocked_slot, false)
                    AND p.created_at >= b.w_da AND p.created_at < b.w_a) AS fissato,
           EXISTS (SELECT 1 FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND NOT coalesce(p.is_blocked_slot, false)
                    AND p.appointment_date >= (b.w_da AT TIME ZONE 'Europe/Rome')::date AND p.appointment_date < (b.w_a AT TIME ZONE 'Europe/Rome')::date
                    AND p.appointment_date <= v_oggi
                    -- B8: gli esiti di incontro avvenuto sono quelli di vendite_appuntamenti, «venduto» compreso.
                    AND (coalesce(p.is_completed, false) OR coalesce(p.status, '') IN ('presentato', 'da_preventivare', 'preventivo_inviato', 'venduto', 'perso', 'non_qualificato', 'completato'))) AS svolto,
           (SELECT count(*) FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND NOT coalesce(p.is_blocked_slot, false)
                    AND p.appointment_date >= (b.w_da AT TIME ZONE 'Europe/Rome')::date AND p.appointment_date < least((b.w_a AT TIME ZONE 'Europe/Rome')::date, v_oggi)
                    AND NOT coalesce(p.is_completed, false) AND coalesce(p.status, '') IN ('confermato', 'in_attesa', '')) AS senza_esito,
           EXISTS (SELECT 1 FROM quo q WHERE q.contact_id = b.id AND q.quando >= b.w_da AND q.quando < b.w_a) AS preventivo,
           (SELECT count(*) FROM ord r WHERE r.contact_id = b.id AND r.created_at >= b.w_da AND r.created_at < b.w_a) AS ordini,
           (SELECT sum(r.valore) FROM ord r WHERE r.contact_id = b.id AND r.created_at >= b.w_da AND r.created_at < b.w_a) AS valore_ordini,
           (SELECT count(*) FROM opp o WHERE o.contact_id = b.id AND o.status = 'won' AND o.won_at >= b.w_da AND o.won_at < b.w_a) AS vinte,
           (SELECT coalesce(sum(o.valore), 0) FROM opp o WHERE o.contact_id = b.id AND o.status = 'won' AND o.won_at >= b.w_da AND o.won_at < b.w_a) AS valore_vinte,
           -- D19, qualità dei lead: chi si è perso, chi non era in target, chi non si è presentato.
           EXISTS (SELECT 1 FROM opp o WHERE o.contact_id = b.id AND o.status = 'lost' AND o.lost_at >= b.w_da AND o.lost_at < b.w_a) AS perso,
           EXISTS (SELECT 1 FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND p.status = 'non_qualificato'
                    AND p.appointment_date >= (b.w_da AT TIME ZONE 'Europe/Rome')::date AND p.appointment_date < (b.w_a AT TIME ZONE 'Europe/Rome')::date) AS non_qualificato,
           (SELECT count(*) FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND p.status = 'no_show'
                    AND p.appointment_date >= (b.w_da AT TIME ZONE 'Europe/Rome')::date AND p.appointment_date < (b.w_a AT TIME ZONE 'Europe/Rome')::date) AS assenze
      FROM base b LEFT JOIN stato st ON st.contact_id = b.id
  ),
  gruppi AS (
    SELECT coalesce(l.k, '') AS k, max(l.nome) AS nome, max(l.canale) AS canale,
           count(*) FILTER (WHERE l.nuovo) AS lead, count(*) FILTER (WHERE l.contattato) AS contattati,
           count(*) FILTER (WHERE l.fissato) AS fissati, count(*) FILTER (WHERE l.svolto) AS svolti, sum(l.senza_esito) AS senza_esito,
           count(*) FILTER (WHERE l.preventivo) AS preventivi, sum(l.ordini) AS ordini, count(*) FILTER (WHERE l.ordini > 0) AS clienti,
           sum(l.valore_ordini) AS valore_ordini, sum(l.vinte) AS vinte, sum(l.valore_vinte) AS valore_vinte,
           count(*) FILTER (WHERE l.perso) AS persi, count(*) FILTER (WHERE l.non_qualificato) AS non_qualificati, sum(l.assenze) AS assenze
      FROM per_lead l GROUP BY coalesce(l.k, '')
  ),
  spe AS (SELECT c.chiave, c.campagna, c.canale, c.spesa FROM private.agenzia_campagne(ARRAY[p_azienda], p_dal, p_al) c WHERE c.spesa IS NOT NULL)
  SELECT jsonb_build_object(
    'modo', p_modo, 'finestra', p_finestra, 'osservato_il', now(), 'importi_ordini', v_importi,
    'lead', (SELECT count(*) FROM base WHERE nuovo),
    -- Coorte matura: tutti i lead hanno finito la loro finestra. Prima, i numeri possono solo salire.
    'maturi', CASE WHEN p_modo = 'coorte' THEN (SELECT count(*) FROM base WHERE nuovo AND created_at + v_fin <= now()) END,
    'ordini_scollegati', (SELECT count(*) FROM public.orders r WHERE r.company_id = p_azienda AND r.deleted_at IS NULL AND coalesce(r.status, '') <> 'bozza'
                            AND r.opportunity_id IS NULL AND r.quote_id IS NULL AND r.created_at >= v_da AND r.created_at < v_a),
    'righe', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'chiave', nullif(coalesce(g.k, s.chiave), ''), 'campagna', coalesce(s.campagna, g.nome, nullif(g.k, ''), 'Senza campagna'),
        'canale', coalesce(s.canale, g.canale), 'spesa', s.spesa,
        'lead', coalesce(g.lead, 0), 'contattati', coalesce(g.contattati, 0), 'fissati', coalesce(g.fissati, 0), 'svolti', coalesce(g.svolti, 0),
        'senza_esito', coalesce(g.senza_esito, 0), 'preventivi', coalesce(g.preventivi, 0), 'ordini', coalesce(g.ordini, 0), 'clienti', coalesce(g.clienti, 0),
        'valore_ordini', CASE WHEN v_importi THEN coalesce(g.valore_ordini, 0) END, 'vinte', coalesce(g.vinte, 0), 'valore_vinte', coalesce(g.valore_vinte, 0),
        'persi', coalesce(g.persi, 0), 'non_qualificati', coalesce(g.non_qualificati, 0), 'assenze', coalesce(g.assenze, 0))
        ORDER BY coalesce(s.spesa, 0) DESC, coalesce(g.lead, 0) DESC)
      FROM gruppi g FULL JOIN spe s ON s.chiave = g.k), '[]')
  ) INTO v_out;
  RETURN v_out;
END;
$function$;

-- C15: lo storico in una chiamata sola (fino a 6 periodi), invece di una chiamata per periodo.
-- Stesso risultato di agenzia_riepilogo_clienti, periodo per periodo, senza la serie dei giorni.
CREATE OR REPLACE FUNCTION public.agenzia_storico(p_periodi jsonb, p_azienda uuid DEFAULT NULL)
RETURNS TABLE (dal date, al date, company_id uuid, livello text, lead bigint, appuntamenti bigint, vendite bigint, valore_vendite numeric,
               spesa_meta numeric, spesa_google numeric, spesa_altro numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v jsonb; v_dal date; v_al date;
BEGIN
  IF jsonb_typeof(p_periodi) <> 'array' OR jsonb_array_length(p_periodi) > 6 THEN
    RAISE EXCEPTION 'Al massimo sei periodi' USING ERRCODE = '22023';
  END IF;
  FOR v IN SELECT * FROM jsonb_array_elements(p_periodi) LOOP
    v_dal := (v ->> 'dal')::date; v_al := (v ->> 'al')::date;
    RETURN QUERY SELECT v_dal, v_al, r.company_id, r.livello, r.lead, r.appuntamenti, r.vendite, r.valore_vendite, r.spesa_meta, r.spesa_google, r.spesa_altro
      FROM public.agenzia_riepilogo_clienti(v_dal, v_al, p_azienda) r;
  END LOOP;
END;
$function$;

DO $permessi$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS firma, n.nspname AS schema
             FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
            WHERE (n.nspname = 'private' AND p.proname IN ('agenzia_nome_campagna', 'agenzia_nomi_campagne', 'agenzia_campagne', 'agenzia_commerciale_dati', 'agenzia_commerciale_prima'))
               OR (n.nspname = 'public' AND p.proname IN ('agenzia_riepilogo_clienti', 'agenzia_percorso', 'agenzia_storico'))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.firma);
    IF f.schema = 'public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma); END IF;
  END LOOP;
END;
$permessi$;
