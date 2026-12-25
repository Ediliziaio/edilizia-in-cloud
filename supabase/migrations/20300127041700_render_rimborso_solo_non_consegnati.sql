-- Render: quando un tentativo fallisce torna solo il credito che non ha prodotto un render.
--
-- `refund_render_credit_all` restituiva tutti i consumi della sessione ancora senza rimborso, e un render
-- riuscito non segnava il suo: al primo fallimento successivo (rigenerazione o correzione a pagamento) tornava
-- anche il credito del render già consegnato. Lo stesso dalla ripresa di un lavoro bloccato e dal cron.
--
-- Il segno lo mette il database quando la sessione diventa consegnata, in `metadata.consegnato_il` del consumo:
-- vale per tutti i moduli senza toccare le edge function. Una tabella di sessioni nuova va aggiunta all'elenco
-- in fondo (`scripts/test-render-consegnati.mjs` si ferma se ne manca una).
--
-- Non tocca righe esistenti: né saldi, né storico. I render consegnati prima di oggi, senza segno, vengono
-- riconosciuti quando la loro sessione viene riaperta.
SET LOCAL lock_timeout = '3s';

-- I consumi di una sessione ancora da restituire: né rimborsati, né consegnati. I rimborsi vecchi non dicono
-- quale consumo chiudono: si abbinano in ordine di data, come prima.
CREATE OR REPLACE FUNCTION private.render_consumi_aperti(_company_id uuid, _session_id uuid)
RETURNS SETOF public.render_credit_ledger
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT c.*
    FROM public.render_credit_ledger c
   WHERE c.company_id = _company_id AND c.session_id = _session_id AND c.reason = 'consume'
     AND NULLIF(c.metadata->>'consegnato_il', '') IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.render_credit_ledger f
        WHERE f.company_id = _company_id AND f.session_id = _session_id AND f.reason = 'refund'
          AND f.metadata->>'consume_ledger_id' = c.id::text)
   ORDER BY c.created_at, c.id
  OFFSET (
    SELECT count(*) FROM public.render_credit_ledger v
     WHERE v.company_id = _company_id AND v.session_id = _session_id AND v.reason = 'refund'
       AND NULLIF(v.metadata->>'consume_ledger_id', '') IS NULL);
