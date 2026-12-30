begin;
create or replace function public.servizi_pulsante(impresa uuid,pagina text) returns text
language sql stable security definer set search_path=pg_catalog,eic_servizi as $$
 select s.id from public.companies c cross join schede s
 where c.id=impresa and auth.uid() is not null and
 (public.is_super_admin(auth.uid()) or (c.id=public.get_user_company_id(auth.uid()) and public.has_role(auth.uid(),'company_admin'::public.app_role)))
 and disponibile(s.dati,c) and s.dati->'pagine' ? pagina
 order by s.posizione,s.id limit 1
$$;
revoke all on function public.servizi_pulsante(uuid,text) from public,anon;
grant execute on function public.servizi_pulsante(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
