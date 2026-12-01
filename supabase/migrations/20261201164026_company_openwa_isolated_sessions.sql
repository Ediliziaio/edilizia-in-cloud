-- Company channel deliberately separated from platform outreach tables/RPCs.
-- No existing session, setting, Meta integration or conversation is modified.
CREATE TABLE public.company_openwa_capacity (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  max_sessions integer NOT NULL DEFAULT 0 CHECK (max_sessions BETWEEN 0 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.company_openwa_capacity(singleton) VALUES (true);
CREATE TABLE public.company_openwa_access (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  suspended boolean NOT NULL DEFAULT false,
  preferred_provider text NOT NULL DEFAULT 'meta' CHECK (preferred_provider IN ('meta','openwa')),
  max_sessions integer NOT NULL DEFAULT 1 CHECK (max_sessions BETWEEN 1 AND 10),
  daily_limit integer NOT NULL DEFAULT 50 CHECK (daily_limit BETWEEN 0 AND 500),
  min_gap_seconds integer NOT NULL DEFAULT 5 CHECK (min_gap_seconds BETWEEN 5 AND 3600),
  lease_token uuid,
  lease_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE TABLE public.company_openwa_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL, -- retains history after company deletion; access row is the operational gate
  provider text NOT NULL DEFAULT 'openwa' CHECK (provider = 'openwa'),
  provider_session_id text UNIQUE,
  state text NOT NULL DEFAULT 'creating' CHECK (state IN ('creating','connecting','connected','disconnected','banned','error','revoked')),
  phone text,
  profile_name text,
  last_connected_at timestamptz,
  last_seen_at timestamptz,
  last_provider_event_at timestamptz,
  next_check_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revocation_pending boolean NOT NULL DEFAULT false,
  UNIQUE (id, company_id)
);
CREATE UNIQUE INDEX company_openwa_phone_uidx ON public.company_openwa_sessions (regexp_replace(phone, '[^0-9]', '', 'g'))
  WHERE phone IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX company_openwa_sessions_company_idx ON public.company_openwa_sessions(company_id) WHERE revoked_at IS NULL;
CREATE INDEX company_openwa_next_check_idx ON public.company_openwa_sessions(next_check_at) WHERE revoked_at IS NULL;
CREATE TABLE public.company_openwa_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  session_id uuid NOT NULL,
  provider text NOT NULL DEFAULT 'openwa' CHECK (provider = 'openwa'),
  provider_msg_id text,
  request_id uuid,
  request_fingerprint text,
  contact_id uuid,
  chat_id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  body text,
  media_path text,
  media_type text,
  status text NOT NULL CHECK (status IN ('sending','sent','received','failed','unknown')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(session_id,company_id) REFERENCES public.company_openwa_sessions(id,company_id),
  UNIQUE(company_id,request_id)
);
CREATE UNIQUE INDEX company_openwa_event_uidx ON public.company_openwa_messages(session_id,provider_msg_id,direction) WHERE provider_msg_id IS NOT NULL;
CREATE INDEX company_openwa_messages_contact_idx ON public.company_openwa_messages(company_id,contact_id,created_at DESC);
CREATE TABLE public.company_openwa_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  actor_id uuid,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Only the authenticated backend exposes scoped DTOs. No browser writes or
-- direct reads: even platform marketing staff cannot see company conversations.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['company_openwa_capacity','company_openwa_access','company_openwa_sessions','company_openwa_messages','company_openwa_audit'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
    EXECUTE format('CREATE POLICY service_only ON public.%I TO service_role USING (true) WITH CHECK (true)',t);
  END LOOP;
END $$;

-- A durable, bounded lease serializes requests from two users/tabs. A crashed
-- worker releases itself after 90s; release requires the same unguessable token.
CREATE FUNCTION public.company_openwa_acquire(p_company uuid,p_token uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.company_openwa_access SET lease_token=p_token,lease_until=now()+interval '90 seconds'
  WHERE company_id=p_company AND (lease_until IS NULL OR lease_until<now());
  RETURN FOUND;
END $$;
CREATE FUNCTION public.company_openwa_release(p_company uuid,p_token uuid)
RETURNS void LANGUAGE sql SET search_path = public, pg_temp AS $$
  UPDATE public.company_openwa_access SET lease_token=NULL,lease_until=NULL
  WHERE company_id=p_company AND lease_token=p_token;
$$;
-- The singleton row serializes reservations across ALL companies, including
-- different workers. Reservations count before contacting the remote gateway.
CREATE FUNCTION public.company_openwa_reserve(p_company uuid,p_user uuid,p_token uuid)
RETURNS public.company_openwa_sessions LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE cap integer; allowed public.company_openwa_access; s public.company_openwa_sessions;
BEGIN
  SELECT max_sessions INTO cap FROM public.company_openwa_capacity WHERE singleton FOR UPDATE;
  SELECT * INTO allowed FROM public.company_openwa_access WHERE company_id=p_company FOR UPDATE;
  IF allowed.company_id IS NULL OR NOT allowed.enabled OR allowed.suspended
     OR allowed.lease_token IS DISTINCT FROM p_token OR allowed.lease_until<now() THEN
    RAISE EXCEPTION 'channel_unavailable';
  END IF;
  IF cap IS NULL OR cap <= 0 OR (SELECT count(*) FROM public.company_openwa_sessions WHERE revoked_at IS NULL)>=cap THEN
    RAISE EXCEPTION 'capacity_exhausted';
  END IF;
  IF (SELECT count(*) FROM public.company_openwa_sessions WHERE company_id=p_company AND revoked_at IS NULL)>=allowed.max_sessions THEN
    RAISE EXCEPTION 'company_capacity_exhausted';
  END IF;
  INSERT INTO public.company_openwa_sessions(company_id,created_by) VALUES(p_company,p_user) RETURNING * INTO s;
  RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_acquire(uuid,uuid),public.company_openwa_release(uuid,uuid),public.company_openwa_reserve(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_acquire(uuid,uuid),public.company_openwa_release(uuid,uuid),public.company_openwa_reserve(uuid,uuid,uuid) TO service_role;

INSERT INTO storage.buckets(id,name,public) VALUES('company-openwa-media','company-openwa-media',false) ON CONFLICT(id) DO NOTHING;
-- No authenticated policy: short-lived downloads are issued only by the backend
-- after company membership + conversation permission + message ownership checks.
CREATE POLICY company_openwa_media_service ON storage.objects TO service_role
USING(bucket_id='company-openwa-media') WITH CHECK(bucket_id='company-openwa-media');

-- Deleting a company must neither erase conversations nor reactivate a remote
-- session. A cleanup worker retries the remote stop/revoke using this marker.
CREATE FUNCTION public.company_openwa_company_deleted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.company_openwa_sessions SET state='disconnected',revocation_pending=true
  WHERE company_id=OLD.id AND revoked_at IS NULL;
  RETURN OLD;
END $$;
CREATE TRIGGER company_openwa_before_company_delete BEFORE DELETE ON public.companies
FOR EACH ROW EXECUTE FUNCTION public.company_openwa_company_deleted();
REVOKE ALL ON FUNCTION public.company_openwa_company_deleted() FROM PUBLIC,anon,authenticated;

-- Atomically ignore late status events, including callbacks arriving in parallel.
CREATE FUNCTION public.company_openwa_status_event(p_session uuid,p_state text,p_phone text,p_event_at timestamptz,p_profile text)
RETURNS boolean LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF p_state NOT IN ('connecting','connected','disconnected','banned','error') THEN RETURN false; END IF;
  UPDATE public.company_openwa_sessions SET
    state=p_state,phone=coalesce(p_phone,phone),profile_name=coalesce(p_profile,profile_name),
    last_connected_at=CASE WHEN p_state='connected' AND state<>'connected' THEN p_event_at ELSE last_connected_at END,
    last_seen_at=now(),last_provider_event_at=p_event_at
  WHERE id=p_session AND revoked_at IS NULL AND NOT revocation_pending
    AND (last_provider_event_at IS NULL OR last_provider_event_at<=p_event_at);
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_status_event(uuid,text,text,timestamptz,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_status_event(uuid,text,text,timestamptz,text) TO service_role;

-- Canonical comparison also catches formatted opt-out numbers (spaces, dots,
-- parentheses); an ILIKE on contiguous trailing digits can miss them.
CREATE FUNCTION public.company_openwa_contacts(p_company uuid,p_phone text)
RETURNS TABLE(id uuid,phone text,optout_whatsapp boolean)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT c.id,c.phone,c.optout_whatsapp FROM public.marketing_contacts c
  WHERE c.company_id=p_company AND regexp_replace(c.phone,'[^0-9]','','g')=p_phone;
$$;
REVOKE ALL ON FUNCTION public.company_openwa_contacts(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_contacts(uuid,text) TO service_role;
