-- PN selectors keep the source tables' RLS, supplier access and payroll
-- redaction. A PN consultation grant grants no invoice, bank or salary access.
BEGIN;
-- The native credit aggregate is owner-only. A finite, non-bypass executor
-- first reads the document through ordinary caller RLS; native completeness
-- then refuses any credit note whose tenant or commercial sources are hidden.
-- Neither original dependency receives a new grant or a changed body.
CREATE ROLE eic_ledger_source_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT authenticated TO eic_ledger_source_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_source_executor;
DO $credit_dependencies$
DECLARE spec record;body text;definition text;acl aclitem[];owner oid;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.documento_stornato_totale(uuid)'::regprocedure,'b76e343ae5d43d19eadc10c0bbb114b1','authorization_ledger_credit_native'),
  ('private.fattura_nc_native_verifica(uuid,uuid)'::regprocedure,'f599ec8e385a0d7b889109f5c90be114','authorization_ledger_credit_sources_native')
 ) x(rpc,fingerprint,new_name) LOOP
  SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=spec.rpc AND prosecdef;
  IF md5(body) IS DISTINCT FROM spec.fingerprint
   OR has_function_privilege('authenticated',spec.rpc,'EXECUTE')
   OR has_function_privilege('anon',spec.rpc,'EXECUTE') THEN
   RAISE EXCEPTION 'Ledger credit dependency drift: % (%)',spec.rpc,md5(body) USING ERRCODE='55000';END IF;
  definition:=regexp_replace(pg_get_functiondef(spec.rpc),'^CREATE OR REPLACE FUNCTION [^(]+',
   'CREATE OR REPLACE FUNCTION private.'||spec.new_name);
  EXECUTE definition;
  EXECUTE format('ALTER FUNCTION private.%I(%s) OWNER TO %I',spec.new_name,pg_get_function_identity_arguments(spec.rpc),pg_get_userbyid(owner));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(spec.rpc));
  EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s) TO eic_ledger_source_executor',spec.new_name,pg_get_function_identity_arguments(spec.rpc));
  IF (SELECT proacl FROM pg_proc WHERE oid=spec.rpc) IS DISTINCT FROM acl
   OR (SELECT proowner FROM pg_proc WHERE oid=spec.rpc)<>owner
   OR (SELECT prosrc FROM pg_proc WHERE oid=spec.rpc) IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Ledger native credit dependency changed' USING ERRCODE='55000';END IF;
 END LOOP;
