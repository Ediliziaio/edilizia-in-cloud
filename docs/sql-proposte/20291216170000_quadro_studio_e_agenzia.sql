-- PROPOSTA, NON APPLICATA. Sta qui e non in supabase/migrations perché un file
-- in quella cartella va in produzione al primo push (vedi CLAUDE.md).
--
-- Tre funzioni di sola lettura per le due aree di chi segue più aziende:
--   studio_quadro_clienti      /commercialista/quadro   numeri fiscali di ogni cliente
--   agenzia_riepilogo_clienti  /agenzia                 numeri marketing di ogni cliente
--   agenzia_campagne_cliente   /agenzia/clienti/:id     resa delle campagne di un cliente
--
-- L'elenco delle aziende non arriva mai da chi chiama: lo decide il server dalle
-- deleghe attive dello studio o dagli accessi multi-azienda attivi e non scaduti.

-- ─── Commercialista ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.studio_quadro_clienti(p_studio uuid, p_dal date, p_al date)
RETURNS TABLE (
  company_id uuid,
  emesse bigint, emesse_imponibile numeric, emesse_iva numeric, emesse_imponibile_prec numeric,
  ricevute bigint, ricevute_imponibile numeric, ricevute_iva numeric,
  bozze bigint, scartate bigint, da_contabilizzare bigint, possibili_doppioni bigint,
  incassi_scaduti numeric, pagamenti_scaduti numeric,
  iva_periodicita text, iva_regime text
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_aziende uuid[];
  v_prec date;
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR p_al - p_dal > 366 THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;

  -- Solo le deleghe attive: un invito non accettato o una delega sospesa non danno numeri.
  SELECT array_agg(DISTINCT a.company_id) INTO v_aziende
    FROM public.accountant_firm_members m
    JOIN public.accountant_firms f ON f.id = m.firm_id
    JOIN public.accountant_company_access a ON a.firm_id = m.firm_id
   WHERE m.firm_id = p_studio AND m.user_id = auth.uid() AND m.status = 'active'
     AND f.status NOT IN ('suspended', 'archived') AND a.status = 'active';
  IF v_aziende IS NULL THEN RETURN; END IF;

  -- Finestra di pari durata subito prima, per il confronto.
  v_prec := p_dal - (p_al - p_dal + 1);

  RETURN QUERY
  WITH cli AS (SELECT unnest(v_aziende) AS cid),
  -- Stessa fonte del registro IVA vendite (native + importate, senza gli scarti SdI).
  ven AS (
    SELECT v.company_id AS cid,
           count(*) FILTER (WHERE v.data_emissione >= p_dal) AS n,
           sum(v.segno * abs(coalesce(v.imponibile_totale, 0))) FILTER (WHERE v.data_emissione >= p_dal) AS imp,
           sum(v.segno * abs(coalesce(v.iva_totale, 0))) FILTER (WHERE v.data_emissione >= p_dal) AS iva,
           sum(v.segno * abs(coalesce(v.imponibile_totale, 0))) FILTER (WHERE v.data_emissione < p_dal) AS imp_prec
      FROM (SELECT f.company_id, f.data_emissione, f.imponibile_totale, f.iva_totale,
                   CASE WHEN f.tipo = 'nota_credito' THEN -1 ELSE 1 END AS segno
              FROM private.cg_fatture_vendite_iva_fonti f
             WHERE f.company_id = ANY (v_aziende) AND f.deleted_at IS NULL
               AND f.data_emissione >= v_prec AND f.data_emissione <= p_al
               AND f.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'nota_credito', 'nota_debito')
               AND coalesce(f.stato, '') NOT IN ('bozza', 'draft', 'annullata', 'annullato', 'rifiutata', 'in_invio', 'errore')) v
     GROUP BY v.company_id
  ),
  -- Autofatture e integrazioni (TD16-TD19) restano fuori: non sono acquisti in più.
  acq AS (
    SELECT f.company_id AS cid, count(*) AS n,
           sum(CASE WHEN f.tipo_documento IN ('TD04', 'TD08', 'passive_credit_note') THEN -abs(coalesce(f.imponibile_totale, 0)) ELSE coalesce(f.imponibile_totale, 0) END) AS imp,
           sum(CASE WHEN f.tipo_documento IN ('TD04', 'TD08', 'passive_credit_note') THEN -abs(coalesce(f.iva_totale, 0)) ELSE coalesce(f.iva_totale, 0) END) AS iva,
           count(*) FILTER (WHERE f.stato IN ('non_letta', 'letta')) AS da_fare
      FROM public.fatture_ricevute f
     WHERE f.company_id = ANY (v_aziende) AND f.data_fattura >= p_dal AND f.data_fattura <= p_al
       AND coalesce(f.stato, '') <> 'rifiutata'
       AND coalesce(f.tipo_documento, '') NOT IN ('TD16', 'TD17', 'TD18', 'TD19', 'self_invoice')
     GROUP BY f.company_id
  ),
  -- Cose ferme, a prescindere dal periodo scelto.
  ferme AS (
    SELECT d.company_id AS cid,
           count(*) FILTER (WHERE d.stato = 'bozza') AS bozze,
           count(*) FILTER (WHERE upper(btrim(coalesce(d.sdi_stato, ''))) = 'NS' OR d.stato = 'rifiutata') AS scartate
      FROM public.documenti_fiscali d
     WHERE d.company_id = ANY (v_aziende) AND d.deleted_at IS NULL
       AND d.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'nota_credito', 'nota_debito')
     GROUP BY d.company_id
  ),
  dop AS (
    SELECT p.company_id AS cid, count(*) AS n FROM private.fattura_collisioni_pendenti p
     WHERE p.company_id = ANY (v_aziende) GROUP BY p.company_id
  ),
  sca AS (
    SELECT s.company_id AS cid,
           sum(greatest(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 0)) FILTER (WHERE s.direction = 'entrata') AS entrate,
           sum(greatest(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 0)) FILTER (WHERE s.direction = 'uscita') AS uscite
      FROM public.scadenze s
     WHERE s.company_id = ANY (v_aziende) AND s.status IN ('da_pagare', 'parziale') AND s.due_date < v_oggi
       AND NOT coalesce(s.is_previsionale, false)
     GROUP BY s.company_id
  ),
  reg AS (
    SELECT DISTINCT ON (i.company_id) i.company_id AS cid, i.periodicita, i.regime
      FROM public.fiscalita_impostazioni_iva i
     WHERE i.company_id = ANY (v_aziende) AND i.anno <= extract(year FROM v_oggi)
     ORDER BY i.company_id, i.anno DESC
  )
  SELECT cli.cid,
         coalesce(ven.n, 0), coalesce(ven.imp, 0), coalesce(ven.iva, 0), coalesce(ven.imp_prec, 0),
         coalesce(acq.n, 0), coalesce(acq.imp, 0), coalesce(acq.iva, 0),
         coalesce(ferme.bozze, 0), coalesce(ferme.scartate, 0), coalesce(acq.da_fare, 0), coalesce(dop.n, 0),
         coalesce(sca.entrate, 0), coalesce(sca.uscite, 0),
         reg.periodicita, reg.regime
    FROM cli
    LEFT JOIN ven ON ven.cid = cli.cid LEFT JOIN acq ON acq.cid = cli.cid
    LEFT JOIN ferme ON ferme.cid = cli.cid LEFT JOIN dop ON dop.cid = cli.cid
    LEFT JOIN sca ON sca.cid = cli.cid LEFT JOIN reg ON reg.cid = cli.cid;
