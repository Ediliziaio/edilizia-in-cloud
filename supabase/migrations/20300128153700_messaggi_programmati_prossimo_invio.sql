-- Messaggi programmati: il primo invio parte all'orario scelto, non appena creati (24/12/2026).
--
-- Il wizard salvava il flusso già pubblicato con `next_run_at = adesso + 5 minuti`, contando sul
-- fatto che il runner ricalcolasse la data prima di spedire. Il runner invece spedisce tutto ciò
-- che è scaduto e calcola solo la volta DOPO: un «Lun-Ven 07:00» creato alle 22 arrivava agli
-- operai alle 22:05. Stesso effetto riaccendendo un messaggio in bozza o ripristinandolo dal
-- cestino, dove `next_run_at` era rimasto nel passato.
--
-- La data la scrive il database, perché le strade che accendono un messaggio sono tante (wizard,
-- elenco delle automazioni, Impostazioni → Notifiche, pagina del super admin, cestino, telefono):
--   1. creato o riacceso → prima occorrenza dell'orario DOPO adesso, nel fuso del messaggio;
--   2. fermo (bozza, archiviato, cestino) → nessuna data; una copia non eredita l'ultimo invio;
--   3. acceso e con lo stesso orario → la data va solo avanti: chi risalva una copia vecchia della
--      configurazione non rimette in coda un invio già passato;
--   4. un'occorrenza scaduta da più di 2 ore e mai iniziata non parte: si passa alla successiva.
--      Copre ciò che non passa dal trigger (il ripristino di un'azienda dal backup gira a trigger
--      spenti) e i giri saltati per un fermo. Resta scritta in bulk_scheduler_runs come non inviata.
--
-- Al 24/12/2026 in produzione non c'è nessun messaggio programmato: niente dati da correggere.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ── 1. Un campo del cron → i valori che ammette (NULL se non è valido) ───────
CREATE OR REPLACE FUNCTION private.cron_valori(p_campo text, p_min int, p_max int, p_nomi text[] DEFAULT '{}')
RETURNS int[] LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  v_campo text := lower(p_campo);
  v_parte text;
  v_m text[];
  v_da int;
  v_a int;
  v_passo int;
  v_valori int[] := '{}';
BEGIN
  -- MON-FRI, JAN…: il primo nome vale p_min (gennaio = 1, domenica = 0).
  FOR i IN 1..cardinality(p_nomi) LOOP
    v_campo := regexp_replace(v_campo, '\m' || p_nomi[i] || '\M', (p_min + i - 1)::text, 'g');
  END LOOP;

  FOREACH v_parte IN ARRAY string_to_array(v_campo, ',') LOOP
    v_m := regexp_match(v_parte, '^(?:\*|\?|(\d{1,2})(?:-(\d{1,2}))?)(?:/(\d{1,2}))?$');
    IF v_m IS NULL THEN RETURN NULL; END IF;
    v_da := coalesce(v_m[1]::int, p_min);
    v_a := CASE WHEN v_m[2] IS NOT NULL THEN v_m[2]::int
                WHEN v_m[1] IS NULL OR v_m[3] IS NOT NULL THEN p_max
                ELSE v_da END;
    v_passo := coalesce(v_m[3]::int, 1);
    IF v_da < p_min OR v_a > p_max OR v_da > v_a OR v_passo < 1 THEN RETURN NULL; END IF;
    v_valori := v_valori || ARRAY(SELECT generate_series(v_da, v_a, v_passo));
  END LOOP;
  RETURN nullif(ARRAY(SELECT DISTINCT v FROM unnest(v_valori) AS v ORDER BY v), '{}');
END $$;

