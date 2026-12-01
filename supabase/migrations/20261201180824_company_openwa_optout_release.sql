-- A new signed STOP invalidates any stale administrator confirmation.
CREATE SEQUENCE public.company_openwa_suppression_version_seq AS bigint MINVALUE 1 MAXVALUE 9007199254740991;
REVOKE ALL ON SEQUENCE public.company_openwa_suppression_version_seq FROM PUBLIC,anon,authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.company_openwa_suppression_version_seq TO service_role;
ALTER TABLE public.company_openwa_suppressions ADD COLUMN version bigint NOT NULL DEFAULT nextval('public.company_openwa_suppression_version_seq') CHECK(version>0);
ALTER SEQUENCE public.company_openwa_suppression_version_seq OWNED BY public.company_openwa_suppressions.version;
CREATE OR REPLACE FUNCTION public.company_openwa_record_stop(p_company uuid,p_session uuid,p_phone text,p_reason text,p_provider_msg text)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF p_phone IS NULL OR p_phone !~ '^[0-9]{7,15}$' OR p_reason NOT IN ('STOP','UNSUBSCRIBE','DISISCRIVIMI','BASTA') THEN RAISE EXCEPTION 'invalid_suppression'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_openwa_sessions WHERE id=p_session AND company_id=p_company AND revoked_at IS NULL AND NOT revocation_pending AND identity_verified) THEN RAISE EXCEPTION 'session_not_owned'; END IF;
 INSERT INTO public.company_openwa_suppressions(company_id,recipient_phone,reason,source_session_id,provider_msg_id)
 VALUES(p_company,p_phone,p_reason,p_session,left(p_provider_msg,500))
 ON CONFLICT(company_id,recipient_phone) DO UPDATE SET reason=excluded.reason,source_session_id=excluded.source_session_id,provider_msg_id=excluded.provider_msg_id,version=nextval('public.company_openwa_suppression_version_seq');
 -- Keep the first opt-out time. Replayed events cannot reset the original date.
 UPDATE public.marketing_contacts SET optout_whatsapp=true
 WHERE company_id=p_company AND regexp_replace(phone,'[^0-9]','','g')=p_phone;
 -- Never touch an already in-flight request: it cannot be recalled remotely.
 UPDATE public.company_openwa_jobs SET status='cancelled',error='Opposizione ricevuta dal destinatario',finished_at=now(),updated_at=now()
 WHERE company_id=p_company AND recipient_phone=p_phone AND status IN ('queued','paused');
 RETURN true;
END $$;

-- Only the authenticated Super Admin handler exposes this service-only operation.
-- New permission to contact must be documented. Jobs stay cancelled and marketing
-- consent is never granted by clearing a WhatsApp opposition.
CREATE FUNCTION public.company_openwa_release_suppression(p_company uuid,p_phone text,p_version bigint,p_actor uuid,p_reference text)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE current_version bigint; changed integer;
BEGIN
 IF p_actor IS NULL OR p_phone IS NULL OR p_phone !~ '^[0-9]{7,15}$' OR p_version IS NULL OR p_version<1 OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 10 AND 500 THEN RAISE EXCEPTION 'invalid_release'; END IF;
 SELECT version INTO current_version FROM public.company_openwa_suppressions WHERE company_id=p_company AND recipient_phone=p_phone FOR UPDATE;
 IF current_version IS NULL OR current_version<>p_version THEN RETURN false; END IF;
 DELETE FROM public.company_openwa_suppressions WHERE company_id=p_company AND recipient_phone=p_phone;
 UPDATE public.marketing_contacts SET optout_whatsapp=false WHERE company_id=p_company AND regexp_replace(phone,'[^0-9]','','g')=p_phone;
 GET DIAGNOSTICS changed=ROW_COUNT;
 INSERT INTO public.company_openwa_audit(company_id,actor_id,action,details)
 VALUES(p_company,p_actor,'suppression_released',jsonb_build_object('phone',p_phone,'reference',btrim(p_reference),'version',p_version,'contacts_updated',changed));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_release_suppression(uuid,text,bigint,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_release_suppression(uuid,text,bigint,uuid,text) TO service_role;
