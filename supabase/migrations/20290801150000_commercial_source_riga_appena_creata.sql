SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.commercial_source_riga_non_nello_snapshot(p_type text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
DECLARE tab text; esiste boolean;
BEGIN
  IF p_id IS NULL THEN RETURN false; END IF;
  tab := private.commercial_storage_source_table(p_type);
  IF tab IS NULL OR to_regclass('public.'||tab) IS NULL THEN RETURN false; END IF;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I x WHERE x.id=$1)', tab) INTO esiste USING p_id;
  RETURN NOT esiste;
END $fn$;

REVOKE ALL ON FUNCTION private.commercial_source_riga_non_nello_snapshot(text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commercial_source_riga_non_nello_snapshot(text,uuid) TO authenticated, service_role;

DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts'] LOOP
    IF to_regclass('public.'||t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS commercial_document_source_select ON public.%I', t);
    EXECUTE format($p$CREATE POLICY commercial_document_source_select ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (public.commercial_document_access(company_id, %L, id) OR private.commercial_source_riga_non_nello_snapshot(%L, id))$p$, t, t, t);
  END LOOP;
END $do$;