-- ── 2. La prima occorrenza dopo un istante ───────────────────────────────────
-- Cron a 5 campi, letto nell'ora locale del fuso: le 07:00 restano le 07:00 anche dopo il cambio
-- dell'ora. Un orario che il cambio salta (02:30 di fine marzo) parte un'ora più avanti; uno che
-- capita due volte (02:30 di fine ottobre) parte una volta sola.
-- Con giorno del mese E giorno della settimana basta che ne valga uno, come fa cron-parser, la
-- libreria con cui il runner calcola le volte successive.
-- NULL se l'orario non è valido o non capita mai (30 febbraio).
CREATE OR REPLACE FUNCTION private.cron_prossima_occorrenza(p_cron text, p_fuso text, p_dopo timestamptz)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  v_campi text[] := regexp_split_to_array(btrim(p_cron), '\s+');
  v_minuti int[];
  v_ore int[];
  v_giorni int[];
  v_mesi int[];
  v_settimana int[];
  v_ogni_giorno boolean;
  v_ogni_settimana boolean;
  v_inizio date := (p_dopo AT TIME ZONE p_fuso)::date;
  v_giorno date;
  v_trovata timestamptz;
BEGIN
  IF cardinality(v_campi) IS DISTINCT FROM 5 THEN RETURN NULL; END IF;
  v_minuti := private.cron_valori(v_campi[1], 0, 59);
  v_ore := private.cron_valori(v_campi[2], 0, 23);
  v_giorni := private.cron_valori(v_campi[3], 1, 31);
  v_mesi := private.cron_valori(v_campi[4], 1, 12, '{jan,feb,mar,apr,may,jun,jul,aug,sep,oct,nov,dec}');
  v_settimana := private.cron_valori(v_campi[5], 0, 7, '{sun,mon,tue,wed,thu,fri,sat}');
  IF v_minuti IS NULL OR v_ore IS NULL OR v_giorni IS NULL OR v_mesi IS NULL OR v_settimana IS NULL THEN
    RETURN NULL;
  END IF;
  -- La domenica si scrive 0 o 7.
  v_settimana := ARRAY(SELECT DISTINCT v % 7 FROM unnest(v_settimana) AS v);
  v_ogni_giorno := cardinality(v_giorni) = 31;
  v_ogni_settimana := cardinality(v_settimana) = 7;

  -- Dieci anni: abbastanza anche per un 29 febbraio a cavallo del 2100.
  FOR i IN 0..3660 LOOP
    v_giorno := v_inizio + i;
    CONTINUE WHEN NOT extract(month FROM v_giorno)::int = ANY (v_mesi);
    CONTINUE WHEN NOT CASE
      WHEN v_ogni_giorno THEN extract(dow FROM v_giorno)::int = ANY (v_settimana)
      WHEN v_ogni_settimana THEN extract(day FROM v_giorno)::int = ANY (v_giorni)
      ELSE extract(day FROM v_giorno)::int = ANY (v_giorni) OR extract(dow FROM v_giorno)::int = ANY (v_settimana)
    END;
    SELECT min(t.istante) INTO v_trovata
    FROM (SELECT (v_giorno + make_time(o, m, 0)) AT TIME ZONE p_fuso AS istante
          FROM unnest(v_ore) AS o, unnest(v_minuti) AS m) AS t
    WHERE t.istante > p_dopo;
    IF v_trovata IS NOT NULL THEN RETURN v_trovata; END IF;
  END LOOP;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION private.cron_valori(text, int, int, text[]),
  private.cron_prossima_occorrenza(text, text, timestamptz) FROM PUBLIC, anon, authenticated;
-- bulk_scheduler_acquire gira coi diritti di chi la chiama, cioè del runner.
GRANT EXECUTE ON FUNCTION private.cron_valori(text, int, int, text[]),
  private.cron_prossima_occorrenza(text, text, timestamptz) TO service_role;

