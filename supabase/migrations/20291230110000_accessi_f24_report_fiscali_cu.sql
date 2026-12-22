-- Accessi: F24, report fiscali e Certificazione Unica.
--
-- F24: li legge chi vede la finanza. Report fiscali (LIPE, CU): li legge chi vede la finanza,
--   li scrive chi amministra. Le CU contengono le paghe: le legge solo chi amministra.
-- cu_componi: serve amministrare l'azienda.
-- Si può rilanciare.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION private.fisco_puo_scrivere(p_company uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT auth.uid() IS NOT NULL
     AND (public.e_amministratore_di($1) OR public.has_role(auth.uid(), 'super_admin'::public.app_role)
          OR public.user_can_write_accountant_company($1))
$f$;
REVOKE ALL ON FUNCTION private.fisco_puo_scrivere(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.fisco_puo_scrivere(uuid) TO authenticated, service_role;

REVOKE ALL ON public.f24_entries, public.fiscal_reports FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.f24_entries, public.fiscal_reports FROM authenticated;

DROP POLICY IF EXISTS f24_solo_finanza ON public.f24_entries;
CREATE POLICY f24_solo_finanza ON public.f24_entries AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.fisco_puo_scrivere(company_id) OR public.puo_vedere_finanza(company_id));

DROP POLICY IF EXISTS fiscal_reports_lettura ON public.fiscal_reports;
CREATE POLICY fiscal_reports_lettura ON public.fiscal_reports AS RESTRICTIVE FOR SELECT TO authenticated
  USING (private.fisco_puo_scrivere(company_id)
         OR (report_type IS DISTINCT FROM 'cu' AND public.puo_vedere_finanza(company_id)));
DROP POLICY IF EXISTS fiscal_reports_inserimento ON public.fiscal_reports;
CREATE POLICY fiscal_reports_inserimento ON public.fiscal_reports AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (private.fisco_puo_scrivere(company_id));
DROP POLICY IF EXISTS fiscal_reports_modifica ON public.fiscal_reports;
CREATE POLICY fiscal_reports_modifica ON public.fiscal_reports AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (private.fisco_puo_scrivere(company_id)) WITH CHECK (private.fisco_puo_scrivere(company_id));
DROP POLICY IF EXISTS fiscal_reports_cancellazione ON public.fiscal_reports;
CREATE POLICY fiscal_reports_cancellazione ON public.fiscal_reports AS RESTRICTIVE FOR DELETE TO authenticated
  USING (private.fisco_puo_scrivere(company_id));

DO $cu$
DECLARE
  f regprocedure; v_def text; v_n text;
  c_prima CONSTANT text := 'IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN';
  c_dopo CONSTANT text := 'IF public.user_can_access_company(p_company_id) IS NOT TRUE
     OR (coalesce(auth.role(), '''') <> ''service_role'' AND private.fisco_puo_scrivere(p_company_id) IS NOT TRUE) THEN';
BEGIN
  -- Il numero delle copie interne cambia da un database all'altro: si legge dalla funzione pubblica.
  v_n := substring(pg_get_functiondef('public.cu_componi(uuid,integer)'::regprocedure) from 'commercial_[a-z]+_rpc_([0-9]+)');
  FOREACH f IN ARRAY CASE WHEN v_n IS NULL THEN ARRAY['public.cu_componi(uuid,integer)'::regprocedure]
    ELSE ARRAY[format('private.commercial_raw_rpc_%s(uuid,integer)', v_n)::regprocedure,
               format('private.commercial_rls_rpc_%s(uuid,integer)', v_n)::regprocedure] END LOOP
    v_def := pg_get_functiondef(f);
    IF strpos(v_def, 'fisco_puo_scrivere') > 0 THEN CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, c_prima, ''))) / length(c_prima) <> 1 THEN
      RAISE EXCEPTION 'cu_componi: in % il controllo da sostituire non c''è una volta sola', f;
    END IF;
    EXECUTE replace(v_def, c_prima, c_dopo);
  END LOOP;
  -- La copia da cui il controllo commerciale ricostruisce la funzione: deve restare uguale.
  UPDATE private.commercial_rpc_versions SET original_definition = replace(original_definition, c_prima, c_dopo)
   WHERE signature = 'cu_componi(uuid,integer)' AND strpos(original_definition, 'fisco_puo_scrivere') = 0;
END
$cu$;
