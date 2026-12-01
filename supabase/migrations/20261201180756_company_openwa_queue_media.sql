-- Immutable server-validated automation assets; no browser Storage access.
CREATE TABLE public.company_openwa_queue_media (
 id uuid PRIMARY KEY,
 company_id uuid NOT NULL,
 session_id uuid NOT NULL,
 created_by uuid NOT NULL,
 path text NOT NULL UNIQUE,
 mime_type text NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
 size integer NOT NULL CHECK(size BETWEEN 1 AND 8000000),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '90 days',
 deleting_at timestamptz,
 purged_at timestamptz,
 UNIQUE(id,company_id,session_id),
 FOREIGN KEY(session_id,company_id) REFERENCES public.company_openwa_sessions(id,company_id),
 CHECK(path=company_id::text||'/'||session_id::text||'/queue/'||id::text||CASE mime_type WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' WHEN 'image/webp' THEN '.webp' ELSE '.pdf' END)
);
ALTER TABLE public.company_openwa_queue_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_openwa_queue_media FROM anon,authenticated;
GRANT ALL ON public.company_openwa_queue_media TO service_role;
CREATE POLICY company_openwa_queue_media_service ON public.company_openwa_queue_media TO service_role USING(true) WITH CHECK(true);
ALTER TABLE public.company_openwa_jobs ADD COLUMN media_id uuid;
ALTER TABLE public.company_openwa_jobs ADD CONSTRAINT company_openwa_jobs_media_scope FOREIGN KEY(media_id,company_id,session_id) REFERENCES public.company_openwa_queue_media(id,company_id,session_id);
ALTER TABLE public.company_openwa_jobs DROP CONSTRAINT company_openwa_jobs_body_check;
ALTER TABLE public.company_openwa_jobs ADD CONSTRAINT company_openwa_jobs_content_check CHECK((media_id IS NULL AND length(body) BETWEEN 1 AND 4096) OR (media_id IS NOT NULL AND length(body)<=1024));
DROP FUNCTION public.company_openwa_enqueue_job(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,uuid,uuid,uuid);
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
CREATE FUNCTION public.company_openwa_queue_media_claim_cleanup(p_limit integer DEFAULT 25) RETURNS jsonb LANGUAGE sql SET search_path=public,pg_temp AS $$
 WITH candidates AS (
 SELECT m.id FROM company_openwa_queue_media m LEFT JOIN company_openwa_retention_policy p USING(company_id) WHERE (m.expires_at<now() OR (p.retention_days IS NOT NULL AND m.created_at<now()-make_interval(days=>p.retention_days))) AND m.purged_at IS NULL AND (m.deleting_at IS NULL OR m.deleting_at<now()-interval '3 minutes')
 AND NOT EXISTS(SELECT 1 FROM company_openwa_jobs j WHERE j.media_id=m.id AND j.status IN ('queued','paused','processing'))
 ORDER BY m.expires_at,m.id FOR UPDATE OF m SKIP LOCKED LIMIT greatest(1,least(p_limit,25))
 ), locked AS (UPDATE company_openwa_queue_media m SET deleting_at=now() FROM candidates c WHERE m.id=c.id RETURNING m.*)
 SELECT coalesce(jsonb_agg(locked),'[]'::jsonb) FROM locked;
$$;
-- Keep immutable metadata/FK for audit and idempotency after object purge.
REVOKE ALL ON FUNCTION public.company_openwa_queue_media_claim_cleanup(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_queue_media_claim_cleanup(integer) TO service_role;
-- A claim is only a candidate: revalidate current policy and active references
-- under the same company lease used by sends and message retention.
CREATE FUNCTION public.company_openwa_queue_media_validate_cleanup(p_id uuid,p_company uuid,p_token uuid,p_claim timestamptz) RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE valid boolean;
BEGIN
 SELECT EXISTS(SELECT 1 FROM company_openwa_queue_media m LEFT JOIN company_openwa_access a USING(company_id) LEFT JOIN company_openwa_retention_policy p USING(company_id)
 WHERE m.id=p_id AND m.company_id=p_company AND m.deleting_at=p_claim AND m.purged_at IS NULL
 AND m.deleting_at>now()-interval '3 minutes'
 AND (m.expires_at<now() OR (CASE WHEN a.company_id IS NOT NULL THEN a.retention_days ELSE p.retention_days END IS NOT NULL AND m.created_at<now()-make_interval(days=>CASE WHEN a.company_id IS NOT NULL THEN a.retention_days ELSE p.retention_days END)))
 AND NOT EXISTS(SELECT 1 FROM company_openwa_jobs j WHERE j.media_id=m.id AND j.status IN ('queued','paused','processing'))
 AND CASE WHEN a.company_id IS NOT NULL THEN a.lease_token ELSE p.lease_token END=p_token
 AND CASE WHEN a.company_id IS NOT NULL THEN a.lease_until ELSE p.lease_until END>now()) INTO valid;
 IF NOT valid THEN UPDATE company_openwa_queue_media SET deleting_at=NULL WHERE id=p_id AND company_id=p_company AND deleting_at=p_claim AND purged_at IS NULL; END IF;
 RETURN valid;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_queue_media_validate_cleanup(uuid,uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_queue_media_validate_cleanup(uuid,uuid,uuid,timestamptz) TO service_role;
