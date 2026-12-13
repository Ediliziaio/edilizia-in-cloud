-- PostgreSQL row locking also evaluates UPDATE policies. Only the finite delete
-- command may lock with action 5 when action 3 is denied; no client inherits it.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
CREATE ROLE eic_ledger_delete_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT authenticated TO eic_ledger_delete_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_delete_executor;
DO $patch$
DECLARE target regprocedure:='public.prima_nota_elimina_registrazione(uuid,timestamptz)'::regprocedure;
 body text;acl aclitem[];owner oid;
 old text:=$old$WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean$old$;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 IF md5(body) IS DISTINCT FROM '4312c99ba67beed53928c6fec28ffd06' OR strpos(body,old)=0 THEN
  RAISE EXCEPTION 'Ledger delete locking source drift: %',md5(body) USING ERRCODE='55000';END IF;
 EXECUTE replace(pg_get_functiondef(target),old,$new$WHEN current_user IN('eic_ledger_executor','eic_ledger_delete_executor') THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean$new$);
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger delete source privileges changed' USING ERRCODE='55000';END IF;
END $patch$;
CREATE POLICY authorization_ledger_delete_lock ON public.prima_nota_entries FOR UPDATE TO eic_ledger_delete_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.5'->>'granted')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.5'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_delete_command ON public.prima_nota_entries FOR DELETE TO eic_ledger_delete_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.5'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_delete_audit ON public.prima_nota_cancellazioni TO eic_ledger_delete_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.5'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND deleted_by=(SELECT auth.uid())
  AND public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.5'));
ALTER POLICY authorization_ledger_update ON public.prima_nota_entries
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE current_user WHEN 'eic_ledger_split_executor' THEN 'can_view_prima_nota.2'
   WHEN 'eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4'
   WHEN 'eic_ledger_delete_executor' THEN 'can_view_prima_nota.5' ELSE 'can_view_prima_nota.3' END))
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE current_user WHEN 'eic_ledger_split_executor' THEN 'can_view_prima_nota.2'
   WHEN 'eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4'
   WHEN 'eic_ledger_delete_executor' THEN 'can_view_prima_nota.5' ELSE 'can_view_prima_nota.3' END));
-- Body/ACL unchanged: only this already finite wrapper uses the new role.
GRANT CREATE ON SCHEMA public TO eic_ledger_delete_executor;
ALTER FUNCTION public.authorization_ledger_remove(uuid,timestamptz) OWNER TO eic_ledger_delete_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_delete_executor;
COMMIT;
