-- Fasi persistenti proprie dell’impianto, separate dai singoli interventi.
create unique index if not exists impianti_cliente_id_company_uidx on public.impianti_cliente(id, company_id);
create table if not exists public.manutenzione_lavorazioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  impianto_id uuid not null,
  parent_id uuid,
  nome text not null check (length(btrim(nome)) between 1 and 200),
  stato text not null default 'da_fare' check (stato in ('da_fare','in_corso','completata')),
  assigned_to uuid references public.profiles(id) on delete set null,
  squadra_id uuid references public.external_teams(id) on delete set null,
  dal date,
  al date,
  posizione integer not null default 0,
  versione integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, impianto_id, company_id),
  foreign key (impianto_id, company_id) references public.impianti_cliente(id, company_id) on delete cascade,
  foreign key (parent_id, impianto_id, company_id) references public.manutenzione_lavorazioni(id, impianto_id, company_id) on delete cascade,
  check (parent_id is null or parent_id <> id),
  check (dal is null or al is null or dal <= al),
  check (assigned_to is null or squadra_id is null)
);
create index if not exists manutenzione_lavorazioni_impianto_idx on public.manutenzione_lavorazioni(company_id, impianto_id, posizione, created_at);
create or replace function public.manutenzione_lavorazioni_verifica_livello() returns trigger language plpgsql security invoker set search_path = '' as $$
declare livello_padre uuid;
begin
  if tg_op = 'UPDATE' and (new.company_id, new.impianto_id) is distinct from (old.company_id, old.impianto_id) then
    raise exception 'Una lavorazione non può essere spostata su un altro impianto o azienda';
  end if;
  if new.parent_id is not null then
    select p.parent_id into livello_padre from public.manutenzione_lavorazioni p
      where p.id = new.parent_id and p.impianto_id = new.impianto_id and p.company_id = new.company_id;
    if not found or livello_padre is not null then raise exception 'La sottofase deve appartenere a una fase principale'; end if;
    if exists (select 1 from public.manutenzione_lavorazioni c where c.parent_id = new.id) then raise exception 'Una fase con sottofasi non può diventare sottofase'; end if;
  end if;
  return new;
end $$;
drop trigger if exists manutenzione_lavorazioni_livello on public.manutenzione_lavorazioni;
create trigger manutenzione_lavorazioni_livello before insert or update of parent_id, company_id, impianto_id on public.manutenzione_lavorazioni for each row execute function public.manutenzione_lavorazioni_verifica_livello();
alter table public.manutenzione_lavorazioni enable row level security;
revoke all on public.manutenzione_lavorazioni from public, anon;
grant select, insert, update, delete on public.manutenzione_lavorazioni to authenticated;

drop policy if exists manutenzione_lavorazioni_leggi on public.manutenzione_lavorazioni;
create policy manutenzione_lavorazioni_leggi on public.manutenzione_lavorazioni for select to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_view_tickets'))
  and exists (select 1 from public.impianti_cliente t where t.id = manutenzione_lavorazioni.impianto_id and t.company_id = manutenzione_lavorazioni.company_id)
);
drop policy if exists manutenzione_lavorazioni_aggiorna on public.manutenzione_lavorazioni;
create policy manutenzione_lavorazioni_aggiorna on public.manutenzione_lavorazioni for update to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.impianti_cliente t where t.id = manutenzione_lavorazioni.impianto_id and t.company_id = manutenzione_lavorazioni.company_id)
) with check (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.impianti_cliente t where t.id = manutenzione_lavorazioni.impianto_id and t.company_id = manutenzione_lavorazioni.company_id)
  and (assigned_to is null or exists (select 1 from public.staff_permissions s where s.company_id = manutenzione_lavorazioni.company_id and s.user_id = manutenzione_lavorazioni.assigned_to))
  and (squadra_id is null or exists (select 1 from public.external_teams s where s.company_id = manutenzione_lavorazioni.company_id and s.id = manutenzione_lavorazioni.squadra_id))
);
drop policy if exists manutenzione_lavorazioni_inserisci on public.manutenzione_lavorazioni;
create policy manutenzione_lavorazioni_inserisci on public.manutenzione_lavorazioni for insert to authenticated with check (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.impianti_cliente t where t.id = manutenzione_lavorazioni.impianto_id and t.company_id = manutenzione_lavorazioni.company_id)
  and (assigned_to is null or exists (select 1 from public.staff_permissions s where s.company_id = manutenzione_lavorazioni.company_id and s.user_id = manutenzione_lavorazioni.assigned_to))
  and (squadra_id is null or exists (select 1 from public.external_teams s where s.company_id = manutenzione_lavorazioni.company_id and s.id = manutenzione_lavorazioni.squadra_id))
);
drop policy if exists manutenzione_lavorazioni_elimina on public.manutenzione_lavorazioni;
create policy manutenzione_lavorazioni_elimina on public.manutenzione_lavorazioni for delete to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.impianti_cliente t where t.id = manutenzione_lavorazioni.impianto_id and t.company_id = manutenzione_lavorazioni.company_id)

);
drop policy if exists manutenzione_lavorazioni_blocco on public.manutenzione_lavorazioni;
create policy manutenzione_lavorazioni_blocco on public.manutenzione_lavorazioni as restrictive for all to authenticated using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

notify pgrst, 'reload schema';