END;
$function$;

-- ─── Agenzia: chi può leggere i numeri marketing di un'azienda ─────────────
-- 'completo'       amministratore, o staff con un permesso marketing
-- 'senza_permesso' accesso attivo ma marketing non concesso
-- 'limitato'       vede solo le proprie risorse: un totale gli direbbe quelle degli altri
CREATE OR REPLACE FUNCTION private.agenzia_livello(p_company uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_uid uuid := auth.uid(); v_permesso text; v_ok boolean := false;
BEGIN
  FOREACH v_permesso IN ARRAY ARRAY['can_view_marketing_dashboard', 'can_view_marketing_reports'] LOOP
    IF public.has_permission_for_company(v_uid, v_permesso, p_company) THEN v_ok := true; EXIT; END IF;
  END LOOP;
  IF NOT v_ok THEN RETURN 'senza_permesso'; END IF;
  IF private.commercial_rpc_restricted(p_company, ARRAY[]::uuid[]) THEN RETURN 'limitato'; END IF;
  RETURN 'completo';
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_riepilogo_clienti(p_dal date, p_al date)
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
BEGIN
  IF v_uid IS NULL OR public.utente_bloccato() THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR p_al - p_dal > 366 THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;

  SELECT array_agg(x.cid), array_agg(private.agenzia_livello(x.cid)) INTO v_tutte, v_livelli
    FROM (SELECT p.company_id AS cid FROM public.profiles p WHERE p.id = v_uid AND p.company_id IS NOT NULL
          UNION
          SELECT a.company_id FROM public.multi_company_access a
           WHERE a.user_id = v_uid AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())) x
    JOIN public.companies c ON c.id = x.cid AND NOT coalesce(c.is_platform_admin_company, false);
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
           CASE
             WHEN mc.meta_lead_id IS NOT NULL OR mc.fbclid IS NOT NULL OR mc.source ILIKE '%meta%' OR mc.source ILIKE '%facebook%'
                  OR mc.source ILIKE '%instagram%' OR mc.source ILIKE '%lead ads%' OR mc.source_channel IN ('facebook', 'meta', 'instagram') THEN 'meta'
             WHEN mc.gclid IS NOT NULL OR mc.source ILIKE '%google%' OR mc.source_channel ILIKE '%google%' THEN 'google'
             WHEN mc.source ILIKE 'form%' OR mc.source ILIKE '%sito%' OR mc.source ILIKE '%website%' OR mc.source ILIKE '%landing%'
                  OR mc.source_channel IN ('form', 'website', 'sito', 'landing') THEN 'sito'
             ELSE 'altro'
           END AS canale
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
    SELECT o.company_id AS cid, o.created_at, o.status,
           least((SELECT min(h.entered_at) FROM public.marketing_opportunity_stage_history h
                   WHERE h.opportunity_id = o.id AND h.entered_at > o.created_at + interval '2 minutes'),
                 (SELECT min(t.created_at) FROM public.marketing_contact_activities t
                   WHERE t.contact_id = o.contact_id AND t.company_id = o.company_id AND t.created_at > o.created_at + interval '2 minutes'
                     AND t.activity_type NOT IN ('contact_created', 'opportunity_created', 'contact_assigned', 'opportunity_assigned', 'updated'))) AS prima
      FROM public.marketing_opportunities o
     WHERE o.company_id = ANY (v_aziende) AND o.deleted_at IS NULL AND o.created_at >= v_da AND o.created_at < v_a
  ),
  lav AS (
    SELECT o.cid, count(*) AS n, count(*) FILTER (WHERE o.prima IS NOT NULL) AS lavorate,
           count(*) FILTER (WHERE o.prima IS NULL AND o.status = 'open' AND o.created_at < now() - interval '48 hours') AS ferme,
           round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (o.prima - o.created_at)) / 3600.0))::numeric, 1) AS ore
      FROM opp o GROUP BY o.cid
  ),
  app AS (
    SELECT x.cid, count(DISTINCT x.oid) AS n FROM (
      SELECT h.company_id AS cid, h.opportunity_id AS oid
        FROM public.marketing_opportunity_stage_history h JOIN public.marketing_pipeline_stages s ON s.id = h.stage_id
       WHERE h.company_id = ANY (v_aziende) AND h.entered_at >= v_da AND h.entered_at < v_a
         AND (s.name ILIKE '%appuntament%' OR s.name ILIKE '%incontro%' OR s.name ILIKE '%sopralluogo%')
         AND s.name NOT ILIKE '%da fissare%' AND s.name NOT ILIKE '%rifissare%' AND s.name NOT ILIKE '%chiamata%'
      UNION ALL
      SELECT a.company_id, coalesce(a.opportunity_id, a.id) FROM public.appointments a
       WHERE a.company_id = ANY (v_aziende) AND a.appointment_date >= p_dal AND a.appointment_date <= p_al
         AND coalesce(a.status, '') NOT IN ('annullato', 'cancelled', 'cancellato') AND NOT coalesce(a.is_blocked_slot, false)
    ) x GROUP BY x.cid
  ),
  vin AS (
    SELECT o.company_id AS cid,
           count(*) FILTER (WHERE coalesce(o.won_at, o.updated_at) >= v_da) AS n,
           count(*) FILTER (WHERE coalesce(o.won_at, o.updated_at) < v_da) AS prec,
           sum(coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0)) FILTER (WHERE coalesce(o.won_at, o.updated_at) >= v_da) AS val,
           sum(coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0)) FILTER (WHERE coalesce(o.won_at, o.updated_at) < v_da) AS val_prec
      FROM public.marketing_opportunities o
     WHERE o.company_id = ANY (v_aziende) AND o.deleted_at IS NULL AND o.status = 'won'
       AND coalesce(o.won_at, o.updated_at) >= v_dap AND coalesce(o.won_at, o.updated_at) < v_a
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
         coalesce(lav.n, 0), coalesce(lav.lavorate, 0), coalesce(lav.ferme, 0), lav.ore,
         coalesce(app.n, 0), coalesce(vin.n, 0), coalesce(vin.prec, 0), coalesce(vin.val, 0), coalesce(vin.val_prec, 0),
         coalesce(ape.n, 0), coalesce(met.v, 0), coalesce(goo.v, 0), coalesce(man.v, 0),
         ult.giorni, col.stato, coalesce(gio.serie, '[]'::jsonb)
    FROM cli JOIN public.companies c ON c.id = cli.cid
    LEFT JOIN led ON led.cid = cli.cid LEFT JOIN gio ON gio.cid = cli.cid LEFT JOIN ult ON ult.cid = cli.cid
    LEFT JOIN lav ON lav.cid = cli.cid LEFT JOIN app ON app.cid = cli.cid LEFT JOIN vin ON vin.cid = cli.cid
    LEFT JOIN ape ON ape.cid = cli.cid LEFT JOIN met ON met.cid = cli.cid LEFT JOIN goo ON goo.cid = cli.cid
    LEFT JOIN man ON man.cid = cli.cid LEFT JOIN col ON col.cid = cli.cid
   ORDER BY c.name;