$$;
REVOKE ALL ON FUNCTION private.render_consumi_aperti(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.render_segna_consegna()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Lo stesso lucchetto di addebito e rimborso.
  PERFORM 1 FROM public.render_credits WHERE company_id = NEW.company_id FOR UPDATE;

  IF TG_ARGV[0] = 'consegna' THEN
    -- Un render consegnato vale un consumo: l'ultimo. Uno più vecchio ancora aperto è di un tentativo morto e
    -- resta da restituire. Se l'ultimo è già chiuso (correzione inclusa) non c'è niente da segnare.
    UPDATE public.render_credit_ledger l
       SET metadata = COALESCE(l.metadata, '{}'::jsonb)
         || jsonb_build_object('consegnato_il', COALESCE(NEW.processing_completed_at, now()))
     WHERE l.id = (
         SELECT c.id FROM public.render_credit_ledger c
          WHERE c.company_id = NEW.company_id AND c.session_id = NEW.id AND c.reason = 'consume'
          ORDER BY c.created_at DESC, c.id DESC LIMIT 1)
       AND l.id IN (SELECT a.id FROM private.render_consumi_aperti(NEW.company_id, NEW.id) a);

  ELSIF NOT EXISTS (
    SELECT 1 FROM public.render_credit_ledger c
     WHERE c.company_id = NEW.company_id AND c.session_id = NEW.id AND c.reason = 'consume'
       AND NULLIF(c.metadata->>'consegnato_il', '') IS NOT NULL
  ) THEN
    -- Riapertura di una sessione consegnata senza segno (prima di questa migrazione): tutto ciò che è stato
    -- consumato fino a quella consegna è pagato.
    UPDATE public.render_credit_ledger l
       SET metadata = COALESCE(l.metadata, '{}'::jsonb)
         || jsonb_build_object('consegnato_il', COALESCE(OLD.processing_completed_at, now()))
     WHERE l.id IN (
         SELECT a.id FROM private.render_consumi_aperti(NEW.company_id, NEW.id) a
          WHERE OLD.processing_completed_at IS NULL OR a.created_at <= OLD.processing_completed_at);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Un problema nel registro dei crediti non deve impedire la consegna del render.
  RAISE WARNING 'render_segna_consegna: % su % (%)', NEW.id, TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.render_segna_consegna() FROM PUBLIC, anon, authenticated;

-- Identica a 20281213100000, tranne i consumi da restituire: solo quelli aperti.
CREATE OR REPLACE FUNCTION public.refund_render_credit_all(
 _company_id uuid, _session_id uuid, _reason_meta jsonb DEFAULT NULL
) RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 v_balance integer; v_units integer; v_refunded integer:=0; v_closed integer:=0;
 v_ledger uuid; r record;
BEGIN
 IF _company_id IS NULL OR _session_id IS NULL THEN
  RETURN json_build_object('status','skipped','refunded',0);
 END IF;
 SELECT balance INTO v_balance FROM public.render_credits WHERE company_id=_company_id FOR UPDATE;
 IF NOT FOUND THEN RETURN json_build_object('status','skipped','refunded',0,'reason','missing_credit_account'); END IF;
 FOR r IN
  SELECT c.id,c.delta,c.purchase_id,COALESCE(c.revenue_eur,0) AS revenue_eur
  FROM private.render_consumi_aperti(_company_id,_session_id) c
  ORDER BY c.created_at,c.id
 LOOP
  v_units:=GREATEST(-r.delta,0);
  IF v_units>0 THEN
   UPDATE public.render_credits SET balance=balance+v_units,total_used=GREATEST(total_used-v_units,0),updated_at=now()
   WHERE company_id=_company_id RETURNING balance INTO v_balance;
   IF r.purchase_id IS NOT NULL AND to_regclass('public.render_credit_purchases') IS NOT NULL THEN
    UPDATE public.render_credit_purchases SET credits_remaining=credits_remaining+v_units WHERE id=r.purchase_id AND company_id=_company_id;
   END IF;
  END IF;
  INSERT INTO public.render_credit_ledger(company_id,delta,balance_after,reason,session_id,user_id,revenue_eur,purchase_id,metadata)
  VALUES(_company_id,v_units,v_balance,'refund',_session_id,NULL,
   CASE WHEN v_units>0 THEN -r.revenue_eur ELSE 0 END,
   CASE WHEN v_units>0 THEN r.purchase_id ELSE NULL END,
   COALESCE(_reason_meta,'{}'::jsonb)||jsonb_build_object('reason_text','Refund del consumo effettivo','consume_ledger_id',r.id,'unlimited',v_units=0))
  RETURNING id INTO v_ledger;
  v_refunded:=v_refunded+v_units; v_closed:=v_closed+1;
 END LOOP;
 RETURN json_build_object('status',CASE WHEN v_closed>0 THEN 'refunded' ELSE 'no_outstanding_consume' END,
  'refunded',v_refunded,'closed_consumes',v_closed,'balance_after',v_balance,'ledger_id',v_ledger);
END; $$;
REVOKE EXECUTE ON FUNCTION public.refund_render_credit_all(uuid,uuid,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refund_render_credit_all(uuid,uuid,jsonb) TO service_role;

-- Il cron di pulizia, come in 20260716150000 tranne due punti:
--  * una sessione infissi «pending» è appesa solo se ha un consumo da restituire: un render consegnato e
--    riaperto non lo è;
--  * il rimborso si fa prima del messaggio, che dice «credito rimborsato» solo se un credito è tornato.
CREATE OR REPLACE FUNCTION public.sweep_stuck_render_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_table text;
  v_has_error_col boolean;
  v_reso boolean;
  v_verticals constant text[] := ARRAY[
    'render_stanza_sessions','render_pavimento_sessions',
    'render_facciata_sessions','render_persiane_sessions',
    'render_tetto_sessions','render_pergole_sessions','render_piscine_sessions',
    'render_technical_sessions'
  ];
  c_errore_reso constant text := 'Render interrotto dal sistema per timeout. Il credito è stato rimborsato automaticamente: riprova quando vuoi.';
  c_errore constant text := 'Render interrotto dal sistema per timeout. Riprova quando vuoi.';
  c_titolo_reso constant text := 'Render interrotto — credito rimborsato';
  c_titolo constant text := 'Render interrotto';
  c_testo_reso constant text := 'Un render è andato in timeout ed è stato interrotto. Il credito è già tornato sul tuo saldo: puoi riprovare subito.';
  c_testo constant text := 'Un render è andato in timeout ed è stato interrotto. Puoi riprovare subito.';
  r record;
BEGIN
  -- 1) Infissi (render_sessions: anche i pending col credito scalato)
  FOR r IN
    SELECT rs.id, rs.company_id, rs.created_by
    FROM render_sessions rs
    WHERE
      (rs.status = 'processing'
        AND rs.processing_started_at < now() - interval '5 minutes')
      OR (rs.status = 'pending'
        AND rs.created_at < now() - interval '15 minutes'
        AND EXISTS (SELECT 1 FROM private.render_consumi_aperti(rs.company_id, rs.id)))
    FOR UPDATE OF rs SKIP LOCKED
  LOOP
    v_reso := false;
    BEGIN
      v_reso := (public.refund_render_credit_all(
        r.company_id, r.id,
        jsonb_build_object('source', 'sweep_stuck_render_sessions')
      )->>'refunded')::integer > 0;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'sweep: refund fallito per sessione infissi % (%)', r.id, SQLERRM;
    END;

    UPDATE render_sessions
    SET status = 'failed',
        processing_completed_at = now(),
        error_message = CASE WHEN v_reso THEN c_errore_reso ELSE c_errore END
    WHERE id = r.id;

    IF r.created_by IS NOT NULL THEN
      BEGIN
        INSERT INTO notifications (
          company_id, user_id, type, title, body,
          entity_type, entity_id, action_url, is_read, is_dismissed
        ) VALUES (
          r.company_id, r.created_by, 'render_failed',
          CASE WHEN v_reso THEN c_titolo_reso ELSE c_titolo END,
          CASE WHEN v_reso THEN c_testo_reso ELSE c_testo END,
          'render_session', r.id, '/azienda/render', false, false
        );
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  -- 2) Bagno (tabella con stati in italiano, niente created_by)
  FOR r IN
    SELECT rb.id, rb.company_id
    FROM render_bagno_sessions rb
    WHERE rb.stato = 'processing'
      AND rb.processing_started_at < now() - interval '5 minutes'
    FOR UPDATE OF rb SKIP LOCKED
  LOOP
    UPDATE render_bagno_sessions
    SET stato = 'errore',
        processing_completed_at = now()
    WHERE id = r.id;

    BEGIN
      PERFORM public.refund_render_credit_all(
        r.company_id, r.id,
        jsonb_build_object('source', 'sweep_stuck_render_sessions', 'vertical', 'bagno')
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'sweep: refund fallito per sessione bagno % (%)', r.id, SQLERRM;
    END;

    v_count := v_count + 1;
  END LOOP;

  -- 3) Gli altri verticali (schema uniforme in inglese, con created_by)
  FOREACH v_table IN ARRAY v_verticals LOOP
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_table
        AND column_name = 'error_message'
    ) INTO v_has_error_col;

    FOR r IN EXECUTE format(
      'SELECT id, company_id, created_by FROM public.%I
       WHERE status = ''processing''
         AND processing_started_at < now() - interval ''5 minutes''
       FOR UPDATE SKIP LOCKED', v_table)
    LOOP
      v_reso := false;
      BEGIN
        v_reso := (public.refund_render_credit_all(
          r.company_id, r.id,
          jsonb_build_object('source', 'sweep_stuck_render_sessions', 'vertical', v_table)
        )->>'refunded')::integer > 0;
      EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'sweep: refund fallito per sessione % di % (%)', r.id, v_table, SQLERRM;
      END;

      IF v_has_error_col THEN
        EXECUTE format(
          'UPDATE public.%I SET status = ''failed'', processing_completed_at = now(), error_message = $2 WHERE id = $1',
          v_table
        ) USING r.id, CASE WHEN v_reso THEN c_errore_reso ELSE c_errore END;
      ELSE
        EXECUTE format(
          'UPDATE public.%I SET status = ''failed'', processing_completed_at = now() WHERE id = $1',
          v_table
        ) USING r.id;
      END IF;

      IF r.created_by IS NOT NULL THEN
        BEGIN
          INSERT INTO notifications (
            company_id, user_id, type, title, body,
            entity_type, entity_id, action_url, is_read, is_dismissed
          ) VALUES (
            r.company_id, r.created_by, 'render_failed',
            CASE WHEN v_reso THEN c_titolo_reso ELSE c_titolo END,
            CASE WHEN v_reso THEN c_testo_reso ELSE c_testo END,
            'render_session', r.id, '/azienda/render', false, false
          );
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;
      END IF;

      v_count := v_count + 1;
    END LOOP;
  END LOOP;

  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.sweep_stuck_render_sessions() FROM public, anon, authenticated;

-- Consegna = stato finale E data di fine nuova: una correzione fallita rimette lo stato finale con la data del
-- render di prima, e quella non è una consegna.
DO $do$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('render_sessions', 'status', 'completed'),
    ('render_bagno_sessions', 'stato', 'completato'),
    ('render_stanza_sessions', 'status', 'completed'),
    ('render_pavimento_sessions', 'status', 'completed'),
    ('render_facciata_sessions', 'status', 'completed'),
    ('render_persiane_sessions', 'status', 'completed'),
    ('render_tetto_sessions', 'status', 'completed'),
    ('render_pergole_sessions', 'status', 'completed'),
    ('render_piscine_sessions', 'status', 'completed'),
    ('render_technical_sessions', 'status', 'completed')
  ) AS v(tabella, stato, consegnato)
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS render_segna_consegna ON public.%I', r.tabella);
    EXECUTE format(
      'CREATE TRIGGER render_segna_consegna AFTER UPDATE OF %1$I ON public.%2$I FOR EACH ROW
         WHEN (NEW.%1$I = %3$L AND OLD.%1$I IS DISTINCT FROM %3$L
           AND NEW.processing_completed_at IS DISTINCT FROM OLD.processing_completed_at)
         EXECUTE FUNCTION private.render_segna_consegna(''consegna'')',
      r.stato, r.tabella, r.consegnato);
    EXECUTE format('DROP TRIGGER IF EXISTS render_segna_riapertura ON public.%I', r.tabella);
    EXECUTE format(
      'CREATE TRIGGER render_segna_riapertura AFTER UPDATE OF %1$I ON public.%2$I FOR EACH ROW
         WHEN (OLD.%1$I = %3$L AND NEW.%1$I IS DISTINCT FROM %3$L)
         EXECUTE FUNCTION private.render_segna_consegna(''riapertura'')',
      r.stato, r.tabella, r.consegnato);
  END LOOP;
END;
$do$;
