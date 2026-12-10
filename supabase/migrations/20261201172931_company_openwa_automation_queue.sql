-- Persistent automated company sends. Never references the platform number pool.
CREATE TABLE public.company_openwa_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,
 session_id uuid NOT NULL,
 contact_id uuid NOT NULL,
 recipient_phone text NOT NULL,
 actor_id uuid NOT NULL,
 provider text NOT NULL DEFAULT 'openwa' CHECK(provider='openwa'),
 source_key text NOT NULL CHECK(length(source_key) BETWEEN 1 AND 255),
 fingerprint text NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('transactional','marketing')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4096),
 window_start time NOT NULL DEFAULT '08:00',
 window_end time NOT NULL DEFAULT '20:00',
 timezone text NOT NULL DEFAULT 'Europe/Rome' CHECK(timezone IN ('Europe/Rome','UTC')),
 flow_id uuid,
 enrollment_id uuid,
 source_queue_id uuid,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','paused','processing','sent','failed','unknown','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 max_attempts integer NOT NULL DEFAULT 3 CHECK(max_attempts BETWEEN 1 AND 5),
 available_at timestamptz NOT NULL DEFAULT now(),
 claim_token uuid,
 claimed_until timestamptz,
 error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 UNIQUE(company_id,source_key),
 FOREIGN KEY(session_id,company_id) REFERENCES public.company_openwa_sessions(id,company_id),
 CHECK(window_start<>window_end),
 CHECK(enrollment_id IS NULL OR flow_id IS NOT NULL)
);
CREATE INDEX company_openwa_jobs_expired_claims ON public.company_openwa_jobs(claimed_until) WHERE status='processing';
CREATE INDEX company_openwa_jobs_due ON public.company_openwa_jobs(available_at,id) WHERE status IN ('queued','paused');
CREATE INDEX company_openwa_jobs_company ON public.company_openwa_jobs(company_id,created_at DESC);
ALTER TABLE public.company_openwa_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_openwa_jobs FROM anon,authenticated;
GRANT ALL ON public.company_openwa_jobs TO service_role;
CREATE POLICY company_openwa_jobs_service ON public.company_openwa_jobs TO service_role USING(true) WITH CHECK(true);

CREATE FUNCTION public.company_openwa_enqueue_job(p_company uuid,p_session uuid,p_contact uuid,p_actor uuid,p_source text,p_fingerprint text,p_purpose text,p_body text,p_start time,p_end time,p_timezone text,p_flow uuid,p_enrollment uuid,p_queue uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE previous public.company_openwa_jobs; inserted public.company_openwa_jobs; c public.marketing_contacts;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_openwa_access a JOIN public.companies co ON co.id=a.company_id WHERE a.company_id=p_company AND a.enabled AND NOT a.suspended AND co.status IN ('active','trial','free')) THEN RAISE EXCEPTION 'channel_unavailable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_openwa_sessions WHERE id=p_session AND company_id=p_company AND revoked_at IS NULL AND NOT revocation_pending) THEN RAISE EXCEPTION 'session_unavailable'; END IF;
 SELECT * INTO c FROM public.marketing_contacts WHERE id=p_contact AND company_id=p_company;
 IF NOT FOUND OR c.optout_whatsapp IS TRUE OR (to_jsonb(c)->>'opt_out')::boolean IS TRUE OR to_jsonb(c)->>'deleted_at' IS NOT NULL THEN RAISE EXCEPTION 'contact_unavailable'; END IF;
 IF p_purpose='marketing' AND (to_jsonb(c)->>'marketing_consent')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'marketing_consent_required'; END IF;
 -- Suppression migration is mandatory before exposing company senders.
 IF public.company_openwa_is_suppressed(p_company,regexp_replace(c.phone,'[^0-9]','','g')) THEN RAISE EXCEPTION 'recipient_suppressed'; END IF;
 SELECT * INTO previous FROM public.company_openwa_jobs WHERE company_id=p_company AND source_key=p_source;
 IF FOUND THEN
  IF previous.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  RETURN jsonb_build_object('id',previous.id,'status',previous.status,'duplicate',true);
 END IF;
 INSERT INTO public.company_openwa_jobs(company_id,session_id,contact_id,recipient_phone,actor_id,source_key,fingerprint,purpose,body,window_start,window_end,timezone,flow_id,enrollment_id,source_queue_id)
 VALUES(p_company,p_session,p_contact,regexp_replace(c.phone,'[^0-9]','','g'),p_actor,p_source,p_fingerprint,p_purpose,p_body,p_start,p_end,p_timezone,p_flow,p_enrollment,p_queue)
 ON CONFLICT(company_id,source_key) DO NOTHING RETURNING * INTO inserted;
 IF NOT FOUND THEN
  SELECT * INTO previous FROM public.company_openwa_jobs WHERE company_id=p_company AND source_key=p_source;
  IF previous.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  RETURN jsonb_build_object('id',previous.id,'status',previous.status,'duplicate',true);
 END IF;
 RETURN jsonb_build_object('id',inserted.id,'status',inserted.status,'duplicate',false);
