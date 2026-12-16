-- Separate wallet movement dates from the date of the original email.
CREATE OR REPLACE FUNCTION public.get_extra_services_economics(
  _from timestamptz,
  _to   timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
  v_wholesale numeric := COALESCE(
    (SELECT costo_wholesale_sms FROM sms_pricing_config LIMIT 1), 0.008);
BEGIN
  IF NOT is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'forbidden: super_admin only';
  END IF;

  WITH sms_rev AS (
    SELECT COALESCE(sum(-importo), 0) AS revenue, count(*) AS n
    FROM sms_wallet_transazioni
    WHERE tipo LIKE 'addebito%' AND created_at >= _from AND created_at < _to
  ),
  sms_cost AS (
    SELECT
      COALESCE((SELECT sum(costo_wholesale) FROM sms_log
        WHERE stato <> 'fallito' AND created_at >= _from AND created_at < _to), 0)
      +
      COALESCE((SELECT count(*) FROM sms_messages
        WHERE direction = 'outbound' AND status <> 'failed'
          AND created_at >= _from AND created_at < _to), 0) * v_wholesale
      AS cost
  ),
  wa AS (
    SELECT COALESCE(sum(CASE WHEN amount_eur < 0 THEN -amount_eur ELSE 0 END), 0) AS revenue,
           count(*) FILTER (WHERE amount_eur < 0) AS n
    FROM whatsapp_credits_log
    WHERE created_at >= _from AND created_at < _to
  ),
  email_rows AS (
    SELECT l.type, abs(l.amount_eur) AS amount, d.created_at AS original_date,
           d.id AS original_id
      FROM email_credits_log l
      LEFT JOIN email_credits_log d ON l.type = 'refund'
       AND d.id = CASE WHEN l.metadata->>'refund_of_log_id' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
                       THEN (l.metadata->>'refund_of_log_id')::uuid END
       AND d.company_id = l.company_id AND d.type = 'deduct'
     WHERE l.type IN ('deduct','refund') AND l.created_at >= _from AND l.created_at < _to
  ),
  em AS (
    SELECT coalesce(sum(CASE WHEN type='deduct' THEN amount ELSE -amount END),0) AS revenue,
           count(*) FILTER (WHERE type='deduct') AS n,
           coalesce(sum(amount) FILTER (WHERE type='deduct'),0) AS gross,
           coalesce(sum(amount) FILTER (WHERE type='refund'),0) AS refunded,
           count(*) FILTER (WHERE type='refund') AS refunds,
           coalesce(sum(amount) FILTER (WHERE original_date < _from),0) AS previous,
           count(*) FILTER (WHERE type='refund' AND original_id IS NULL) AS unmatched,
           count(original_id) - count(DISTINCT original_id) AS repeated
      FROM email_rows
  ),
  ai AS (
    SELECT COALESCE(sum(cost_billed_eur), 0) AS revenue,
           COALESCE(sum(cost_real_eur), 0)   AS cost,
           count(*) AS n
    FROM ai_model_usage_log
    WHERE ok IS NOT FALSE AND ts >= _from AND ts < _to
  ),
  rend AS (
    SELECT COALESCE(sum(COALESCE(revenue_eur, cost_billed, 0)), 0)        AS revenue,
           COALESCE(sum(COALESCE(cost_real_total, cost_real, 0)), 0)      AS cost,
           count(*) AS n
    FROM render_sessions
    WHERE status = 'completed' AND created_at >= _from AND created_at < _to
  )
  SELECT jsonb_build_object(
    'periodo', jsonb_build_object('from', _from, 'to', _to),
    'servizi', jsonb_build_array(
      jsonb_build_object('key','sms','label','SMS',
        'revenue', (SELECT revenue FROM sms_rev),
        'cost',    (SELECT cost FROM sms_cost),
        'cost_tracked', true,
        'n_operazioni', (SELECT n FROM sms_rev)),
      jsonb_build_object('key','whatsapp','label','WhatsApp',
        'revenue', (SELECT revenue FROM wa),
        'cost',    null,
        'cost_tracked', false,
        'cost_note', 'Fatturazione Meta diretta (non tracciata a DB)',
        'n_operazioni', (SELECT n FROM wa)),
      jsonb_build_object('key','email','label','Email',
        'revenue', (SELECT revenue FROM em),
        'email_detail', (SELECT to_jsonb(e) FROM em e),
        'cost',    null,
        'cost_tracked', false,
        'cost_note', 'Incluso nel piano del provider (Resend/Elastic)',
        'n_operazioni', (SELECT n FROM em)),
      jsonb_build_object('key','ai','label','AI',
        'revenue', (SELECT revenue FROM ai),
        'cost',    (SELECT cost FROM ai),
        'cost_tracked', true,
        'n_operazioni', (SELECT n FROM ai)),
      jsonb_build_object('key','render','label','Render',
        'revenue', (SELECT revenue FROM rend),
        'cost',    (SELECT cost FROM rend),
        'cost_tracked', true,
        'n_operazioni', (SELECT n FROM rend))
    ),
    'totals', jsonb_build_object(
      'revenue',
        (SELECT revenue FROM sms_rev) + (SELECT revenue FROM wa) +
        (SELECT revenue FROM em) + (SELECT revenue FROM ai) + (SELECT revenue FROM rend),
      'cost_tracked',
        (SELECT cost FROM sms_cost) + (SELECT cost FROM ai) + (SELECT cost FROM rend),
      'margin_tracked',
        ((SELECT revenue FROM sms_rev) - (SELECT cost FROM sms_cost)) +
        ((SELECT revenue FROM ai)  - (SELECT cost FROM ai)) +
        ((SELECT revenue FROM rend) - (SELECT cost FROM rend))
    )
  ) INTO v;

  RETURN v;
END;
$$;
