-- L'interruttore «sospensione automatica» (platform_settings.dunning_auto_suspend_enabled)
-- era letto solo da process-dunning. Il lavoro notturno enforce-lifecycle-aziende
-- sospendeva comunque chi aveva un insoluto oltre i 14 giorni, anche a interruttore spento.
-- Da qui la regola sta in un posto solo e la leggono sia il lavoro notturno sia v_insoluti.
-- Fine prova e riattivazione dopo il pagamento non cambiano.
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.sospensione_automatica_attiva()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Chiave assente o valore diverso da «true»: spenta, come in process-dunning.
  SELECT COALESCE(
    (SELECT lower(btrim(p.value::text, ' "')) = 'true'
       FROM public.platform_settings p
      WHERE p.key = 'dunning_auto_suspend_enabled'),
    false);
$function$;
REVOKE ALL ON FUNCTION public.sospensione_automatica_attiva() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sospensione_automatica_attiva() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_company_lifecycle(p_dry_run boolean DEFAULT false, p_giorni_tolleranza_insoluto integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row RECORD;
  v_trial_scaduti integer := 0; v_insoluti integer := 0; v_riattivate integer := 0;
  v_dettaglio jsonb := '[]'::jsonb;
  v_sospendi boolean := public.sospensione_automatica_attiva();
BEGIN
  -- 1. Trial scaduti → expired
  FOR v_row IN
    SELECT id, name, trial_ends_at FROM public.companies
     WHERE status = 'trial' AND trial_ends_at IS NOT NULL AND trial_ends_at < now()
       AND deleted_at IS NULL AND COALESCE(billing_comped, false) = false
       AND COALESCE(is_platform_admin_company, false) = false
  LOOP
    v_dettaglio := v_dettaglio || jsonb_build_object('azienda', v_row.name,
      'azione', 'trial_scaduto', 'scaduto_il', v_row.trial_ends_at::date);
    IF NOT p_dry_run THEN
      -- Il motivo viaggia verso il trigger, che è l'unico a scrivere l'evento.
      PERFORM set_config('app.motivo_stato',
        'Trial scaduto il ' || v_row.trial_ends_at::date, true);
      UPDATE public.companies SET status = 'expired' WHERE id = v_row.id;
    END IF;
    v_trial_scaduti := v_trial_scaduti + 1;
  END LOOP;

  -- 2. Insoluto oltre tolleranza → suspended. Solo a interruttore acceso.
  IF v_sospendi THEN
    FOR v_row IN
      SELECT id, name, last_payment_failure_at FROM public.companies
       WHERE status = 'active' AND deleted_at IS NULL
         AND COALESCE(billing_comped, false) = false
         AND COALESCE(is_platform_admin_company, false) = false
         AND stripe_subscription_status IN ('past_due', 'unpaid', 'canceled')
         AND last_payment_failure_at IS NOT NULL
         AND last_payment_failure_at < now() - make_interval(days => GREATEST(p_giorni_tolleranza_insoluto, 1))
    LOOP
      v_dettaglio := v_dettaglio || jsonb_build_object('azienda', v_row.name,
        'azione', 'sospesa_per_insoluto', 'primo_fallimento', v_row.last_payment_failure_at::date);
      IF NOT p_dry_run THEN
        PERFORM set_config('app.motivo_stato',
          'Insoluto dal ' || v_row.last_payment_failure_at::date, true);
        UPDATE public.companies SET status = 'suspended' WHERE id = v_row.id;
      END IF;
      v_insoluti := v_insoluti + 1;
    END LOOP;
  END IF;

  -- 3. Pagamento tornato buono → riattivazione.
  FOR v_row IN
    SELECT id, name FROM public.companies
     WHERE status = 'suspended' AND deleted_at IS NULL
       AND stripe_subscription_status = 'active'
       AND COALESCE(dunning_status, 'none') IN ('none', 'recovered')
  LOOP
    v_dettaglio := v_dettaglio || jsonb_build_object('azienda', v_row.name,
      'azione', 'riattivata_dopo_pagamento');
    IF NOT p_dry_run THEN
      PERFORM set_config('app.motivo_stato', 'Pagamento ripristinato', true);
      UPDATE public.companies SET status = 'active' WHERE id = v_row.id;
    END IF;
    v_riattivate := v_riattivate + 1;
  END LOOP;

  RETURN jsonb_build_object('dry_run', p_dry_run, 'trial_scaduti', v_trial_scaduti,
    'sospese_per_insoluto', v_insoluti, 'riattivate', v_riattivate,
    'sospensione_automatica_attiva', v_sospendi,
    'dettaglio', v_dettaglio, 'eseguito_il', now());
END;
$function$;
REVOKE ALL ON FUNCTION public.enforce_company_lifecycle(boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_company_lifecycle(boolean, integer) TO service_role;

-- L'elenco insoluti non deve annunciare una sospensione che non avverrà.
-- Stesse colonne e stesso security_invoker di prima: cambia solo prossima_azione.
CREATE OR REPLACE VIEW public.v_insoluti WITH (security_invoker = true) AS
 SELECT c.id AS azienda_id,
    c.name AS azienda,
    c.email,
    c.status AS stato_azienda,
    sp.name AS piano,
    sp.price_monthly AS canone_mensile,
    c.stripe_subscription_status AS stato_stripe,
    c.dunning_status AS stato_solleciti,
    c.payment_failure_count AS pagamenti_falliti,
    c.last_payment_failure_at AS primo_fallimento,
    c.last_payment_failure_reason AS motivo_fallimento,
    CASE
      WHEN c.last_payment_failure_at IS NULL THEN NULL::integer
      ELSE now()::date - c.last_payment_failure_at::date
    END AS giorni_scaduto,
    CASE
      WHEN c.last_payment_failure_at IS NULL THEN 'nessun fallimento'::text
      WHEN (now()::date - c.last_payment_failure_at::date) <= 7 THEN '0-7 giorni'::text
      WHEN (now()::date - c.last_payment_failure_at::date) <= 14 THEN '8-14 giorni'::text
      WHEN (now()::date - c.last_payment_failure_at::date) <= 30 THEN '15-30 giorni'::text
      ELSE 'oltre 30 giorni'::text
    END AS fascia_anzianita,
    COALESCE(f.fatture_aperte, 0::bigint) AS fatture_aperte,
    COALESCE(f.importo_dovuto, 0::bigint) AS importo_dovuto,
    CASE
      WHEN COALESCE(c.billing_comped, false) THEN 'in omaggio, nessuna azione'::text
      WHEN c.status = 'suspended'::text THEN 'già sospesa'::text
      WHEN c.stripe_subscription_status = ANY (ARRAY['past_due'::text, 'unpaid'::text, 'canceled'::text]) THEN
        CASE
          WHEN NOT (SELECT public.sospensione_automatica_attiva()) THEN 'Da sentire: la sospensione automatica è spenta'::text
          WHEN c.last_payment_failure_at IS NOT NULL AND c.last_payment_failure_at < (now() - '14 days'::interval) THEN 'sospensione automatica alla prossima notte'::text
          ELSE 'in tolleranza fino a 14 giorni dal primo fallimento'::text
        END
      ELSE 'nessuna azione prevista'::text
    END AS prossima_azione,
    c.billing_comped AS in_omaggio
   FROM public.companies c
     LEFT JOIN public.subscription_plans sp ON sp.id = c.subscription_plan_id
     LEFT JOIN LATERAL ( SELECT count(*) AS fatture_aperte,
            COALESCE(sum(i.amount_due), 0::bigint) AS importo_dovuto
           FROM public.subscription_invoices i
          WHERE i.company_id = c.id AND i.status = 'open'::text) f ON true
  WHERE c.deleted_at IS NULL AND COALESCE(c.is_platform_admin_company, false) = false AND ((c.stripe_subscription_status = ANY (ARRAY['past_due'::text, 'unpaid'::text, 'canceled'::text])) OR (COALESCE(c.dunning_status, 'none'::text) <> ALL (ARRAY['none'::text, 'recovered'::text])) OR COALESCE(c.payment_failure_count, 0) > 0 OR COALESCE(f.fatture_aperte, 0::bigint) > 0);
