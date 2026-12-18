-- Dashboard Studio — tappa 5: metriche commerciali nel catalogo (18/12/2026).
-- APPLICATA il 18/12/2026: supabase/migrations/20291220213000_dashboard_metriche_commerciali.sql.
-- Questo file resta come documento della prova.
--
-- Cosa fa:
--   1. get_metric: quattro metriche nuove, aggiunte in coda ai rami esistenti (nessun ramo
--      esistente è toccato). Il corpo è la copia byte per byte della funzione viva
--      (impronta 90d8dd3621f35e48bfda9e7a503f4c9b, quella di 20291218174300) più i rami nuovi.
--        ad_spend             spesa pubblicitaria           campaign_costs, per giorno (come la dashboard Marketing)
--        contracts_signed     contratti firmati (numero)    marketing_vendite_periodo (come la dashboard Marketing)
--        contracts_value      valore dei contratti firmati  marketing_vendite_periodo, IVA esclusa per i preventivi
--        appointments_booked  appuntamenti fissati          appointments per data di CREAZIONE, annullati compresi
--   2. metric_catalog: le quattro righe (INSERT … ON CONFLICT: si può rilanciare).
--
-- Permessi: nessuna funzione nuova, nessun GRANT nuovo. Valgono i controlli già in get_metric
-- (azienda di chi chiama, utente non bloccato, permesso della categoria con puo_vedere_metrica:
-- «marketing» per spesa e contratti, «calendar» per gli appuntamenti). I contratti rispettano in più,
-- come la dashboard Marketing, «solo assegnati» e le pipeline nascoste.
-- Non scrive righe di dati oltre alle quattro del catalogo.
--
-- Provata il 18/12/2026 in una transazione annullata, come utente di Demo Azienda 2: esiti in fondo.

DO $guardia$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_metric(text,jsonb,text,text)'::regprocedure)
     NOT IN ('90d8dd3621f35e48bfda9e7a503f4c9b', '5927b28d403ba15539d3b4b9e3651eca') THEN
    RAISE EXCEPTION 'get_metric non è né la versione del 18/12/2026 né questa: rigenerare la tappa 5 dalla versione viva';
  END IF;
END
$guardia$;

