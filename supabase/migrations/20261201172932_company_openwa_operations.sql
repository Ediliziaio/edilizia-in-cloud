-- Delivery events are retained until their outbound row is registered, so an
-- ack arriving before the HTTP send response is not lost.
ALTER TABLE public.company_openwa_messages DROP CONSTRAINT company_openwa_messages_status_check;
ALTER TABLE public.company_openwa_messages ADD CONSTRAINT company_openwa_messages_status_check CHECK(status IN ('sending','sent','received','failed','unknown','delivered','read'));
ALTER TABLE public.company_openwa_messages ADD COLUMN purge_claim_until timestamptz;
ALTER TABLE public.company_openwa_messages ADD COLUMN context_type text;
ALTER TABLE public.company_openwa_messages ADD COLUMN context_id uuid;
ALTER TABLE public.company_openwa_access ADD COLUMN retention_days integer CHECK(retention_days BETWEEN 30 AND 3650);
CREATE TABLE public.company_openwa_receipts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,session_id uuid NOT NULL,
 provider_msg_id text NOT NULL,event_key text NOT NULL,state text NOT NULL CHECK(state IN ('sent','delivered','read','failed')),
 event_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(session_id,company_id) REFERENCES public.company_openwa_sessions(id,company_id),UNIQUE(session_id,event_key)
);
CREATE INDEX company_openwa_receipt_message_idx ON public.company_openwa_receipts(session_id,provider_msg_id,event_at);
CREATE TABLE public.company_openwa_send_tombstones(
 company_id uuid NOT NULL,request_id uuid NOT NULL,request_fingerprint text NOT NULL,status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(company_id,request_id)
);
CREATE TABLE public.company_openwa_health(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),available boolean,
 checked_at timestamptz NOT NULL DEFAULT now(),latency_ms integer,
 vpn_state text NOT NULL DEFAULT 'unknown' CHECK(vpn_state IN ('unknown','up','down')),
 resources jsonb,errors integer NOT NULL DEFAULT 0
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['company_openwa_receipts','company_openwa_send_tombstones','company_openwa_health'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated',t);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  EXECUTE format('CREATE POLICY service_only ON public.%I TO service_role USING(true) WITH CHECK(true)',t);
 END LOOP;
END $$;
CREATE FUNCTION public.company_openwa_apply_receipts(p_message uuid) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE m public.company_openwa_messages;r text;last_sent timestamptz;last_failed timestamptz;
BEGIN
 SELECT * INTO m FROM public.company_openwa_messages WHERE id=p_message AND direction='outbound' FOR UPDATE;
 IF m.id IS NULL OR m.provider_msg_id IS NULL THEN RETURN; END IF;
 SELECT state INTO r FROM public.company_openwa_receipts WHERE session_id=m.session_id AND provider_msg_id=m.provider_msg_id
  AND state IN('sent','delivered','read') ORDER BY CASE state WHEN 'read' THEN 4 WHEN 'delivered' THEN 3 ELSE 2 END DESC,event_at DESC LIMIT 1;
 IF r IS NULL OR r='sent' THEN
  SELECT max(event_at) FILTER(WHERE state='sent'),max(event_at) FILTER(WHERE state='failed') INTO last_sent,last_failed
   FROM public.company_openwa_receipts WHERE session_id=m.session_id AND provider_msg_id=m.provider_msg_id;
  IF last_failed IS NOT NULL AND (last_sent IS NULL OR last_failed>=last_sent) THEN r='failed'; END IF;
 END IF;
 IF m.status IN('read','delivered') AND r NOT IN('read','delivered') THEN RETURN; END IF;
 IF m.status='read' AND r='delivered' THEN RETURN; END IF;
 IF r IN('sent','delivered','read') AND m.request_id IS NOT NULL AND to_regclass('public.company_openwa_jobs') IS NOT NULL THEN
  EXECUTE 'UPDATE public.company_openwa_jobs SET status=''sent'',finished_at=now(),updated_at=now(),error=NULL WHERE id=$1 AND company_id=$2 AND session_id=$3 AND status=''unknown''' USING m.request_id,m.company_id,m.session_id;
 END IF;
 IF r IS NOT NULL THEN UPDATE public.company_openwa_messages SET status=r,error=CASE WHEN r='failed' THEN 'Il provider ha segnalato un errore di consegna' ELSE NULL END WHERE id=m.id; END IF;
END $$;
CREATE FUNCTION public.company_openwa_record_receipt(p_company uuid,p_session uuid,p_provider text,p_event text,p_state text,p_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE target uuid;
BEGIN
 IF p_state NOT IN('sent','delivered','read','failed') OR length(p_provider)>512 OR length(p_event)>512 THEN RETURN false; END IF;
 INSERT INTO public.company_openwa_receipts(company_id,session_id,provider_msg_id,event_key,state,event_at)
 VALUES(p_company,p_session,p_provider,p_event,p_state,p_at) ON CONFLICT(session_id,event_key) DO NOTHING;
 SELECT id INTO target FROM public.company_openwa_messages WHERE company_id=p_company AND session_id=p_session AND provider_msg_id=p_provider AND direction='outbound';
 IF target IS NOT NULL THEN PERFORM public.company_openwa_apply_receipts(target); END IF;
 RETURN true;
END $$;
-- Retention is disabled until an admin explicitly chooses a period. Content,
-- phone/chat and contact links are deleted; only opaque send idempotency remains.
CREATE TABLE public.company_openwa_retention_policy(
 company_id uuid PRIMARY KEY,retention_days integer CHECK(retention_days BETWEEN 30 AND 3650),
 lease_token uuid,lease_until timestamptz,updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_openwa_retention_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_openwa_retention_policy FROM anon,authenticated;
GRANT ALL ON public.company_openwa_retention_policy TO service_role;
CREATE POLICY service_only ON public.company_openwa_retention_policy TO service_role USING(true) WITH CHECK(true);
INSERT INTO public.company_openwa_retention_policy(company_id,retention_days) SELECT company_id,retention_days FROM public.company_openwa_access;
CREATE FUNCTION public.company_openwa_remember_retention() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO public.company_openwa_retention_policy(company_id,retention_days) VALUES(NEW.company_id,NEW.retention_days)
 ON CONFLICT(company_id) DO UPDATE SET retention_days=excluded.retention_days,updated_at=now();
 RETURN NEW;
END $$;
CREATE TRIGGER company_openwa_remember_retention AFTER INSERT OR UPDATE OF retention_days ON public.company_openwa_access FOR EACH ROW EXECUTE FUNCTION public.company_openwa_remember_retention();
REVOKE ALL ON FUNCTION public.company_openwa_remember_retention() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.company_openwa_retention_acquire(p_company uuid,p_token uuid) RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.company_openwa_access WHERE company_id=p_company) THEN RETURN public.company_openwa_acquire(p_company,p_token); END IF;
 UPDATE public.company_openwa_retention_policy SET lease_token=p_token,lease_until=now()+interval '90 seconds' WHERE company_id=p_company AND(lease_until IS NULL OR lease_until<now());
 RETURN FOUND;
END $$;
CREATE FUNCTION public.company_openwa_retention_renew(p_company uuid,p_token uuid) RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.company_openwa_access WHERE company_id=p_company) THEN RETURN public.company_openwa_renew(p_company,p_token); END IF;
 UPDATE public.company_openwa_retention_policy SET lease_until=now()+interval '90 seconds' WHERE company_id=p_company AND lease_token=p_token AND lease_until>now();
 RETURN FOUND;
END $$;
CREATE FUNCTION public.company_openwa_retention_release(p_company uuid,p_token uuid) RETURNS void LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.company_openwa_release(p_company,p_token);
 UPDATE public.company_openwa_retention_policy SET lease_token=NULL,lease_until=NULL WHERE company_id=p_company AND lease_token=p_token;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_retention_acquire(uuid,uuid),public.company_openwa_retention_renew(uuid,uuid),public.company_openwa_retention_release(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_retention_acquire(uuid,uuid),public.company_openwa_retention_renew(uuid,uuid),public.company_openwa_retention_release(uuid,uuid) TO service_role;
CREATE FUNCTION public.company_openwa_retention_claim(p_limit integer DEFAULT 50) RETURNS jsonb
LANGUAGE sql SET search_path=public,pg_temp AS $$
 WITH candidates AS (
  SELECT m.id FROM public.company_openwa_messages m LEFT JOIN public.company_openwa_access a USING(company_id) LEFT JOIN public.company_openwa_retention_policy p USING(company_id)
  WHERE CASE WHEN a.company_id IS NOT NULL THEN a.retention_days ELSE p.retention_days END IS NOT NULL
   AND m.created_at<now()-make_interval(days=>CASE WHEN a.company_id IS NOT NULL THEN a.retention_days ELSE p.retention_days END)
   AND(CASE WHEN a.company_id IS NOT NULL THEN a.lease_until ELSE p.lease_until END IS NULL OR CASE WHEN a.company_id IS NOT NULL THEN a.lease_until ELSE p.lease_until END<now())
   AND (m.purge_claim_until IS NULL OR m.purge_claim_until<now()) AND m.status<>'sending'
  ORDER BY m.created_at LIMIT greatest(1,least(p_limit,100)) FOR UPDATE OF m SKIP LOCKED
 ),claimed AS (
  UPDATE public.company_openwa_messages SET purge_claim_until=now()+interval '5 minutes'
  WHERE id IN(SELECT id FROM candidates) RETURNING id,company_id,media_path
 ) SELECT coalesce(jsonb_agg(claimed),'[]'::jsonb) FROM claimed;
$$;
-- Policy edits serialize with purge leases; claims are revalidated before storage deletion.
CREATE FUNCTION public.company_openwa_guard_retention_change() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.retention_days IS DISTINCT FROM NEW.retention_days AND OLD.lease_until>now() THEN RAISE EXCEPTION 'retention_busy_retry'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER company_openwa_guard_retention_change BEFORE UPDATE OF retention_days ON public.company_openwa_access FOR EACH ROW EXECUTE FUNCTION public.company_openwa_guard_retention_change();
REVOKE ALL ON FUNCTION public.company_openwa_guard_retention_change() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.company_openwa_retention_validate(p_id uuid,p_company uuid,p_token uuid) RETURNS boolean LANGUAGE sql SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.company_openwa_messages m LEFT JOIN public.company_openwa_access a USING(company_id) LEFT JOIN public.company_openwa_retention_policy p USING(company_id)
 WHERE m.id=p_id AND m.company_id=p_company AND m.purge_claim_until>now()
 AND CASE WHEN a.company_id IS NOT NULL THEN a.retention_days ELSE p.retention_days END IS NOT NULL
 AND m.created_at<now()-make_interval(days=>CASE WHEN a.company_id IS NOT NULL THEN a.retention_days ELSE p.retention_days END)
 AND CASE WHEN a.company_id IS NOT NULL THEN a.lease_token ELSE p.lease_token END=p_token
 AND CASE WHEN a.company_id IS NOT NULL THEN a.lease_until ELSE p.lease_until END>now());
$$;
REVOKE ALL ON FUNCTION public.company_openwa_retention_validate(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_retention_validate(uuid,uuid,uuid) TO service_role;
CREATE FUNCTION public.company_openwa_retention_finish(p_id uuid,p_company uuid,p_token uuid) RETURNS boolean
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE m public.company_openwa_messages;
BEGIN
 IF EXISTS(SELECT 1 FROM public.company_openwa_access WHERE company_id=p_company) THEN
  PERFORM 1 FROM public.company_openwa_access WHERE company_id=p_company AND lease_token=p_token AND lease_until>now() FOR UPDATE;
 ELSE
  PERFORM 1 FROM public.company_openwa_retention_policy WHERE company_id=p_company AND lease_token=p_token AND lease_until>now() FOR UPDATE;
 END IF;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT public.company_openwa_retention_validate(p_id,p_company,p_token) THEN RETURN false; END IF;
 SELECT * INTO m FROM public.company_openwa_messages WHERE id=p_id AND company_id=p_company AND purge_claim_until>now() FOR UPDATE;
 IF m.id IS NULL THEN RETURN false; END IF;
 IF m.request_id IS NOT NULL THEN
  INSERT INTO public.company_openwa_send_tombstones(company_id,request_id,request_fingerprint,status)
  VALUES(m.company_id,m.request_id,coalesce(m.request_fingerprint,''),m.status) ON CONFLICT DO NOTHING;
 END IF;
 DELETE FROM public.company_openwa_receipts WHERE company_id=m.company_id AND session_id=m.session_id AND provider_msg_id=m.provider_msg_id;
 DELETE FROM public.company_openwa_messages WHERE id=m.id;
 RETURN true;
END $$;
CREATE FUNCTION public.company_openwa_monitor(p_company uuid,p_state text,p_from timestamptz,p_to timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE counters jsonb;jobs bigint:=0;names jsonb;health jsonb;
BEGIN
 SELECT jsonb_build_object('processed',count(*),'failed',count(*) FILTER(WHERE m.status='failed'),'unknown',count(*) FILTER(WHERE m.status IN('unknown','sending')))
 INTO counters FROM public.company_openwa_messages m JOIN public.company_openwa_sessions s ON s.id=m.session_id
 WHERE(p_company IS NULL OR m.company_id=p_company) AND(p_state IS NULL OR s.state=p_state)
 AND(p_from IS NULL OR m.created_at>=p_from) AND(p_to IS NULL OR m.created_at<=p_to);
 IF to_regclass('public.company_openwa_jobs') IS NOT NULL THEN
  EXECUTE 'SELECT count(*) FROM public.company_openwa_jobs j JOIN public.company_openwa_sessions s ON s.id=j.session_id AND s.company_id=j.company_id WHERE j.status IN(''queued'',''paused'',''processing'') AND ($1 IS NULL OR j.company_id=$1) AND ($2 IS NULL OR s.state=$2) AND ($3 IS NULL OR j.created_at >= $3) AND ($4 IS NULL OR j.created_at <= $4)' INTO jobs USING p_company,p_state,p_from,p_to;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name)),'[]'::jsonb) INTO names FROM public.companies
 WHERE id IN(SELECT company_id FROM public.company_openwa_access);
 SELECT to_jsonb(h) INTO health FROM public.company_openwa_health h WHERE singleton;
 RETURN jsonb_build_object('companies',names,'counters',counters||jsonb_build_object('queued',jobs),'service',coalesce(health,'{"available":null,"vpn_state":"unknown","resources":null}'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_apply_receipts(uuid),public.company_openwa_record_receipt(uuid,uuid,text,text,text,timestamptz),public.company_openwa_retention_claim(integer),public.company_openwa_retention_finish(uuid,uuid,uuid),public.company_openwa_monitor(uuid,text,timestamptz,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_apply_receipts(uuid),public.company_openwa_record_receipt(uuid,uuid,text,text,text,timestamptz),public.company_openwa_retention_claim(integer),public.company_openwa_retention_finish(uuid,uuid,uuid),public.company_openwa_monitor(uuid,text,timestamptz,timestamptz) TO service_role;
ALTER TABLE public.company_openwa_health ADD COLUMN telemetry_at timestamptz;
ALTER TABLE public.company_openwa_health ADD COLUMN telemetry_errors integer NOT NULL DEFAULT 0;
CREATE INDEX company_openwa_context_history_idx ON public.company_openwa_messages(company_id,context_type,context_id,created_at DESC,id DESC);
CREATE FUNCTION public.company_openwa_context_history(p_company uuid,p_type text,p_id uuid,p_before timestamptz,p_before_id uuid,p_limit integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]'::jsonb) FROM (
  SELECT id,session_id,chat_id,body,direction,status,contact_id,media_path,media_type,created_at FROM public.company_openwa_messages
  WHERE company_id=p_company AND context_type=p_type AND context_id=p_id AND(p_before IS NULL OR(created_at,id)<(p_before,p_before_id))
  ORDER BY created_at DESC,id DESC LIMIT greatest(1,least(p_limit,100))
 ) x;
$$;
REVOKE ALL ON FUNCTION public.company_openwa_context_history(uuid,text,uuid,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_context_history(uuid,text,uuid,timestamptz,uuid,integer) TO service_role;
CREATE FUNCTION public.company_openwa_redact_finished_jobs() RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 IF to_regclass('public.company_openwa_jobs') IS NULL THEN RETURN 0; END IF;
 EXECUTE 'WITH old AS (SELECT j.id FROM public.company_openwa_jobs j JOIN public.company_openwa_retention_policy a USING(company_id) WHERE a.retention_days IS NOT NULL AND j.status IN(''sent'',''failed'',''unknown'',''cancelled'') AND j.finished_at<now()-make_interval(days=>a.retention_days) AND j.body<>''[Eliminato per conservazione]'' LIMIT 100 FOR UPDATE OF j SKIP LOCKED) UPDATE public.company_openwa_jobs SET body=''[Eliminato per conservazione]'',recipient_phone='''',contact_id=''00000000-0000-0000-0000-000000000000'',error=NULL WHERE id IN(SELECT id FROM old)';
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_redact_finished_jobs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_redact_finished_jobs() TO service_role;
CREATE TABLE public.company_openwa_alerts(
 alert_key text PRIMARY KEY,company_id uuid,kind text NOT NULL,message text NOT NULL,
 active boolean NOT NULL DEFAULT true,observed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.company_openwa_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_openwa_alerts FROM anon,authenticated;
GRANT ALL ON public.company_openwa_alerts TO service_role;
CREATE POLICY service_only ON public.company_openwa_alerts TO service_role USING(true) WITH CHECK(true);
CREATE FUNCTION public.company_openwa_evaluate_alerts() RETURNS integer LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE n integer;
BEGIN
 UPDATE public.company_openwa_alerts SET active=false;
 INSERT INTO public.company_openwa_alerts(alert_key,kind,message,active)
 SELECT 'gateway-unavailable','gateway','Il servizio WhatsApp Locale non è raggiungibile',true FROM public.company_openwa_health
 WHERE singleton AND available IS FALSE AND checked_at>now()-interval '5 minutes'
 ON CONFLICT(alert_key) DO UPDATE SET active=true,observed_at=now();
 INSERT INTO public.company_openwa_alerts(alert_key,company_id,kind,message,active)
 SELECT 'session-'||s.id,s.company_id,'session','Sessione WhatsApp da verificare: '||s.state,true
 FROM public.company_openwa_sessions s JOIN public.company_openwa_access a USING(company_id)
 WHERE a.enabled AND NOT a.suspended AND s.revoked_at IS NULL AND (s.state IN('error','banned') OR(s.state='disconnected' AND s.last_connected_at IS NOT NULL))
 ON CONFLICT(alert_key) DO UPDATE SET active=true,message=excluded.message,observed_at=now();
 SELECT count(*) INTO n FROM public.company_openwa_alerts WHERE active;RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_evaluate_alerts() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_evaluate_alerts() TO service_role;
