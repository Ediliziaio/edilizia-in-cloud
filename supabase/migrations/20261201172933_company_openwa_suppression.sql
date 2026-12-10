-- A signed STOP must survive contact deletion, missing CRM matches and queue retries.
CREATE TABLE public.company_openwa_suppressions (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 recipient_phone text NOT NULL CHECK(recipient_phone ~ '^[0-9]{7,15}$'),
 reason text NOT NULL CHECK(reason IN ('STOP','UNSUBSCRIBE','DISISCRIVIMI','BASTA')),
 source_session_id uuid,
 provider_msg_id text,
 suppressed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,recipient_phone),
 FOREIGN KEY(source_session_id,company_id) REFERENCES public.company_openwa_sessions(id,company_id)
);
ALTER TABLE public.company_openwa_suppressions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_openwa_suppressions FROM anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.company_openwa_suppressions TO service_role;
CREATE POLICY company_openwa_suppressions_service ON public.company_openwa_suppressions TO service_role USING(true) WITH CHECK(true);

CREATE FUNCTION public.company_openwa_record_stop(p_company uuid,p_session uuid,p_phone text,p_reason text,p_provider_msg text)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF p_phone IS NULL OR p_phone !~ '^[0-9]{7,15}$' OR p_reason NOT IN ('STOP','UNSUBSCRIBE','DISISCRIVIMI','BASTA') THEN RAISE EXCEPTION 'invalid_suppression'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_openwa_sessions WHERE id=p_session AND company_id=p_company AND revoked_at IS NULL AND NOT revocation_pending AND identity_verified) THEN RAISE EXCEPTION 'session_not_owned'; END IF;
 INSERT INTO public.company_openwa_suppressions(company_id,recipient_phone,reason,source_session_id,provider_msg_id)
 VALUES(p_company,p_phone,p_reason,p_session,left(p_provider_msg,500))
 ON CONFLICT(company_id,recipient_phone) DO UPDATE SET reason=excluded.reason,source_session_id=excluded.source_session_id,provider_msg_id=excluded.provider_msg_id;
 -- Keep the first opt-out time. Replayed events cannot reset the original date.
 UPDATE public.marketing_contacts SET optout_whatsapp=true
 WHERE company_id=p_company AND regexp_replace(phone,'[^0-9]','','g')=p_phone;
 -- Never touch an already in-flight request: it cannot be recalled remotely.
 UPDATE public.company_openwa_jobs SET status='cancelled',error='Opposizione ricevuta dal destinatario',finished_at=now(),updated_at=now()
 WHERE company_id=p_company AND recipient_phone=p_phone AND status IN ('queued','paused');
 RETURN true;
END $$;
CREATE FUNCTION public.company_openwa_is_suppressed(p_company uuid,p_phone text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.company_openwa_suppressions WHERE company_id=p_company AND recipient_phone=p_phone);
$$;
REVOKE ALL ON FUNCTION public.company_openwa_record_stop(uuid,uuid,text,text,text),public.company_openwa_is_suppressed(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_record_stop(uuid,uuid,text,text,text),public.company_openwa_is_suppressed(uuid,text) TO service_role;
