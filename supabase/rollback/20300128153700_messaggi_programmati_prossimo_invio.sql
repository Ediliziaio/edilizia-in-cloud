-- Ritorno indietro di 20300128153700_messaggi_programmati_prossimo_invio.
-- Attenzione: insieme va tolto anche il wizard nuovo. Senza il trigger, un messaggio creato con
-- `next_run_at` vuoto non parte mai; e quelli in bozza vanno riaccesi solo dopo avergli dato una data.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DROP TRIGGER IF EXISTS zz_messaggio_programmato_prossimo_invio ON public.automation_flows;
DROP FUNCTION IF EXISTS private.messaggio_programmato_prossimo_invio();

-- Il corpo di 20290502081900.
CREATE OR REPLACE FUNCTION public.bulk_scheduler_acquire(p_flow_id uuid, p_scheduled_for timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_flow public.automation_flows%ROWTYPE;
  v_run public.bulk_scheduler_runs%ROWTYPE;
  v_lease uuid := gen_random_uuid();
BEGIN
  SELECT * INTO v_flow FROM public.automation_flows WHERE id = p_flow_id FOR UPDATE;
  IF NOT FOUND OR v_flow.status <> 'published' OR v_flow.deleted_at IS NOT NULL
     OR (v_flow.bulk_trigger_config->>'next_run_at')::timestamptz IS DISTINCT FROM p_scheduled_for
     OR p_scheduled_for > statement_timestamp() THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_run FROM public.bulk_scheduler_runs
    WHERE flow_id = p_flow_id AND scheduled_for = p_scheduled_for AND config_snapshot IS NOT NULL
    FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.bulk_scheduler_runs(flow_id, company_id, scheduled_for, config_snapshot)
    VALUES (p_flow_id, v_flow.company_id, p_scheduled_for, v_flow.bulk_trigger_config)
    RETURNING * INTO v_run;

    -- Risolve una volta i destinatari nel database, oltre il limite delle risposte REST.
    INSERT INTO public.bulk_scheduler_deliveries(run_id, user_id)
    SELECT v_run.id, target.user_id
    FROM public.bulk_scheduler_resolve_targets(v_flow.company_id,
      v_flow.bulk_trigger_config#>>'{target,type}', v_flow.bulk_trigger_config#>>'{target,value}') AS target;
    UPDATE public.bulk_scheduler_runs SET targets_resolved = (
      SELECT count(*) FROM public.bulk_scheduler_deliveries WHERE run_id = v_run.id
    ) WHERE id = v_run.id;
  ELSIF v_run.status <> 'running' OR v_run.lease_until > statement_timestamp() THEN
    RETURN NULL;
  ELSE
    -- Gli invii in-app usano la stessa chiave della consegna e si riconciliano
    -- anche se la risposta del database è andata persa.
    UPDATE public.bulk_scheduler_deliveries AS delivery
    SET status = 'sent', channel = 'silvio_chat'
    WHERE delivery.run_id = v_run.id AND delivery.status = 'working'
      AND EXISTS (SELECT 1 FROM public.internal_chat_messages AS message
                  WHERE message.id = delivery.id AND message.company_id = v_run.company_id);

    -- I canali esterni senza conferma vanno riconciliati prima di un nuovo invio.
    UPDATE public.bulk_scheduler_deliveries
    SET status = CASE WHEN external_started THEN 'uncertain' ELSE 'pending' END
    WHERE run_id = v_run.id AND status = 'working';
  END IF;

  UPDATE public.bulk_scheduler_runs
  SET lease_token = v_lease, lease_until = statement_timestamp() + interval '4 minutes'
  WHERE id = v_run.id;
  RETURN jsonb_build_object('run_id', v_run.id, 'lease', v_lease,
    'company_id', v_flow.company_id, 'flow_name', v_flow.name, 'config', v_run.config_snapshot);
END;
$$;

DROP FUNCTION IF EXISTS private.cron_prossima_occorrenza(text, text, timestamptz);
DROP FUNCTION IF EXISTS private.cron_valori(text, int, int, text[]);
