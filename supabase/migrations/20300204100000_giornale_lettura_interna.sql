-- La sola appartenenza all'azienda non autorizza la lettura delle bozze.
-- Le policy separate per cliente e commercialista e i limiti granulari restano attivi.
begin;
set local lock_timeout = '3s';

create or replace function private.giornale_interno_leggibile()
returns boolean language sql stable security invoker set search_path = ''
as $$
  with ctx as (
    select public.get_my_company_id() as azienda,
           public.authorization_work_reports_read_context() as permessi
  )
  select azienda is not null and not public.utente_e_cliente_esterno()
    and not public.utente_bloccato()
    and (
      coalesce(public.has_permission_for_company(auth.uid(), 'can_view_giornale_lavori', azienda), false)
      or public.puo_modificare_giornale(azienda)
      or coalesce(permessi->'companies'->(azienda::text)->'policy'->'can_view_giornale_lavori.1'->>'decision' = 'allow', false)
    )
  from ctx;
$$;
revoke all on function private.giornale_interno_leggibile() from public, anon;
grant execute on function private.giornale_interno_leggibile() to authenticated, service_role;

alter policy company_access_giornale on public.giornale_lavori
  using (company_id = (select public.get_my_company_id()) and (select private.giornale_interno_leggibile()));
alter policy giornale_annotazioni_select on public.giornale_annotazioni
  using (company_id = (select public.get_my_company_id()) and (select private.giornale_interno_leggibile()));
alter policy giornale_eventi_select on public.giornale_eventi
  using (company_id = (select public.get_my_company_id()) and (select private.giornale_interno_leggibile()));

-- La vecchia policy ALL permetteva anche di cancellare foto con il solo accesso in lettura.
alter policy company_access_giornale_foto on public.giornale_foto
  using (public.puo_modificare_giornale(company_id))
  with check (public.puo_modificare_giornale(company_id));
drop policy if exists giornale_foto_interno_select on public.giornale_foto;
create policy giornale_foto_interno_select on public.giornale_foto for select to authenticated
  using (company_id = (select public.get_my_company_id()) and (select private.giornale_interno_leggibile()));

-- Limita solo il percorso delle foto del giornale. Restano le policy sui singoli ordini.
drop policy if exists giornale_file_interni on storage.objects;
create policy giornale_file_interni on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'foto-cantiere' or split_part(name, '/', 3) <> 'giornale'
    or (select private.giornale_interno_leggibile()));
do $policy$
declare op text;
begin
  foreach op in array array['insert','update','delete'] loop
    execute format('drop policy if exists giornale_file_%s on storage.objects', op);
    execute format('create policy giornale_file_%s on storage.objects as restrictive for %s to authenticated %s
      (bucket_id <> ''foto-cantiere'' or split_part(name, ''/'', 3) <> ''giornale''
       or (select public.puo_modificare_giornale(public.get_my_company_id())))',
      op, op, case when op = 'insert' then 'with check' else 'using' end);
  end loop;
end $policy$;
commit;