CREATE OR REPLACE FUNCTION public.get_metric(p_metric_id text, p_filters jsonb DEFAULT '{}'::jsonb, p_aggregation text DEFAULT NULL::text, p_breakdown text DEFAULT 'none'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$

DECLARE
  v_user_id     UUID := auth.uid();
  v_company_id  UUID;
  v_catalog     public.metric_catalog%ROWTYPE;
  v_from        TIMESTAMPTZ;
  v_to          TIMESTAMPTZ;
  v_agg         TEXT;
  v_breakdown   TEXT := COALESCE(p_breakdown, 'none');
  v_value       NUMERIC;
  v_breakdown_rows JSONB := '[]'::jsonb;
  v_status_id   UUID;
  v_customer_id UUID;
BEGIN PERFORM private.commercial_assert_legacy_report(public.get_my_company_id());
  -- 1. Auth & company context
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  -- Azienda effettiva (vista cliente, multi-azienda); il blocco lo guardava get_user_company_id
  v_company_id := CASE WHEN public.utente_bloccato() THEN NULL ELSE public.get_my_company_id() END;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'No company context for user' USING ERRCODE = '42501';
  END IF;

  -- 2. Load metric from catalog
  SELECT * INTO v_catalog FROM public.metric_catalog
  WHERE id = p_metric_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Metric % not found or inactive', p_metric_id USING ERRCODE = '22023';
  END IF;

  -- 3. Role check
  IF v_catalog.requires_role IS NOT NULL
     AND NOT public.has_role(v_user_id, v_catalog.requires_role::app_role) THEN
    RAISE EXCEPTION 'Insufficient role for metric %', p_metric_id USING ERRCODE = '42501';
  END IF;

  -- 3b. Il permesso della categoria (puo_vedere_metrica): lo stesso delle pagine.
  IF NOT public.puo_vedere_metrica(v_company_id, v_catalog.category) THEN
    RAISE EXCEPTION 'Non hai il permesso di vedere questo dato (%)', p_metric_id USING ERRCODE = '42501';
  END IF;

  -- 4. Aggregation validation
  v_agg := COALESCE(p_aggregation, v_catalog.default_aggregation);
  IF NOT (v_agg = ANY(v_catalog.allowed_aggregations)) THEN
    RAISE EXCEPTION 'Aggregation % not allowed for metric %', v_agg, p_metric_id USING ERRCODE = '22023';
  END IF;

  -- 5. Breakdown validation
  IF NOT (v_breakdown = ANY(v_catalog.allowed_dimensions)) THEN
    RAISE EXCEPTION 'Breakdown % not allowed for metric %', v_breakdown, p_metric_id USING ERRCODE = '22023';
  END IF;

  -- 6. Period parsing
  SELECT from_ts, to_ts INTO v_from, v_to FROM public._dashboard_parse_period(p_filters);

  -- 7. Optional filter IDs (validati come UUID)
  v_status_id   := NULLIF(p_filters->>'status_id', '')::UUID;
  v_customer_id := NULLIF(p_filters->>'customer_id', '')::UUID;

  -- ─────────── DISPATCHER ───────────

  -- ═══ FINANZA (storico) ═══
  IF p_metric_id = 'revenue_total' THEN
    IF v_breakdown = 'none' THEN
      SELECT COALESCE(SUM(total_amount + public.commessa_varianti_approvate(id)), 0) INTO v_value FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        AND (v_status_id IS NULL OR current_status_id = v_status_id)
        AND (v_customer_id IS NULL OR customer_id = v_customer_id);
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY')  AS label,
               SUM(total_amount + public.commessa_varianti_approvate(id)) AS value
        FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'customer' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT o.customer_id::text AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
               SUM(o.total_amount + public.commessa_varianti_approvate(o.id)) AS value
        FROM (select * from public.orders where deleted_at is null) o LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
        GROUP BY o.customer_id, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'order_status' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value)), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(os.id::text, 'none') AS key,
               COALESCE(os.name, 'Senza stato') AS label,
               SUM(o.total_amount + public.commessa_varianti_approvate(o.id)) AS value
        FROM (select * from public.orders where deleted_at is null) o LEFT JOIN order_statuses os ON os.id = o.current_status_id
        WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
        GROUP BY os.id, os.name
      ) r;
    END IF;

  ELSIF p_metric_id = 'revenue_real' THEN
    IF v_breakdown = 'none' THEN
      SELECT COALESCE(SUM(amount), 0) INTO v_value FROM (-- fatture importate: solo per chi non fattura dall'app (la Demo 2 le ha in tutti e due)
            select ip.amount, ip.payment_date, ip.company_id from invoice_payments ip
             where not exists (select 1 from public.movimenti_cassa_native mm
                                where mm.company_id = ip.company_id and mm.tipo = 'incasso' and mm.documento_id is not null)
            union all
            -- fatture emesse dall'app
            select m.importo, m.data_movimento, m.company_id from public.movimenti_cassa_native m
             where m.tipo = 'incasso' and m.documento_id is not null
            union all
            -- rate pagate senza fattura, con l'importo che conta (il saldo è il residuo)
            select x.importo, x.paid_date, v_company_id from public.rate_importi(v_company_id) x
             where x.is_paid and x.paid_date is not null
               and x.documento_fiscale_id is null and x.invoice_id is null) incassi
      WHERE company_id = v_company_id AND payment_date BETWEEN v_from::date AND v_to::date;
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', payment_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM payment_date)::int] || to_char(payment_date, ' YY')  AS label,
               SUM(amount) AS value
        FROM (-- fatture importate: solo per chi non fattura dall'app (la Demo 2 le ha in tutti e due)
            select ip.amount, ip.payment_date, ip.company_id from invoice_payments ip
             where not exists (select 1 from public.movimenti_cassa_native mm
                                where mm.company_id = ip.company_id and mm.tipo = 'incasso' and mm.documento_id is not null)
            union all
            -- fatture emesse dall'app
            select m.importo, m.data_movimento, m.company_id from public.movimenti_cassa_native m
             where m.tipo = 'incasso' and m.documento_id is not null
            union all
            -- rate pagate senza fattura, con l'importo che conta (il saldo è il residuo)
            select x.importo, x.paid_date, v_company_id from public.rate_importi(v_company_id) x
             where x.is_paid and x.paid_date is not null
               and x.documento_fiscale_id is null and x.invoice_id is null) incassi WHERE company_id = v_company_id AND payment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    END IF;

  ELSIF p_metric_id = 'margin_total' THEN
    SELECT round(COALESCE(SUM(vm.margine), 0), 2) INTO v_value
      FROM (select * from public.orders where deleted_at is null) o JOIN public.v_ordine_marginalita vm ON vm.id = o.id
    WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to;

  ELSIF p_metric_id = 'payments_real' THEN
    IF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value)), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(category, 'senza categoria') AS key,
               COALESCE(category, 'senza categoria') AS label,
               SUM(amount) AS value
        FROM company_costs WHERE company_id = v_company_id AND is_paid = true
          AND paid_date BETWEEN v_from::date AND v_to::date
        GROUP BY category
      ) r;
    ELSE
      SELECT COALESCE(SUM(amount), 0) INTO v_value FROM company_costs
      WHERE company_id = v_company_id AND is_paid = true
        AND paid_date BETWEEN v_from::date AND v_to::date;
    END IF;

  ELSIF p_metric_id = 'overdue_receivables' THEN
    -- Rate scadute da incassare, con la regola della scheda commessa (public.rate_da_incassare).
    IF v_breakdown = 'customer' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT o.customer_id::text AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
               COALESCE(SUM(x.residuo), 0) AS value
        FROM public.rate_da_incassare(v_company_id) x
        JOIN public.orders o ON o.id = x.order_id
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE x.expected_date < CURRENT_DATE AND x.residuo > 0 AND NOT x.finanziamento
        GROUP BY o.customer_id, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COALESCE(SUM(x.residuo), 0) INTO v_value
        FROM public.rate_da_incassare(v_company_id) x
       WHERE x.expected_date < CURRENT_DATE AND NOT x.finanziamento;
    END IF;

  ELSIF p_metric_id = 'cashflow_forecast_30d' THEN
    -- Rate da incassare nei prossimi 30 giorni meno i costi da pagare, tutto IVA inclusa.
    SELECT
      COALESCE((SELECT SUM(x.residuo) FROM public.rate_da_incassare(v_company_id) x
                 WHERE x.expected_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days'), 0)
      -
      COALESCE((SELECT round(SUM(amount * (1 + COALESCE(vat_rate, 0) / 100)), 2) FROM company_costs
                WHERE company_id = v_company_id AND is_paid = false
                  AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '30 days'), 0)
    INTO v_value;



  -- ═══ ORDINI (storico) ═══
  ELSIF p_metric_id = 'orders_count' THEN
    IF v_breakdown = 'none' THEN
      SELECT COUNT(*) INTO v_value FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        AND (v_status_id IS NULL OR current_status_id = v_status_id);
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY')  AS label,
               COUNT(*) AS value
        FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'order_status' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(os.id::text, 'none') AS key,
               COALESCE(os.name, 'Senza stato') AS label,
               COUNT(*) AS value
        FROM (select * from public.orders where deleted_at is null) o LEFT JOIN order_statuses os ON os.id = o.current_status_id
        WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
        GROUP BY os.id, os.name
      ) r;
    END IF;

  ELSIF p_metric_id = 'orders_open' THEN
    SELECT COUNT(*) INTO v_value FROM (select * from public.orders where deleted_at is null) o
    WHERE o.company_id = v_company_id
      AND public.commessa_aperta(o.company_id, o.current_status_id, o.status, o.fulfillment_status);

  ELSIF p_metric_id = 'order_avg_value' THEN
    SELECT COALESCE(AVG(total_amount + public.commessa_varianti_approvate(id)), 0) INTO v_value FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to;

  ELSIF p_metric_id = 'order_avg_duration' THEN
    SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (expected_date::timestamptz - created_at)) / 86400), 0) INTO v_value
    FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id
      AND expected_date IS NOT NULL
      AND created_at BETWEEN v_from AND v_to;

  ELSIF p_metric_id = 'orders_by_status' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
      SELECT COALESCE(os.id::text, 'none') AS key,
             COALESCE(os.name, 'Senza stato') AS label,
             COUNT(*) AS value
      FROM (select * from public.orders where deleted_at is null) o LEFT JOIN order_statuses os ON os.id = o.current_status_id
      WHERE o.company_id = v_company_id
      GROUP BY os.id, os.name
    ) r;

  -- ═══ CLIENTI (storico) ═══
  ELSIF p_metric_id = 'customers_total' THEN
    SELECT COUNT(DISTINCT customer_id) INTO v_value FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id;

  ELSIF p_metric_id = 'customers_new' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', first_order), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM first_order)::int] || to_char(first_order, ' YY')  AS label,
               COUNT(*) AS value
        FROM (
          SELECT customer_id, MIN(created_at) AS first_order
          FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id
          GROUP BY customer_id
        ) x
        WHERE first_order BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM (
        SELECT customer_id, MIN(created_at) AS first_order
        FROM (select * from public.orders where deleted_at is null) orders WHERE company_id = v_company_id
        GROUP BY customer_id
      ) x WHERE first_order BETWEEN v_from AND v_to;
    END IF;

  ELSIF p_metric_id = 'customers_top' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
      SELECT o.customer_id::text AS key,
             COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
             SUM(o.total_amount + public.commessa_varianti_approvate(o.id)) AS value
      FROM (select * from public.orders where deleted_at is null) o LEFT JOIN profiles p ON p.id = o.customer_id
      WHERE o.company_id = v_company_id AND o.created_at BETWEEN v_from AND v_to
      GROUP BY o.customer_id, p.first_name, p.last_name
      ORDER BY 3 DESC
      LIMIT 10
    ) r;

  -- ═══ MARKETING (NUOVO) ═══
  ELSIF p_metric_id = 'leads_new' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY')  AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'week' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('week', created_at), 'YYYY-WW') AS key,
               to_char(date_trunc('week', created_at), '"Sett." WW') AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'day' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS key,
               to_char(date_trunc('day', created_at), 'DD/MM') AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'source' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(btrim(source), ''), 'senza_fonte') AS key,
               COALESCE(NULLIF(btrim(source), ''), 'Senza fonte') AS label,
               COUNT(*) AS value
        FROM marketing_contacts
        WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 10
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM marketing_contacts
      WHERE company_id = v_company_id AND created_at BETWEEN v_from AND v_to;
    END IF;

  ELSIF p_metric_id = 'opportunities_open' THEN
    IF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(o.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN profiles p ON p.id = o.assigned_to
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY o.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'bucket' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(s.id::text, 'none') AS key,
               COALESCE(s.name, 'Nessuna fase') AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN marketing_pipeline_stages s ON s.id = o.stage_id
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY s.id, s.name
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
      WHERE company_id = v_company_id AND status = 'open';
    END IF;

  ELSIF p_metric_id = 'pipeline_value' THEN
    IF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(o.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COALESCE(SUM(o.value), 0) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN profiles p ON p.id = o.assigned_to
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY o.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'bucket' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(s.id::text, 'none') AS key,
               COALESCE(s.name, 'Nessuna fase') AS label,
               COALESCE(SUM(o.value), 0) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN marketing_pipeline_stages s ON s.id = o.stage_id
        WHERE o.company_id = v_company_id AND o.status = 'open'
        GROUP BY s.id, s.name
      ) r;
    ELSE
      SELECT COALESCE(SUM(value), 0) INTO v_value FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
      WHERE company_id = v_company_id AND status = 'open';
    END IF;

  ELSIF p_metric_id = 'opportunities_won' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', won_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM won_at)::int] || to_char(won_at, ' YY')  AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
        WHERE company_id = v_company_id AND status = 'won'
          AND won_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(o.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) o
        LEFT JOIN profiles p ON p.id = o.assigned_to
        WHERE o.company_id = v_company_id AND o.status = 'won'
          AND o.won_at BETWEEN v_from AND v_to
        GROUP BY o.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM (SELECT commercial_raw.id,commercial_raw.company_id,commercial_raw.contact_id,commercial_raw.pipeline_id,commercial_raw.stage_id,commercial_raw.name,private.commercial_reporting_value(commercial_raw.company_id,commercial_raw.id,commercial_raw.value) AS value,commercial_raw.status,commercial_raw.source,commercial_raw.assigned_to,commercial_raw.follower_id,commercial_raw.company_name,commercial_raw.notes,commercial_raw.created_at,commercial_raw.updated_at,commercial_raw.tags,commercial_raw.call_center_id,commercial_raw.probability,commercial_raw.expected_close_date,commercial_raw.loss_reason,commercial_raw.loss_notes,commercial_raw.next_action,commercial_raw.next_action_date,commercial_raw.lost_reason_category,commercial_raw.competitor_won,commercial_raw.stalled_notified_at,commercial_raw.sales_velocity_snapshot,commercial_raw.lost_reason,commercial_raw.last_activity_at,commercial_raw.stage_changed_at,commercial_raw.fv_progetto_id,commercial_raw.tipo_opportunita,commercial_raw.deleted_at,commercial_raw.deleted_by,commercial_raw.meta_campaign_id,commercial_raw.meta_adset_id,commercial_raw.meta_ad_id,commercial_raw.meta_lead_id,commercial_raw.fbc,commercial_raw.fbp,commercial_raw.last_capi_event_at,commercial_raw.capi_purchase_sent_at,commercial_raw.google_customer_id,commercial_raw.google_campaign_id,commercial_raw.google_ad_group_id,commercial_raw.google_ad_id,commercial_raw.gclid,commercial_raw.wbraid,commercial_raw.gbraid,commercial_raw.last_google_conversion_event_at,commercial_raw.google_sale_sent_at,commercial_raw.product_line_id,commercial_raw.package_id,commercial_raw.won_at,commercial_raw.lost_at,commercial_raw.created_by,commercial_raw.stato_prima_eliminazione,commercial_raw.source_ref_table,commercial_raw.source_ref_id FROM public.marketing_opportunities commercial_raw) AS marketing_opportunities
      WHERE company_id = v_company_id AND status = 'won'
        AND won_at BETWEEN v_from AND v_to;
    END IF;

  -- ═══ APPUNTAMENTI (NUOVO) ═══
  ELSIF p_metric_id = 'appointments_count' THEN
    IF v_breakdown = 'day' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(appointment_date, 'YYYY-MM-DD') AS key,
               to_char(appointment_date, 'DD/MM') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'week' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('week', appointment_date), 'YYYY-WW') AS key,
               to_char(date_trunc('week', appointment_date), '"Sett." WW') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', appointment_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM appointment_date)::int] || to_char(appointment_date, ' YY') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(a.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM appointments a
        LEFT JOIN profiles p ON p.id = a.assigned_to
        WHERE a.company_id = v_company_id AND a.status IS DISTINCT FROM 'annullato' AND a.cancelled_at IS NULL AND a.appointment_type IS DISTINCT FROM 'blocked'
          AND a.appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY a.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSIF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(appointment_type, ''), 'Generico') AS key,
               COALESCE(NULLIF(appointment_type, ''), 'Generico') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY appointment_type
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM appointments
      WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
        AND appointment_date BETWEEN v_from::date AND v_to::date;
    END IF;

  ELSIF p_metric_id = 'appointments_completed' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', appointment_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM appointment_date)::int] || to_char(appointment_date, ' YY') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked' AND (is_completed = true OR status IN ('completato','presentato'))
          AND appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(a.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM appointments a
        LEFT JOIN profiles p ON p.id = a.assigned_to
        WHERE a.company_id = v_company_id AND a.status IS DISTINCT FROM 'annullato' AND a.cancelled_at IS NULL AND a.appointment_type IS DISTINCT FROM 'blocked' AND (a.is_completed = true OR a.status IN ('completato','presentato'))
          AND a.appointment_date BETWEEN v_from::date AND v_to::date
        GROUP BY a.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM appointments
      WHERE company_id = v_company_id AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked' AND (is_completed = true OR status IN ('completato','presentato'))
        AND appointment_date BETWEEN v_from::date AND v_to::date;
    END IF;

  -- ═══ TESORERIA (NUOVO) ═══
  ELSIF p_metric_id = 'cash_balance' THEN
 PERFORM public.richiedi_saldi_bancari(v_company_id);
    IF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(account_type, ''), 'altro') AS key,
               COALESCE(NULLIF(account_type, ''), 'Altro') AS label,
               COALESCE(SUM(current_balance), 0) AS value
        FROM bank_accounts
        WHERE company_id = v_company_id AND COALESCE(is_active, true) = true
        GROUP BY account_type
      ) r;
    ELSE
      SELECT COALESCE(SUM(current_balance), 0) INTO v_value FROM bank_accounts
      WHERE company_id = v_company_id AND COALESCE(is_active, true) = true;
    END IF;

  ELSIF p_metric_id = 'bank_inflows' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', booking_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM booking_date)::int] || to_char(booking_date, ' YY') AS label,
               COALESCE(SUM(amount), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'credit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(category, ''), 'Senza categoria') AS key,
               COALESCE(NULLIF(category, ''), 'Senza categoria') AS label,
               COALESCE(SUM(amount), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'credit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY category
      ) r;
    ELSE
      SELECT COALESCE(SUM(amount), 0) INTO v_value FROM bank_transactions
      WHERE company_id = v_company_id
        AND transaction_type = 'credit'
        AND booking_date BETWEEN v_from::date AND v_to::date;
    END IF;

  ELSIF p_metric_id = 'bank_outflows' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', booking_date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM booking_date)::int] || to_char(booking_date, ' YY') AS label,
               COALESCE(SUM(ABS(amount)), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'debit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'category' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(category, ''), 'Senza categoria') AS key,
               COALESCE(NULLIF(category, ''), 'Senza categoria') AS label,
               COALESCE(SUM(ABS(amount)), 0) AS value
        FROM bank_transactions
        WHERE company_id = v_company_id
          AND transaction_type = 'debit'
          AND booking_date BETWEEN v_from::date AND v_to::date
        GROUP BY category
      ) r;
    ELSE
      SELECT COALESCE(SUM(ABS(amount)), 0) INTO v_value FROM bank_transactions
      WHERE company_id = v_company_id
        AND transaction_type = 'debit'
        AND booking_date BETWEEN v_from::date AND v_to::date;
    END IF;

  -- ═══ MAGAZZINO (NUOVO) ═══
  ELSIF p_metric_id = 'stock_low' THEN
    SELECT COUNT(*) INTO v_value FROM warehouse_stock
    WHERE company_id = v_company_id
      AND COALESCE(min_stock_level, 0) > 0
      AND quantity <= min_stock_level;

  -- ═══ INSTALLMENTS (NUOVO) ═══
  ELSIF p_metric_id = 'installments_overdue' THEN
    -- Rate scadute con la regola della scheda commessa (senza la rata della finanziaria).
    IF v_breakdown = 'customer' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT o.customer_id::text AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Cliente') AS label,
               COALESCE(SUM(x.residuo), 0) AS value
        FROM public.rate_da_incassare(v_company_id) x
        JOIN public.orders o ON o.id = x.order_id
        LEFT JOIN profiles p ON p.id = o.customer_id
        WHERE x.expected_date < CURRENT_DATE AND x.residuo > 0 AND NOT x.finanziamento
        GROUP BY o.customer_id, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COALESCE(SUM(x.residuo), 0) INTO v_value
        FROM public.rate_da_incassare(v_company_id) x
       WHERE x.expected_date < CURRENT_DATE AND NOT x.finanziamento;
    END IF;

  -- ═══ KPI COMMERCIALI (tappa 5, 18/12/2026) ═══
  -- Spesa pubblicitaria: la stessa fonte della dashboard Marketing (campaign_costs, per giorno).
  -- Senza righe nel periodo il valore è NULL («nessun dato»), non 0: un costo per contatto a 0 € sarebbe falso.
  ELSIF p_metric_id = 'ad_spend' THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', cc.date), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM cc.date)::int] || to_char(cc.date, ' YY') AS label,
               SUM(cc.spend_amount) AS value
        FROM campaign_costs cc
        WHERE cc.company_id = v_company_id AND cc.date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'source' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(btrim(cc.source), ''), 'senza_fonte') AS key,
               COALESCE(NULLIF(btrim(cc.source), ''), 'Senza fonte') AS label,
               SUM(cc.spend_amount) AS value
        FROM campaign_costs cc
        WHERE cc.company_id = v_company_id AND cc.date BETWEEN v_from::date AND v_to::date
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 10
      ) r;
    ELSE
      SELECT SUM(cc.spend_amount) INTO v_value FROM campaign_costs cc
      WHERE cc.company_id = v_company_id AND cc.date BETWEEN v_from::date AND v_to::date;
    END IF;

  -- Contratti firmati, numero e valore: la stessa regola della dashboard Marketing
  -- (marketing_vendite_periodo: preventivi accettati o convertiti + opportunità vinte senza preventivo),
  -- con le stesse restrizioni di chi guarda: solo i propri se «solo assegnati», fuori le pipeline nascoste.
  ELSIF p_metric_id IN ('contracts_signed', 'contracts_value') THEN
    IF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', v.quando), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM v.quando)::int] || to_char(v.quando, ' YY') AS label,
               CASE WHEN p_metric_id = 'contracts_value' THEN SUM(v.valore) ELSE COUNT(*) END AS value
        FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'source' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(NULLIF(btrim(v.fonte), ''), 'senza_fonte') AS key,
               COALESCE(NULLIF(btrim(v.fonte), ''), 'Senza fonte') AS label,
               CASE WHEN p_metric_id = 'contracts_value' THEN SUM(v.valore) ELSE COUNT(*) END AS value
        FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v
        GROUP BY 1, 2
        ORDER BY 3 DESC
        LIMIT 10
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(v.venditore::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               CASE WHEN p_metric_id = 'contracts_value' THEN SUM(v.valore) ELSE COUNT(*) END AS value
        FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v
        LEFT JOIN profiles p ON p.id = v.venditore
        GROUP BY v.venditore, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT CASE WHEN p_metric_id = 'contracts_value' THEN COALESCE(SUM(v.valore), 0) ELSE COUNT(*) END INTO v_value
      FROM public.marketing_vendite_periodo(v_company_id, v_from, v_to, CASE WHEN public.solo_assegnati_attivo() THEN ARRAY[v_user_id] END, NULL, NULL, COALESCE(public.pipeline_nascoste(), '{}'::uuid[])) v;
    END IF;

  -- Appuntamenti fissati: contano per il giorno in cui sono stati PRESI (created_at), non per la data
  -- dell'appuntamento. Fuori gli slot bloccati; gli annullati restano, perché erano stati fissati.
  ELSIF p_metric_id = 'appointments_booked' THEN
    IF v_breakdown = 'day' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(created_at, 'YYYY-MM-DD') AS key,
               to_char(created_at, 'DD/MM') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
          AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'week' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('week', created_at), 'YYYY-WW') AS key,
               to_char(date_trunc('week', created_at), '"Sett." WW') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
          AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'month' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY key), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS key,
               (ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])[EXTRACT(MONTH FROM created_at)::int] || to_char(created_at, ' YY') AS label,
               COUNT(*) AS value
        FROM appointments
        WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
          AND created_at BETWEEN v_from AND v_to
        GROUP BY 1, 2
      ) r;
    ELSIF v_breakdown = 'assigned_to' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'value', value) ORDER BY value DESC), '[]'::jsonb) INTO v_breakdown_rows FROM (
        SELECT COALESCE(a.assigned_to::text, 'none') AS key,
               COALESCE(p.first_name || ' ' || p.last_name, 'Non assegnato') AS label,
               COUNT(*) AS value
        FROM appointments a
        LEFT JOIN profiles p ON p.id = a.assigned_to
        WHERE a.company_id = v_company_id AND a.appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(a.is_blocked_slot, false)
          AND a.created_at BETWEEN v_from AND v_to
        GROUP BY a.assigned_to, p.first_name, p.last_name
        ORDER BY 3 DESC
        LIMIT 20
      ) r;
    ELSE
      SELECT COUNT(*) INTO v_value FROM appointments
      WHERE company_id = v_company_id AND appointment_type IS DISTINCT FROM 'blocked' AND NOT COALESCE(is_blocked_slot, false)
        AND created_at BETWEEN v_from AND v_to;
    END IF;


  ELSE
    RAISE EXCEPTION 'Metric % not implemented yet', p_metric_id USING ERRCODE = '22023';
  END IF;

  -- ─────────── Return ───────────
  RETURN jsonb_build_object(
    'value',     v_value,
    'breakdown', v_breakdown_rows,
    'meta', jsonb_build_object(
      'metric_id',     p_metric_id,
      'aggregation',   v_agg,
      'breakdown_dim', v_breakdown,
      'period_from',   v_from,
      'period_to',     v_to,
      'generated_at',  NOW()
    )
  );
