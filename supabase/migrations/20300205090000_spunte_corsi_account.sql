-- D09 (30/12/2026): le singole spunte dei corsi (moduli fatti, materiali aperti, prese
-- visione) stavano solo nel browser. Qui stanno nell'account: una riga per persona e corso,
-- che vede e scrive solo quella persona.
SET LOCAL lock_timeout = '3s';
create table if not exists public.portal_course_spunte (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null,
  moduli text[] not null default '{}',
  materiali text[] not null default '{}',
  prese_visione jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id, course_id)
);
create index if not exists idx_portal_course_spunte_user on public.portal_course_spunte (user_id);

alter table public.portal_course_spunte enable row level security;
revoke all on public.portal_course_spunte from public, anon;
grant select, insert, update, delete on public.portal_course_spunte to authenticated;
grant all on public.portal_course_spunte to service_role;

drop policy if exists spunte_corsi_mie on public.portal_course_spunte;
create policy spunte_corsi_mie on public.portal_course_spunte for all to authenticated
  using (user_id = (select auth.uid()) and public.user_can_access_company(company_id))
  with check (user_id = (select auth.uid()) and public.user_can_access_company(company_id));

drop policy if exists blocco_utente_bloccato on public.portal_course_spunte;
create policy blocco_utente_bloccato on public.portal_course_spunte as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));
