-- PostgreSQL row locking also evaluates UPDATE policies. Only the finite delete
-- command may lock with action 5 when action 3 is denied; no client inherits it.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
CREATE ROLE eic_ledger_delete_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_ledger_delete_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_ledger_delete_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_delete_executor;
DO $patch$
DECLARE target regprocedure:='public.prima_nota_elimina_registrazione(uuid,timestamptz)'::regprocedure;
 body text;acl aclitem[];owner oid;
 old text:=$old$WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean$old$;
 -- Upgrade da main: confronto reversibile con la sola modifica pubblicata
 -- in 20291215134500. Il DDL viene sempre letto dalla funzione completa installata.
 originale text;
 ricostruita text;
 prima0 constant text := $prima$  if prima is distinct from dopo then
    if c.annullato_il is not null then$prima$;
 dopo0 constant text := $dopo$  if cardinality(ids)=1 and p.direction='uscita' and p.cost_id is not null
     and public.pagamento_costo_annullabile(p) is null and public.pagamento_saldo_rapido_aperto(p.id) is null
     and (public.has_permission_for_company(auth.uid(),'can_manage_payments',p.company_id) or public.user_can_write_accountant_company(p.company_id)) then
    esito:=private.pagamento_costo_annulla_dedicato(p.id,p_versione);
    if esito is not null then return esito; end if;
  end if;
  if prima is distinct from dopo then
    if c.annullato_il is not null then$dopo$;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 IF body IS NULL THEN RAISE EXCEPTION 'Missing ledger source: %',target USING ERRCODE='55000'; END IF;
 originale:=body;
 IF strpos(body,dopo0)>0 THEN
  IF cardinality(string_to_array(originale,dopo0))<>2 THEN
   RAISE EXCEPTION 'Unexpected ledger patch: %',target USING ERRCODE='55000'; END IF;
  originale:=replace(originale,dopo0,prima0);
  ricostruita:=originale;
  IF cardinality(string_to_array(ricostruita,prima0))<>2 THEN
   RAISE EXCEPTION 'Ambiguous ledger source: %',target USING ERRCODE='55000'; END IF;
  ricostruita:=replace(ricostruita,prima0,dopo0);
  IF ricostruita IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Unexpected ledger source: %',target USING ERRCODE='55000'; END IF;
 END IF;
 IF md5(originale) IS DISTINCT FROM '4312c99ba67beed53928c6fec28ffd06' OR strpos(body,old)=0 THEN
  RAISE EXCEPTION 'Ledger delete locking source drift: %',md5(body) USING ERRCODE='55000';END IF;
 EXECUTE replace(pg_get_functiondef(target),old,$new$WHEN current_user IN('eic_ledger_executor','eic_ledger_delete_executor') THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean$new$);
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger delete source privileges changed' USING ERRCODE='55000';END IF;
 IF ricostruita IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM pg_proc WHERE oid=target AND strpos(prosrc,dopo0)>0) THEN
   RAISE EXCEPTION 'Ledger patch not preserved: %',target USING ERRCODE='55000'; END IF;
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
