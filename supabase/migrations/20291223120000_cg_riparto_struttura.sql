create table if not exists public.cg_impostazioni (
  company_id uuid primary key references public.companies(id) on delete cascade,
  riparto_struttura text not null default 'uguali' check (riparto_struttura in ('uguali', 'valore')),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.cg_impostazioni enable row level security;

drop policy if exists blocco_utente_bloccato on public.cg_impostazioni;
create policy blocco_utente_bloccato on public.cg_impostazioni as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

drop policy if exists cg_impostazioni_lettura on public.cg_impostazioni;
create policy cg_impostazioni_lettura on public.cg_impostazioni for select to authenticated
  using (public.puo_vedere_costi(company_id)
         or public.has_permission_for_company((select auth.uid()), 'can_edit_settings_orders', company_id));

drop policy if exists cg_impostazioni_scrittura on public.cg_impostazioni;
create policy cg_impostazioni_scrittura on public.cg_impostazioni for all to authenticated
  using (public.has_permission_for_company((select auth.uid()), 'can_edit_settings_orders', company_id))
  with check (public.has_permission_for_company((select auth.uid()), 'can_edit_settings_orders', company_id));

revoke all on public.cg_impostazioni from anon;
grant select, insert, update on public.cg_impostazioni to authenticated;
grant all on public.cg_impostazioni to service_role;
