-- Tutti i modelli di una famiglia salvano la fase sul progetto originale.
alter table public.preventivi_fasi
  add column sr_id uuid references public.sr_progetti(id) on delete cascade,
  add column fv_id uuid references public.fv_progetti(id) on delete cascade,
  add column rst_id uuid references public.rst_progetti(id) on delete cascade,
  add column bagni_id uuid references public.bgn_progetti(id) on delete cascade,
  add column tetti_id uuid references public.tet_progetti(id) on delete cascade,
  add column clm_id uuid references public.clm_progetti(id) on delete cascade,
  add column ele_id uuid references public.ele_progetti(id) on delete cascade,
  add column idr_id uuid references public.idr_progetti(id) on delete cascade,
  add column pav_id uuid references public.pav_progetti(id) on delete cascade,
  add column pis_id uuid references public.pis_progetti(id) on delete cascade,
  drop constraint preventivi_fasi_check,
  add constraint preventivi_fasi_un_documento check (num_nonnulls(computo_id, quote_id, sr_id, fv_id, rst_id, bagni_id, tetti_id, clm_id, ele_id, idr_id, pav_id, pis_id) = 1);

alter table public.preventivi_fasi alter column documento_id set expression as
  (coalesce(computo_id, quote_id, sr_id, fv_id, rst_id, bagni_id, tetti_id, clm_id, ele_id, idr_id, pav_id, pis_id));

-- I permessi di lettura sono quelli del progetto. Ogni sottoquery rispetta la RLS del modulo.
create function public.progetto_fase_visibile(f public.preventivi_fasi)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case
    when f.sr_id is not null then exists (
      select 1 from public.sr_progetti p where p.id=f.sr_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.fv_id is not null then exists (
      select 1 from public.fv_progetti p where p.id=f.fv_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.rst_id is not null then exists (
      select 1 from public.rst_progetti p where p.id=f.rst_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.bagni_id is not null then exists (
      select 1 from public.bgn_progetti p where p.id=f.bagni_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.tetti_id is not null then exists (
      select 1 from public.tet_progetti p where p.id=f.tetti_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.clm_id is not null then exists (
      select 1 from public.clm_progetti p where p.id=f.clm_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.ele_id is not null then exists (
      select 1 from public.ele_progetti p where p.id=f.ele_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.idr_id is not null then exists (
      select 1 from public.idr_progetti p where p.id=f.idr_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.pav_id is not null then exists (
      select 1 from public.pav_progetti p where p.id=f.pav_id and p.company_id=f.company_id and p.deleted_at is null)
    when f.pis_id is not null then exists (
      select 1 from public.pis_progetti p where p.id=f.pis_id and p.company_id=f.company_id and p.deleted_at is null)
    else false
  end
$$;
revoke all on function public.progetto_fase_visibile(public.preventivi_fasi) from public, anon;
grant execute on function public.progetto_fase_visibile(public.preventivi_fasi) to authenticated;

create policy fase_modulo_leggi on public.preventivi_fasi for select to authenticated
  using (public.progetto_fase_visibile(preventivi_fasi));
create policy fase_modulo_insert on public.preventivi_fasi for insert to authenticated
  with check (
    not (select public.utente_bloccato()) and
    ((select public.has_role(auth.uid(),'super_admin')) or
      company_id in (select unnest(public.aziende_con_permesso('can_edit_preventivi'))))
    and public.progetto_fase_visibile(preventivi_fasi)
  );
create policy fase_modulo_update on public.preventivi_fasi for update to authenticated
  using (
    not (select public.utente_bloccato()) and
    ((select public.has_role(auth.uid(),'super_admin')) or
      company_id in (select unnest(public.aziende_con_permesso('can_edit_preventivi'))))
    and public.progetto_fase_visibile(preventivi_fasi)
  );
