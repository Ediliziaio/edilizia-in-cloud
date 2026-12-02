-- Synthetic legacy contracts needed to replay the eight concurrent main fixes.
-- Applied AFTER the original commercial migrations (and AFTER the HR schema union).
-- Existing native HR predicates are preserved; these are not a historical RLS replay.
-- Native transport columns used by the later message/queue read adapters. The
-- compact integration fixture omits these legacy operations-only attributes.
ALTER TABLE public.company_openwa_messages ADD COLUMN IF NOT EXISTS context_type text,ADD COLUMN IF NOT EXISTS context_id uuid;
ALTER TABLE public.company_openwa_jobs
 ADD COLUMN IF NOT EXISTS session_id uuid,ADD COLUMN IF NOT EXISTS provider text DEFAULT 'openwa',
 ADD COLUMN IF NOT EXISTS purpose text,ADD COLUMN IF NOT EXISTS attempts integer DEFAULT 0,
 ADD COLUMN IF NOT EXISTS max_attempts integer DEFAULT 3,ADD COLUMN IF NOT EXISTS available_at timestamptz DEFAULT now(),
 ADD COLUMN IF NOT EXISTS error text,ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
 ADD COLUMN IF NOT EXISTS finished_at timestamptz,ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(),
 ADD COLUMN IF NOT EXISTS flow_id uuid;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS assigned_to uuid,ADD COLUMN IF NOT EXISTS destination_warehouse_id uuid;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS destination_warehouse_id uuid;
DO $fixture$
BEGIN
 IF to_regclass('public.orders_visibili') IS NULL THEN
  EXECUTE 'CREATE VIEW public.orders_visibili WITH(security_invoker=true) AS SELECT * FROM public.orders';
  EXECUTE 'GRANT SELECT ON public.orders_visibili TO authenticated,service_role';
 END IF;
 IF to_regprocedure('public.has_permission(uuid,text)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.has_permission(p_actor uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT public.has_permission_for_company(p_actor,p_permission,public.get_user_company_id(p_actor))'$sql$;
 END IF;
 IF to_regprocedure('public.get_order_company_id(uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.get_order_company_id(p_order uuid) RETURNS uuid LANGUAGE sql STABLE AS 'SELECT company_id FROM public.orders WHERE id=p_order'$sql$;
 END IF;
 IF to_regprocedure('public.can_see_order(uuid,uuid,uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.can_see_order(p_order uuid,p_assigned uuid,p_warehouse uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT public.has_permission_for_company(auth.uid(),''can_view_orders'',public.get_order_company_id(p_order))'$sql$;
 END IF;
 IF to_regprocedure('public.user_can_read_accountant_company(uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.user_can_read_accountant_company(p_company uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false'$sql$;
 END IF;
 IF to_regprocedure('public.is_warehouse_user()') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.is_warehouse_user() RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false'$sql$;
 END IF;
 IF to_regprocedure('public.get_my_warehouse_ids()') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.get_my_warehouse_ids() RETURNS uuid[] LANGUAGE sql STABLE AS 'SELECT ARRAY[]::uuid[]'$sql$;
 END IF;
 IF to_regprocedure('private.office_company_rights(uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION private.office_company_rights(p_company uuid) RETURNS jsonb LANGUAGE sql STABLE AS 'SELECT jsonb_build_object(''amounts'',public.has_permission_for_company(auth.uid(),''can_view_orders'',p_company))'$sql$;
  EXECUTE 'REVOKE ALL ON FUNCTION private.office_company_rights(uuid) FROM PUBLIC';
  EXECUTE 'GRANT EXECUTE ON FUNCTION private.office_company_rights(uuid) TO authenticated,service_role';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.orders'::regclass AND polname='office_financial_select') THEN
  EXECUTE 'CREATE POLICY office_financial_select ON public.orders AS RESTRICTIVE FOR SELECT TO authenticated USING(coalesce((private.office_company_rights(company_id)->>''amounts'')::boolean,false))';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.order_items'::regclass AND polname='order_items_lettura_authenticated') THEN
  EXECUTE 'CREATE POLICY order_items_lettura_authenticated ON public.order_items FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id))';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.order_items'::regclass AND polname='Staff can manage order items if permitted') THEN
  EXECUTE 'CREATE POLICY "Staff can manage order items if permitted" ON public.order_items FOR ALL TO authenticated USING(EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id)) WITH CHECK(EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id))';
 END IF;
END $fixture$;
