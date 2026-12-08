set local lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.warehouse_location_allowed_v3(p_company uuid, p_warehouse uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.warehouses WHERE id=p_warehouse AND company_id=p_company AND is_active) AND (
  coalesce(public.e_super_admin_dentro(p_company),false)
  OR (public.has_role(auth.uid(),'company_admin'::public.app_role) AND public.get_user_company_id(auth.uid())=p_company)
  OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=p_company AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now()) AND m.access_role::text='company_admin')
  OR EXISTS(SELECT 1 FROM public.warehouse_assignments a WHERE a.warehouse_id=p_warehouse AND a.user_id=auth.uid() AND a.active)
  OR NOT EXISTS(SELECT 1 FROM public.warehouse_assignments a JOIN public.warehouses x ON x.id=a.warehouse_id
                 WHERE a.user_id=auth.uid() AND a.active AND x.company_id=p_company)
 )
$$;
REVOKE ALL ON FUNCTION public.warehouse_location_allowed_v3(uuid, uuid) FROM PUBLIC, anon, authenticated;;