-- ── 3. La data del prossimo invio, a ogni scrittura del flusso ───────────────
CREATE OR REPLACE FUNCTION private.messaggio_programmato_prossimo_invio() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_prossimo timestamptz;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.bulk_trigger_config := NEW.bulk_trigger_config || '{"last_run_at": null}'::jsonb;
  END IF;

  IF NEW.status IS DISTINCT FROM 'published' OR NEW.deleted_at IS NOT NULL THEN
    NEW.bulk_trigger_config := NEW.bulk_trigger_config || '{"next_run_at": null}'::jsonb;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'published' AND OLD.deleted_at IS NULL
     AND OLD.bulk_trigger_config->>'next_run_at' IS NOT NULL
     AND OLD.bulk_trigger_config->'cron' IS NOT DISTINCT FROM NEW.bulk_trigger_config->'cron'
     AND OLD.bulk_trigger_config->'timezone' IS NOT DISTINCT FROM NEW.bulk_trigger_config->'timezone' THEN
    -- Era già acceso con questo orario: la data la sposta avanti il runner a fine giro.
    IF NEW.bulk_trigger_config->>'next_run_at' IS NULL
       OR (NEW.bulk_trigger_config->>'next_run_at')::timestamptz < (OLD.bulk_trigger_config->>'next_run_at')::timestamptz THEN
      NEW.bulk_trigger_config := NEW.bulk_trigger_config
        || jsonb_build_object('next_run_at', OLD.bulk_trigger_config->'next_run_at');
    END IF;
    RETURN NEW;
  END IF;

  v_prossimo := private.cron_prossima_occorrenza(NEW.bulk_trigger_config->>'cron',
    coalesce(NEW.bulk_trigger_config->>'timezone', 'Europe/Rome'), statement_timestamp());
  IF v_prossimo IS NULL THEN
    RAISE EXCEPTION 'L''orario del messaggio programmato non è valido: scegline uno dall''elenco o correggi quello scritto a mano.'
      USING ERRCODE = '23514';
  END IF;
  NEW.bulk_trigger_config := NEW.bulk_trigger_config || jsonb_build_object('next_run_at', v_prossimo);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.messaggio_programmato_prossimo_invio() FROM PUBLIC, anon, authenticated;

-- «zz_»: i trigger scattano in ordine alfabetico, e lo stato di un flusso ripristinato dal cestino
-- lo rimette trg_automazione_cestino_stato. Questo deve venire dopo.
DROP TRIGGER IF EXISTS zz_messaggio_programmato_prossimo_invio ON public.automation_flows;
CREATE TRIGGER zz_messaggio_programmato_prossimo_invio
  BEFORE INSERT OR UPDATE ON public.automation_flows
  FOR EACH ROW WHEN (jsonb_typeof(NEW.bulk_trigger_config) = 'object')
  EXECUTE FUNCTION private.messaggio_programmato_prossimo_invio();

-- ── 4. Il runner non inizia un'occorrenza arretrata ──────────────────────────
-- Uguale a 20290502081900 più il blocco «Arretrata».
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

  -- Arretrata: nessuno l'ha ancora iniziata ed è scaduta da più di 2 ore. Un giro già iniziato
  -- (oltre 200 destinatari, o interrotto a metà) invece si finisce, qualunque ora sia.
  IF NOT FOUND AND p_scheduled_for < statement_timestamp() - interval '2 hours' THEN
    INSERT INTO public.bulk_scheduler_runs(flow_id, company_id, scheduled_for, config_snapshot,
      status, finished_at, error_summary)
    VALUES (p_flow_id, v_flow.company_id, p_scheduled_for, v_flow.bulk_trigger_config,
      'failed', statement_timestamp(), 'Non inviato: l''orario era passato da più di 2 ore');
    UPDATE public.automation_flows
    SET bulk_trigger_config = bulk_trigger_config || jsonb_build_object('next_run_at',
      private.cron_prossima_occorrenza(bulk_trigger_config->>'cron',
        coalesce(bulk_trigger_config->>'timezone', 'Europe/Rome'), statement_timestamp()))
    WHERE id = p_flow_id;
    RETURN NULL;
  END IF;

  IF v_run.id IS NULL THEN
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
REVOKE ALL ON FUNCTION public.bulk_scheduler_acquire(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_scheduler_acquire(uuid, timestamptz) TO service_role;
