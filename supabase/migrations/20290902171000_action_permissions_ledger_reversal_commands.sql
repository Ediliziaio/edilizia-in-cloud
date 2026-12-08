-- Reversal is a finite command, separate from raw editing and deletion.
-- Source payment/invoice/bank guards remain authoritative inside each native.
BEGIN;
CREATE ROLE eic_ledger_reversal_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT authenticated TO eic_ledger_reversal_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_reversal_executor;
GRANT UPDATE ON public.prima_nota_gruppi TO eic_ledger_reversal_executor;

DO $patch$
DECLARE branch record;body text;definition text;acl aclitem[];mode boolean;owner oid;copied boolean:=false;
 old text:=$old$OR NOT (
       public.user_can_write_accountant_company(g.company_id)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (g.company_id = public.get_my_company_id() AND public.e_amministratore_di(g.company_id)))$old$;
BEGIN
 FOR branch IN SELECT * FROM private.fattura_rpc_implementazioni('public.prima_nota_annulla_gruppo(uuid,text)'::regprocedure) LOOP
  SELECT prosrc,proacl,prosecdef,proowner INTO body,acl,mode,owner FROM pg_proc WHERE oid=branch.funzione;
  -- The canonical body retains three comments omitted from the live copy.
  IF md5(body) NOT IN('091abc95a7b62c7054f129e7058e3122','8984c597ed46d0186d5367054e567601') OR body IS NULL OR strpos(body,old)=0 THEN
   RAISE EXCEPTION 'Group reversal source drift: % (%)',branch.funzione,md5(body) USING ERRCODE='55000';END IF;
  definition:=replace(pg_get_functiondef(branch.funzione),old,$new$OR public.utente_sola_lettura(g.company_id) OR NOT coalesce(
       CASE WHEN current_user='eic_ledger_reversal_executor' THEN
        (public.authorization_ledger_context()->g.company_id::text->'can_view_prima_nota.4'->>'allowed')::boolean END,
       public.user_can_write_accountant_company(g.company_id)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (g.company_id = public.get_my_company_id() AND public.e_amministratore_di(g.company_id)),false)$new$);
  definition:=replace(definition,'  IF g.annullato_il IS NOT NULL THEN',$new$  PERFORM public.authorization_ledger_write_check(g.company_id,'can_view_prima_nota.1');
  PERFORM public.authorization_ledger_write_check(g.company_id,'can_view_prima_nota.4');
  IF g.annullato_il IS NOT NULL THEN$new$);
  EXECUTE definition;
  IF (SELECT proacl FROM pg_proc WHERE oid=branch.funzione) IS DISTINCT FROM acl
   OR (SELECT prosecdef FROM pg_proc WHERE oid=branch.funzione)<>mode
   OR (SELECT proowner FROM pg_proc WHERE oid=branch.funzione)<>owner THEN
   RAISE EXCEPTION 'Group reversal native privileges changed' USING ERRCODE='55000';END IF;
  IF NOT mode THEN
   -- Factory identities vary during canonical replay. Copy the discovered
   -- native invoker body, never a privileged implementation or dispatcher.
   definition:=regexp_replace(pg_get_functiondef(branch.funzione),
    '^CREATE OR REPLACE FUNCTION [^(]+',
    'CREATE OR REPLACE FUNCTION private.authorization_ledger_reverse_group_native');
   EXECUTE definition;
   REVOKE ALL ON FUNCTION private.authorization_ledger_reverse_group_native(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_ledger_reverse_group_native(uuid,text) TO eic_ledger_reversal_executor;
   copied:=true;
  END IF;
 END LOOP;
 IF NOT copied THEN RAISE EXCEPTION 'Native group reversal invoker missing' USING ERRCODE='55000';END IF;
END $patch$;

DO $patch$
DECLARE target regprocedure:='public.prima_nota_elimina_registrazione(uuid,timestamptz)'::regprocedure;
 body text;acl aclitem[];owner oid;
 old text:=$old$CASE WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean ELSE NULL END$old$;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 IF md5(body) IS DISTINCT FROM '2efee3cc7241449805f11eb286b4f212' OR strpos(body,old)=0 THEN
  RAISE EXCEPTION 'Ledger delete command source drift: %',md5(body) USING ERRCODE='55000';END IF;
 EXECUTE replace(pg_get_functiondef(target),old,$new$CASE
        WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean
        WHEN current_user='eic_ledger_reversal_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.4'->>'allowed')::boolean
        ELSE NULL END$new$);
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger delete command privileges changed' USING ERRCODE='55000';END IF;
END $patch$;

CREATE POLICY authorization_ledger_group_reverse ON public.prima_nota_gruppi FOR UPDATE TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'));
CREATE POLICY authorization_ledger_reverse_delete ON public.prima_nota_entries FOR DELETE TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.4'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_reverse_update ON public.prima_nota_entries FOR UPDATE TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.4'->>'granted')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.4'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_reverse_audit ON public.prima_nota_cancellazioni TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND deleted_by=(SELECT auth.uid())
  AND public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'));
ALTER POLICY authorization_ledger_delete ON public.prima_nota_entries
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE WHEN current_user='eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4' ELSE 'can_view_prima_nota.5' END));
ALTER POLICY authorization_ledger_update ON public.prima_nota_entries
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE current_user WHEN 'eic_ledger_split_executor' THEN 'can_view_prima_nota.2'
   WHEN 'eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4' ELSE 'can_view_prima_nota.3' END))
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE current_user WHEN 'eic_ledger_split_executor' THEN 'can_view_prima_nota.2'
   WHEN 'eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4' ELSE 'can_view_prima_nota.3' END));

CREATE OR REPLACE FUNCTION private.authorization_ledger_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE company uuid;
BEGIN
 IF current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID))
  OR current_user='service_role' THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 company:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  RAISE EXCEPTION 'Ledger company cannot change' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,CASE
  WHEN current_user='eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4'
  WHEN TG_OP='INSERT' THEN 'can_view_prima_nota.2'
  WHEN TG_OP='UPDATE' THEN CASE WHEN current_user='eic_ledger_split_executor' THEN 'can_view_prima_nota.2' ELSE 'can_view_prima_nota.3' END
  ELSE 'can_view_prima_nota.5' END);
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;

CREATE FUNCTION public.authorization_ledger_reverse_group(p_gruppo uuid,p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_gruppi WHERE id=p_gruppo;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger group unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.4');
 RETURN private.authorization_ledger_reverse_group_native(p_gruppo,p_motivo);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_reversal_executor;
ALTER FUNCTION public.authorization_ledger_reverse_group(uuid,text) OWNER TO eic_ledger_reversal_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_reversal_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_reverse_group(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_reverse_group(uuid,text) TO authenticated;

-- A reversal entered from PN checks PN. Its source command independently
-- checks payment authority; other screens keep their existing source actions.
CREATE FUNCTION public.authorization_ledger_reverse_cost(p_costo uuid,p_data date DEFAULT current_date)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_entries WHERE cost_id=p_costo LIMIT 1;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger payment unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.4');
 PERFORM public.storna_pagamenti_costo(p_costo,p_data);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_reverse_cost(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_reverse_cost(uuid,date) TO authenticated;
COMMIT;