END 
$fn$;

-- I permessi restano quelli di prima (CREATE OR REPLACE non li tocca); ribaditi per chiarezza.
REVOKE ALL ON FUNCTION public.get_metric(text,jsonb,text,text) FROM PUBLIC, anon;

-- Il catalogo DOPO la funzione: una riga attiva non deve mai indicare un ramo che non c'è.
INSERT INTO public.metric_catalog
  (id, name, description, category, value_type, default_aggregation, allowed_aggregations, allowed_dimensions, sql_template, requires_role, is_active)
VALUES
  ('ad_spend', 'Spesa pubblicitaria',
   'Somma della spesa delle campagne (campaign_costs) con data nel periodo. Senza righe nel periodo: nessun dato, non zero.',
   'marketing', 'currency', 'sum', ARRAY['sum'], ARRAY['none','month','source'], 'SEE get_metric dispatcher', NULL, true),
  ('contracts_signed', 'Contratti firmati',
   'Preventivi accettati o convertiti + opportunità vinte senza preventivo, nel periodo (marketing_vendite_periodo).',
   'marketing', 'count', 'count', ARRAY['count'], ARRAY['none','month','source','assigned_to'], 'SEE get_metric dispatcher', NULL, true),
  ('contracts_value', 'Valore dei contratti firmati',
   'Valore dei contratti firmati nel periodo: imponibile dei preventivi, valore delle opportunità vinte senza preventivo.',
   'marketing', 'currency', 'sum', ARRAY['sum'], ARRAY['none','month','source','assigned_to'], 'SEE get_metric dispatcher', NULL, true),
  ('appointments_booked', 'Appuntamenti fissati',
   'Appuntamenti presi nel periodo, per data di creazione. Fuori gli slot bloccati; gli annullati restano.',
   'calendar', 'count', 'count', ARRAY['count'], ARRAY['none','day','week','month','assigned_to'], 'SEE get_metric dispatcher', NULL, true)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  value_type = EXCLUDED.value_type,
  default_aggregation = EXCLUDED.default_aggregation,
  allowed_aggregations = EXCLUDED.allowed_aggregations,
  allowed_dimensions = EXCLUDED.allowed_dimensions,
  sql_template = EXCLUDED.sql_template,
  requires_role = EXCLUDED.requires_role,
  is_active = EXCLUDED.is_active;

