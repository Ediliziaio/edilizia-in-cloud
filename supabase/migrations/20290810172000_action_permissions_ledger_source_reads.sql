-- PN selectors keep the source tables' RLS, supplier access and payroll
-- redaction. A PN consultation grant grants no invoice, bank or salary access.
BEGIN;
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
