BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
SET LOCAL search_path='';
DO $precondition$ BEGIN
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid='public.invoices'::regclass AND polname='invoices_lettura_authenticated' AND polcmd='r' AND polpermissive AND polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='authenticated')] AND md5(pg_catalog.pg_get_expr(polqual,polrelid,true)) IN ('19f12092dcc55a48f7c1d970445a31e7','aef570d23cba0975a33c710a4bb6468c')) THEN RAISE EXCEPTION 'Invoice SELECT policy changed; abort for review'; END IF;
IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='public.invoices'::regclass) THEN RAISE EXCEPTION 'Invoice RLS unexpectedly disabled'; END IF;
IF to_regprocedure('private.fattura_importata_commessa_cliente_visibile(uuid)') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc WHERE oid=to_regprocedure('private.fattura_importata_commessa_cliente_visibile(uuid)') AND md5(prosrc)='0bce1112fdac53effacacad94261e046' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND prorettype='boolean'::regtype AND NOT proretset AND NOT proisstrict AND NOT proleakproof AND prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')) THEN RAISE EXCEPTION 'Invoice visibility helper already exists with different definition'; END IF;
END $precondition$;
CREATE OR REPLACE FUNCTION private.fattura_importata_commessa_cliente_visibile(p_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $body$ BEGIN IF p_id IS NULL THEN RETURN false; END IF; RETURN EXISTS(SELECT 1
   FROM public.orders_visibili o
  WHERE o.id = p_id AND o.customer_id = (( SELECT auth.uid() AS uid))); END $body$;
REVOKE ALL ON FUNCTION private.fattura_importata_commessa_cliente_visibile(uuid) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION private.fattura_importata_commessa_cliente_visibile(uuid) TO authenticated,service_role;
ALTER POLICY "invoices_lettura_authenticated" ON public.invoices USING ((company_id = (( SELECT public.get_my_company_id() AS get_my_company_id)) AND (( SELECT public.e_amministratore_di(public.get_my_company_id()) AS e_amministratore_di) OR ( SELECT public.has_role(( SELECT auth.uid() AS uid), 'super_admin'::public.app_role) AS has_role) OR ( SELECT public.has_role(( SELECT auth.uid() AS uid), 'accountant'::public.app_role) AS has_role) OR ( SELECT public.has_permission(( SELECT auth.uid() AS uid), 'can_view_billing'::text) AS has_permission))) OR (client_id = (( SELECT auth.uid() AS uid)) OR (private.fattura_importata_commessa_cliente_visibile(invoices.order_id))));
DO $postcondition$ BEGIN
IF (SELECT md5(pg_catalog.pg_get_expr(polqual,polrelid,true)) FROM pg_catalog.pg_policy WHERE polrelid='public.invoices'::regclass AND polname='invoices_lettura_authenticated') IS DISTINCT FROM 'aef570d23cba0975a33c710a4bb6468c' THEN RAISE EXCEPTION 'Unexpected invoice policy fingerprint'; END IF;
IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc WHERE oid='private.fattura_importata_commessa_cliente_visibile(uuid)'::regprocedure AND md5(prosrc)='0bce1112fdac53effacacad94261e046' AND NOT prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""'] AND has_function_privilege('authenticated',oid,'EXECUTE') AND NOT has_function_privilege('anon',oid,'EXECUTE')) THEN RAISE EXCEPTION 'Invoice visibility helper verification failed'; END IF;
END $postcondition$;
COMMIT;