END;
$function$;

-- Campagne di un cliente: spesa e lead del periodo, e le vendite nate da quei lead.
CREATE OR REPLACE FUNCTION public.agenzia_campagne_cliente(p_azienda uuid, p_dal date, p_al date)
RETURNS TABLE (chiave text, campagna text, lead bigint, vendite bigint, valore numeric, spesa numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_da timestamptz; v_a timestamptz;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato()
     OR NOT EXISTS (
       SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.company_id = p_azienda
       UNION ALL
       SELECT 1 FROM public.multi_company_access a WHERE a.user_id = auth.uid() AND a.company_id = p_azienda
          AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now()))
     OR private.agenzia_livello(p_azienda) <> 'completo' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR p_al - p_dal > 366 THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;
  v_da := p_dal::timestamp AT TIME ZONE 'Europe/Rome';
  v_a := (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome';

  RETURN QUERY
  WITH con AS (
    SELECT mc.id, coalesce(nullif(btrim(mc.meta_campaign_id), ''), nullif(btrim(mc.google_campaign_id), ''), nullif(btrim(mc.attr_campaign), '')) AS k,
           nullif(btrim(mc.attr_campaign), '') AS nome
      FROM public.marketing_contacts mc
     WHERE mc.company_id = p_azienda AND mc.deleted_at IS NULL AND mc.created_at >= v_da AND mc.created_at < v_a
       AND coalesce(mc.source, '') NOT ILIKE 'fatturazione%'
       AND coalesce(mc.source_channel, '') NOT IN ('cold_import', 'cliente_servizio')
  ),
  led AS (SELECT c.k, max(c.nome) AS nome, count(*) AS n FROM con c WHERE c.k IS NOT NULL GROUP BY c.k),
  vin AS (
    SELECT c.k, count(*) AS n, sum(coalesce(private.commercial_reporting_value(o.company_id, o.id, o.value), 0)) AS v
      FROM con c JOIN public.marketing_opportunities o ON o.contact_id = c.id AND o.company_id = p_azienda
     WHERE c.k IS NOT NULL AND o.deleted_at IS NULL AND o.status = 'won' GROUP BY c.k
  ),
  -- Ogni inserzione una volta per giorno: se il giorno ha anche le righe di
  -- campagna o di gruppo, sommarle tutte conterebbe la stessa spesa più volte.
  spe AS (
    SELECT r.campagna_id AS k, max(r.campagna_nome) AS nome, sum(r.spesa)::numeric AS v
      FROM (SELECT s.*, dense_rank() OVER (PARTITION BY s.campagna_id, s.giorno ORDER BY
                     CASE WHEN s.inserzione_id IS NOT NULL THEN 1 WHEN s.gruppo_id IS NOT NULL THEN 2 ELSE 3 END) AS liv
              FROM public.mkt_spesa_inserzione s
             WHERE s.company_id = p_azienda AND s.giorno >= p_dal AND s.giorno <= p_al AND s.campagna_id IS NOT NULL) r
     WHERE r.liv = 1 GROUP BY r.campagna_id
  )
  SELECT coalesce(led.k, spe.k), coalesce(spe.nome, led.nome, led.k, spe.k),
         coalesce(led.n, 0), coalesce(vin.n, 0), coalesce(vin.v, 0), spe.v
    FROM led FULL JOIN spe ON spe.k = led.k LEFT JOIN vin ON vin.k = led.k
   WHERE coalesce(led.n, 0) > 0 OR coalesce(spe.v, 0) > 0
   ORDER BY coalesce(spe.v, 0) DESC, coalesce(led.n, 0) DESC
   LIMIT 100;
END;
$function$;

REVOKE ALL ON FUNCTION private.agenzia_livello(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.studio_quadro_clienti(uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.agenzia_riepilogo_clienti(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.agenzia_campagne_cliente(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_quadro_clienti(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.agenzia_riepilogo_clienti(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.agenzia_campagne_cliente(uuid, date, date) TO authenticated;