-- ─────────────────────────────────────────────────────────────────────────────────────────────
-- ESITI DELLA PROVA (18/12/2026) — transazione annullata, utente di Demo Azienda 2
-- (set local request.jwt.claims …; set local role authenticated). Il corpo è stato ricostruito nel
-- database dalla funzione viva + i rami nuovi: impronta ottenuta 5927b28d403ba15539d3b4b9e3651eca,
-- uguale a quella del corpo scritto in questo file.
--
--   Metrica (Demo 2, «quest'anno»)            Valore
--   contracts_signed                           136   (lo stesso numero di marketing_vendite_periodo chiamata a mano)
--   contracts_value                            9.989.036,64 €
--   contracts_signed, anno scorso              53
--   contracts_signed per mese                  12 righe, gen 26 … dic 26 (13, 8, 11, 14, 14, 21, 19, 11, 11, 6, 6, 2 = 136)
--   contracts_signed per fonte                 Senza fonte 66, demo 59, facebook 2, … (10 righe)
--   contracts_value per venditore              6 righe; primo: Marco Ricci 5.697.055,20 €
--   appointments_booked                        672   (per mese: 55, 40, 45, 72, 37, 46, 30, 37, 37, 272, 1)
--   appointments_booked per persona, primo     Non assegnato 495
--   ad_spend senza righe in campaign_costs     NULL («nessun dato»), scomposizione []
--   ad_spend con tre righe di prova inserite nella stessa transazione (700 € oggi, 300 € 40 giorni fa,
--   999 € a fine anno scorso):                 quest'anno 1.000 · questo mese 700 · anno scorso 999 · ieri NULL
--                                              per fonte: facebook 700, google_ads 300 · per mese: nov 26 300, dic 26 700
--   Per confronto, metriche già esistenti:     leads_new 234 · appointments_count 551 · appointments_completed 461
--                                              opportunities_won 5 (invariata)
--
--   Permessi dopo la sostituzione: {postgres, authenticated, service_role}; anon non può eseguire.
--   Dopo il rollback: funzione viva con l'impronta di prima (90d8dd3621f35e48bfda9e7a503f4c9b),
--   catalogo a 31 righe, nessuna riga di prova in campaign_costs.
--
-- DA SAPERE PRIMA DI APPLICARE
--   - Demo 2 non ha righe in campaign_costs: la spesa lì resta «nessun dato» finché non si collega
--     Meta/Google o non si inseriscono i costi a mano.
--   - appointments non ha un indice su (company_id, created_at): appointments_booked filtra per azienda
--     e poi per data. Sui volumi di oggi basta; se serve: CREATE INDEX CONCURRENTLY, in una migrazione a parte.
--   - I contratti rispettano «solo assegnati» e le pipeline nascoste, come la dashboard Marketing.
--     Le metriche vecchie di get_metric (opportunità, contatti, appuntamenti) no: per un utente
--     ristretto i rapporti fra le une e le altre mescolano universi diversi. È un difetto di prima,
--     non introdotto qui.
--   - Lato client: dopo l'applicazione vanno spostate le definizioni da METRICHE_DA_ATTIVARE a
--     REGISTRO_METRICHE (metricRegistry.ts), aggiunte le ricette commerciali alla tavolozza
--     (categorieRicette in widgetRecipes.ts) e aggiornato l'elenco ATTIVE_NEL_CATALOGO del test
--     dashboardStudioMotore.
