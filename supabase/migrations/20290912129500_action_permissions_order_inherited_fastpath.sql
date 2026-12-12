-- Unchanged users must not write authorization bookkeeping for every native
-- order save. Explicit decisions retain the protected per-statement snapshot.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_orders_has_any_rules(_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=_actor AND r.key=ANY(ARRAY['can_view_orders.1','can_view_orders.2','can_view_orders.3',
   'can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1'])
  AND r.value->>'decision' IS DISTINCT FROM 'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_has_any_rules(uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $fastpath$
DECLARE original record;patched text;
 row_anchor text:=' snapshot:=private.authorization_orders_statement_snapshot(company);';
 statement_anchor text:=' SELECT coalesce(max(depth),0) INTO d FROM private.authorization_orders_frames';
 cause_anchor text:=' SELECT coalesce(max(depth),0) INTO d FROM private.authorization_order_causes';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_orders_statement()'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM '459d4c01f6c42d33e08c0ec77307ee9f'
  OR position(statement_anchor IN original.prosrc)=0 THEN
  RAISE EXCEPTION 'Contesto di scrittura commessa cambiato.';END IF;
 patched:=replace(original.prosrc,statement_anchor,
  ' IF TG_WHEN=''BEFORE'' AND NOT private.authorization_orders_has_any_rules(private.authorization_request_actor()) THEN RETURN NULL;END IF;'||chr(10)||statement_anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_orders_row()'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM '51ecf3aeaf240feecde61dd1526465ee'
  OR position(row_anchor IN original.prosrc)=0 THEN
  RAISE EXCEPTION 'Guardia della commessa cambiata.';END IF;
 -- If a rule is added while a row update waits, this fresh check observes it.
 -- Missing statement context then rejects the write instead of falling back.
 patched:=replace(original.prosrc,row_anchor,
  ' IF NOT private.authorization_orders_has_rules(company,actor) THEN RETURN CASE WHEN TG_OP=''DELETE'' THEN OLD ELSE NEW END;END IF;'||chr(10)||row_anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO original FROM pg_proc p
  WHERE p.oid='private.authorization_orders_cause()'::regprocedure AND p.prosecdef;
 IF md5(original.prosrc) IS DISTINCT FROM 'f914f799aa79585563779710d6082f91'
  OR position(cause_anchor IN original.prosrc)=0 THEN
  RAISE EXCEPTION 'Sorgente delle callback commessa cambiata.';END IF;
 patched:=replace(original.prosrc,cause_anchor,
  ' IF TG_WHEN=''BEFORE'' AND NOT private.authorization_orders_has_any_rules(private.authorization_request_actor()) THEN RETURN NULL;END IF;'||chr(10)||cause_anchor);
 EXECUTE replace(original.definition,original.prosrc,patched);
END $fastpath$;
COMMIT;