END $$;

CREATE FUNCTION public.company_openwa_claim_jobs(p_token uuid,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE jobs jsonb;
BEGIN
 -- An expired worker may have contacted WhatsApp: never silently resend it.
 UPDATE public.company_openwa_jobs SET status='unknown',error='Worker interrotto: esito da verificare',finished_at=now(),updated_at=now(),claim_token=NULL,claimed_until=NULL
 WHERE id IN (SELECT id FROM public.company_openwa_jobs WHERE status='processing' AND claimed_until<now() ORDER BY claimed_until,id FOR UPDATE SKIP LOCKED LIMIT 100);
 WITH due AS (
  SELECT id FROM public.company_openwa_jobs WHERE status IN ('queued','paused') AND available_at<=now() ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(p_limit,5))
 ), claimed AS (
  UPDATE public.company_openwa_jobs j SET status='processing',claim_token=p_token,claimed_until=now()+interval '3 minutes',updated_at=now()
  FROM due WHERE j.id=due.id RETURNING j.*
 ) SELECT coalesce(jsonb_agg(claimed),'[]'::jsonb) INTO jobs FROM claimed;
 RETURN jobs;
END $$;
CREATE FUNCTION public.company_openwa_attempt_job(p_id uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE public.company_openwa_jobs SET attempts=attempts+1,claimed_until=now()+interval '3 minutes',updated_at=now()
 WHERE id=p_id AND status='processing' AND claim_token=p_token AND claimed_until>now() AND attempts<max_attempts;
 RETURN FOUND;
END $$;
CREATE FUNCTION public.company_openwa_finish_job(p_id uuid,p_token uuid,p_status text,p_error text,p_available timestamptz,p_restore_attempt boolean)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF p_status NOT IN ('paused','sent','failed','unknown','cancelled') THEN RAISE EXCEPTION 'invalid_status'; END IF;
 UPDATE public.company_openwa_jobs SET status=p_status,error=left(p_error,300),available_at=coalesce(p_available,available_at),claim_token=NULL,claimed_until=NULL,updated_at=now(),
  attempts=greatest(0,attempts-CASE WHEN p_restore_attempt THEN 1 ELSE 0 END),finished_at=CASE WHEN p_status='paused' THEN NULL ELSE now() END
 WHERE id=p_id AND status='processing' AND claim_token=p_token AND claimed_until>now();
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_enqueue_job(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,uuid,uuid,uuid),public.company_openwa_claim_jobs(uuid,integer),public.company_openwa_attempt_job(uuid,uuid),public.company_openwa_finish_job(uuid,uuid,text,text,timestamptz,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_enqueue_job(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,uuid,uuid,uuid),public.company_openwa_claim_jobs(uuid,integer),public.company_openwa_attempt_job(uuid,uuid),public.company_openwa_finish_job(uuid,uuid,text,text,timestamptz,boolean) TO service_role;
