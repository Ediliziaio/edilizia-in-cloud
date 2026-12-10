-- Real engine dependencies restricted to isolated test fixtures.
ALTER TABLE companies ADD status text DEFAULT 'active';
CREATE TABLE company_openwa_access(company_id uuid PRIMARY KEY,enabled boolean DEFAULT true,suspended boolean DEFAULT false);
CREATE TABLE company_openwa_sessions(id uuid PRIMARY KEY,company_id uuid,revoked_at timestamptz,revocation_pending boolean DEFAULT false);
CREATE TABLE company_openwa_queue_media(id uuid PRIMARY KEY,company_id uuid,session_id uuid,expires_at timestamptz,deleting_at timestamptz);
CREATE TABLE company_openwa_suppressions(company_id uuid,recipient_phone text);
ALTER TABLE company_openwa_jobs ADD session_id uuid,ADD source_key text,ADD fingerprint text,ADD window_start time,ADD window_end time,ADD timezone text,ADD enrollment_id uuid,ADD available_at timestamptz,ADD claim_token uuid,ADD claimed_until timestamptz,ADD error text,ADD finished_at timestamptz;
ALTER TABLE company_openwa_jobs ALTER status SET DEFAULT 'queued';
CREATE UNIQUE INDEX fixture_openwa_source ON company_openwa_jobs(company_id,source_key);
CREATE FUNCTION public.company_openwa_is_suppressed(p_company uuid,p_phone text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.company_openwa_suppressions WHERE company_id=p_company AND recipient_phone=p_phone);
$$;
CREATE FUNCTION public.company_openwa_enqueue_job(p_company uuid,p_session uuid,p_contact uuid,p_actor uuid,p_source text,p_fingerprint text,p_purpose text,p_body text,p_start time,p_end time,p_timezone text,p_flow uuid,p_enrollment uuid,p_queue uuid,p_media uuid DEFAULT NULL)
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
 IF p_media IS NOT NULL THEN PERFORM 1 FROM company_openwa_queue_media WHERE id=p_media FOR UPDATE; END IF;
 IF p_media IS NOT NULL AND NOT EXISTS(SELECT 1 FROM company_openwa_queue_media WHERE id=p_media AND company_id=p_company AND session_id=p_session AND expires_at>now() AND deleting_at IS NULL) THEN RAISE EXCEPTION 'media_unavailable'; END IF;
 INSERT INTO public.company_openwa_jobs(company_id,session_id,contact_id,recipient_phone,actor_id,source_key,fingerprint,purpose,body,media_id,window_start,window_end,timezone,flow_id,enrollment_id,source_queue_id)
 VALUES(p_company,p_session,p_contact,regexp_replace(c.phone,'[^0-9]','','g'),p_actor,p_source,p_fingerprint,p_purpose,p_body,p_media,p_start,p_end,p_timezone,p_flow,p_enrollment,p_queue)
 ON CONFLICT(company_id,source_key) DO NOTHING RETURNING * INTO inserted;
 IF NOT FOUND THEN
  SELECT * INTO previous FROM public.company_openwa_jobs WHERE company_id=p_company AND source_key=p_source;
  IF previous.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'idempotency_conflict'; END IF;
  RETURN jsonb_build_object('id',previous.id,'status',previous.status,'duplicate',true);
 END IF;
 RETURN jsonb_build_object('id',inserted.id,'status',inserted.status,'duplicate',false);
END $$;


REVOKE ALL ON FUNCTION public.company_openwa_enqueue_job(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_enqueue_job(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,uuid,uuid,uuid,uuid) TO service_role;
