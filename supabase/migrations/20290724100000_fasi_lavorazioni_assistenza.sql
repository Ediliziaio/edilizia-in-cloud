-- Ricostruita dal registro delle migrazioni il 30/11/2026: applicata in produzione
-- lo stesso giorno da un'altra sessione, senza nessun file nel repository né su un ramo.
-- Rinumerata il 30/11/2026: applicata con un timestamp reale (2026…) dopo tutta la serie
-- post-datata, quindi in ordine di versione non si poteva rigiocare da zero — il controllo
-- «Complete offline database reconstruction» si fermava qui. La riga del registro è stata
-- riallineata a questo nome.

-- Fasi proprie delle assistenze. Nessun legame implicito con le fasi della commessa.
create table public.assistenza_lavorazioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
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
  unique (id, ticket_id, company_id),
  foreign key (parent_id, ticket_id, company_id) references public.assistenza_lavorazioni(id, ticket_id, company_id) on delete cascade,
  check (parent_id is null or parent_id <> id),
  check (dal is null or al is null or dal <= al),
  check (assigned_to is null or squadra_id is null)
);
create index assistenza_lavorazioni_ticket_idx on public.assistenza_lavorazioni(company_id, ticket_id, posizione, created_at);
create function public.assistenza_lavorazioni_verifica_livello() returns trigger language plpgsql security invoker set search_path = '' as $$
declare livello_padre uuid;
begin
  if new.parent_id is not null then
    select p.parent_id into livello_padre from public.assistenza_lavorazioni p
      where p.id = new.parent_id and p.ticket_id = new.ticket_id and p.company_id = new.company_id;
    if not found or livello_padre is not null then raise exception 'La sottofase deve appartenere a una fase principale'; end if;
    if exists (select 1 from public.assistenza_lavorazioni c where c.parent_id = new.id) then raise exception 'Una fase con sottofasi non può diventare sottofase'; end if;
  end if;
  return new;
end $$;
create trigger assistenza_lavorazioni_livello before insert or update of parent_id on public.assistenza_lavorazioni for each row execute function public.assistenza_lavorazioni_verifica_livello();
alter table public.assistenza_lavorazioni enable row level security;
revoke all on public.assistenza_lavorazioni from anon;
grant select, insert, update, delete on public.assistenza_lavorazioni to authenticated;

create policy assistenza_lavorazioni_leggi on public.assistenza_lavorazioni for select to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_view_tickets'))
  and exists (select 1 from public.tickets t where t.id = assistenza_lavorazioni.ticket_id and t.company_id = assistenza_lavorazioni.company_id)
);
create policy assistenza_lavorazioni_aggiorna on public.assistenza_lavorazioni for update to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_lavorazioni.ticket_id and t.company_id = assistenza_lavorazioni.company_id)
) with check (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_lavorazioni.ticket_id and t.company_id = assistenza_lavorazioni.company_id)
  and (assigned_to is null or exists (select 1 from public.staff_permissions s where s.company_id = assistenza_lavorazioni.company_id and s.user_id = assistenza_lavorazioni.assigned_to))
  and (squadra_id is null or exists (select 1 from public.external_teams s where s.company_id = assistenza_lavorazioni.company_id and s.id = assistenza_lavorazioni.squadra_id))
);
create policy assistenza_lavorazioni_inserisci on public.assistenza_lavorazioni for insert to authenticated with check (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_lavorazioni.ticket_id and t.company_id = assistenza_lavorazioni.company_id)
  and (assigned_to is null or exists (select 1 from public.staff_permissions s where s.company_id = assistenza_lavorazioni.company_id and s.user_id = assistenza_lavorazioni.assigned_to))
  and (squadra_id is null or exists (select 1 from public.external_teams s where s.company_id = assistenza_lavorazioni.company_id and s.id = assistenza_lavorazioni.squadra_id))
);
create policy assistenza_lavorazioni_elimina on public.assistenza_lavorazioni for delete to authenticated using (
  company_id = (select public.get_my_company_id())
  and (select public.has_permission(auth.uid(), 'can_edit_tickets'))
  and not public.utente_sola_lettura(company_id)
  and exists (select 1 from public.tickets t where t.id = assistenza_lavorazioni.ticket_id and t.company_id = assistenza_lavorazioni.company_id)

);
create policy assistenza_lavorazioni_blocco on public.assistenza_lavorazioni as restrictive for all to authenticated using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));