END $credit_dependencies$;
CREATE FUNCTION public.authorization_ledger_document_credit(p_company uuid,p_documento uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb:=public.authorization_ledger_context();
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato()
  OR NOT public.authorization_ledger_overlay(context,p_company,'can_view_prima_nota.1')
  OR NOT (coalesce((context->p_company::text->'can_view_prima_nota.1'->>'granted')::boolean,false)
   OR public.user_can_write_accountant_company(p_company)
   OR public.has_role(auth.uid(),'super_admin'::public.app_role)
   OR (p_company=public.get_my_company_id() AND(public.e_amministratore_di(p_company)
    OR public.has_permission(auth.uid(),'can_view_prima_nota')))) THEN
  RAISE EXCEPTION 'Non hai il permesso di consultare questa sezione.' USING ERRCODE='42501';END IF;
 -- This function's owner inherits authenticated and cannot bypass RLS.
 -- A forged UUID must pass the same source SELECT as the invoker selector.
 PERFORM 1 FROM public.documenti_fiscali WHERE id=p_documento AND company_id=p_company AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documento non disponibile con i permessi correnti' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_ledger_credit_sources_native(p_company,p_documento);
 RETURN private.authorization_ledger_credit_native(p_documento);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_source_executor;
ALTER FUNCTION public.authorization_ledger_document_credit(uuid,uuid) OWNER TO eic_ledger_source_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_source_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_document_credit(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_document_credit(uuid,uuid) TO authenticated;
DO $readers$
DECLARE spec record;branch record;body text;definition text;acl aclitem[];mode boolean;owner oid;copied boolean;
 old text:=$old$OR NOT (
       public.user_can_write_accountant_company(p_company)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (p_company = public.get_my_company_id() AND (public.e_amministratore_di(p_company)
        OR public.has_permission(auth.uid(), 'can_view_prima_nota'))))$old$;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
  ('public.prima_nota_documenti_aperti(uuid,text)'::regprocedure,ARRAY['183386399059f4472cbb9ba6715129c1','7f5b5fb19a88f931cb50d3d85e273f7e'],'authorization_ledger_open_documents'),
  ('public.prima_nota_dipendenti(uuid,integer,integer)'::regprocedure,ARRAY['5ddbfdbcec31d454eba47671bfd447b8'],'authorization_ledger_employees')
 ) x(rpc,fingerprints,new_name) LOOP
  copied:=false;
  FOR branch IN SELECT * FROM private.fattura_rpc_implementazioni(spec.rpc) LOOP
   SELECT prosrc,proacl,prosecdef,proowner INTO body,acl,mode,owner FROM pg_proc WHERE oid=branch.funzione;
   -- The second document fingerprint retains its two canonical comments.
   IF md5(body)<>ALL(spec.fingerprints) OR body IS NULL OR strpos(body,old)=0 THEN
    RAISE EXCEPTION 'Ledger selector source drift: % (%)',branch.funzione,md5(body) USING ERRCODE='55000';END IF;
   definition:=replace(pg_get_functiondef(branch.funzione),old,
    'OR NOT public.authorization_ledger_overlay(public.authorization_ledger_context(),p_company,''can_view_prima_nota.1'') '||
    CASE WHEN mode THEN old ELSE replace(old,'OR NOT (',
      'OR NOT (coalesce((public.authorization_ledger_context()->p_company::text->''can_view_prima_nota.1''->>''granted'')::boolean,false) OR ') END);
   IF NOT mode AND spec.new_name='authorization_ledger_open_documents' THEN
    -- The owner-only calculator is deliberately not executable by invokers.
    -- Use its existing authorized source API, which filters visible IDs.
    IF strpos(definition,'private.fatture_ricevute_calcola_saldi(p_company, NULL, NULL)')=0 THEN
     RAISE EXCEPTION 'Ledger supplier balance source changed' USING ERRCODE='55000';END IF;
    definition:=replace(definition,'private.fatture_ricevute_calcola_saldi(p_company, NULL, NULL)',
     'public.fatture_ricevute_saldi(p_company, NULL)');
    IF cardinality(string_to_array(definition,'public.documento_stornato_totale(d.id)'))<>3 THEN
     RAISE EXCEPTION 'Ledger native credit call sites changed' USING ERRCODE='55000';END IF;
    definition:=replace(definition,'public.documento_stornato_totale(d.id)',
     'public.authorization_ledger_document_credit(p_company,d.id)');
   END IF;
   EXECUTE definition;
   IF (SELECT proacl FROM pg_proc WHERE oid=branch.funzione) IS DISTINCT FROM acl
    OR (SELECT proowner FROM pg_proc WHERE oid=branch.funzione)<>owner
    OR (SELECT prosecdef FROM pg_proc WHERE oid=branch.funzione)<>mode THEN
    RAISE EXCEPTION 'Ledger selector privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode THEN
    -- Same native SELECT and its dependent RLS; no privileged proxy.
    definition:=regexp_replace(pg_get_functiondef(branch.funzione),'^CREATE OR REPLACE FUNCTION [^(]+',
      'CREATE OR REPLACE FUNCTION public.'||spec.new_name);
    EXECUTE definition;
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(branch.funzione));
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated',spec.new_name,pg_get_function_identity_arguments(branch.funzione));
    copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Ledger selector invoker missing: %',spec.rpc USING ERRCODE='55000';END IF;
 END LOOP;
END $readers$;
COMMIT;
