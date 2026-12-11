-- Apply only to the existing loopback-only standalone Gare database.
-- Membership RLS remains active; this function grants no additional row access.
create or replace function public.gare_pilot_role(cid uuid) returns text
language sql stable security invoker set search_path = '' as $$
 select role from public.gare_memberships
 where company_id=cid and user_id=(select auth.uid())
 and cid='d2000000-0000-4000-a000-000000000002'::uuid
 and role in ('admin','editor')
$$;
revoke all on function public.gare_pilot_role(uuid) from public;
grant execute on function public.gare_pilot_role(uuid) to authenticated;
