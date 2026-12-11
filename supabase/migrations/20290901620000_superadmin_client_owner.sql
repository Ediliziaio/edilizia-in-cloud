BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
CREATE TABLE IF NOT EXISTS public.admin_client_owners (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
 owner_id uuid,
 revision integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid
);
ALTER TABLE public.admin_client_owners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_client_owners FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_client_owners TO authenticated;
DROP POLICY IF EXISTS admin_client_owners_read ON public.admin_client_owners;
CREATE POLICY admin_client_owners_read ON public.admin_client_owners FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'super_admin'::public.app_role));
CREATE TABLE IF NOT EXISTS public.admin_client_owner_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 company_id uuid NOT NULL,
 old_owner_id uuid,
 new_owner_id uuid,
 actor_id uuid NOT NULL,
 revision integer NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_client_owner_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_client_owner_audit FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.admin_client_owner_save(p_company_id uuid,p_owner_id uuid,p_revision integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '3s' AS $$
DECLARE previous public.admin_client_owners; next_revision integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'super_admin'::public.app_role) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision<0 THEN RAISE EXCEPTION 'Revisione non valida'; END IF;
 PERFORM 1 FROM public.companies WHERE id=p_company_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cliente non disponibile'; END IF;
 IF NOT public.has_role(auth.uid(),'super_admin'::public.app_role) THEN RAISE EXCEPTION 'Accesso revocato' USING ERRCODE='42501'; END IF;
 IF p_owner_id IS NOT NULL AND NOT public.has_role(p_owner_id,'super_admin'::public.app_role) THEN RAISE EXCEPTION 'Responsabile non appartenente al team'; END IF;
 SELECT * INTO previous FROM public.admin_client_owners WHERE company_id=p_company_id FOR UPDATE;
 IF coalesce(previous.revision,0)<>p_revision THEN RAISE EXCEPTION 'Responsabile modificato da un altro operatore: ricarica' USING ERRCODE='40001'; END IF;
 IF previous.company_id IS NOT NULL AND previous.owner_id IS NOT DISTINCT FROM p_owner_id THEN RETURN previous.revision; END IF;
 IF previous.company_id IS NULL AND p_owner_id IS NULL THEN RETURN 0; END IF;
 next_revision:=p_revision+1;
 INSERT INTO public.admin_client_owners(company_id,owner_id,revision,updated_by) VALUES(p_company_id,p_owner_id,next_revision,auth.uid())
 ON CONFLICT(company_id) DO UPDATE SET owner_id=excluded.owner_id,revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now();
 INSERT INTO public.admin_client_owner_audit(company_id,old_owner_id,new_owner_id,actor_id,revision) VALUES(p_company_id,previous.owner_id,p_owner_id,auth.uid(),next_revision);
 RETURN next_revision;
END $$;
REVOKE ALL ON FUNCTION public.admin_client_owner_save(uuid,uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_client_owner_save(uuid,uuid,integer) TO authenticated;
COMMIT;
