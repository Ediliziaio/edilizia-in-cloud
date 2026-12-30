set local lock_timeout = '3s';
set local statement_timeout = '30s';
create table if not exists public.planimetrie_commenti (
  id uuid primary key default gen_random_uuid(),
  planimetria_id uuid not null references public.planimetrie(id) on delete cascade,
  versione integer not null check (versione > 0),
  autore uuid not null default auth.uid(),
  contesto text not null check (char_length(contesto) between 1 and 300),
  testo text not null check (char_length(btrim(testo)) between 1 and 1500),
  creato timestamptz not null default now()
);
create index if not exists planimetrie_commenti_ordine on public.planimetrie_commenti(planimetria_id,creato desc,id desc);
alter table public.planimetrie_commenti enable row level security;
revoke all on public.planimetrie_commenti from public, anon, authenticated;
grant select on public.planimetrie_commenti to authenticated;
grant insert (planimetria_id,versione,contesto,testo) on public.planimetrie_commenti to authenticated;

-- Il controllo sulla pianta applica anche i vincoli commerciali e i blocchi utente.
drop policy if exists commenti_legge on public.planimetrie_commenti;
create policy commenti_legge on public.planimetrie_commenti for select to authenticated using (
  exists (select 1 from public.planimetrie p where p.id=planimetria_id and p.deleted_at is null
          and p.company_id=(select public.get_my_company_id()))
);
drop policy if exists commenti_scrive on public.planimetrie_commenti;
create policy commenti_scrive on public.planimetrie_commenti for insert to authenticated with check (
  autore=(select auth.uid()) and exists (
    select 1 from public.planimetrie p where p.id=planimetria_id and p.deleted_at is null
      and p.versione_corrente=versione and p.company_id=(select public.get_my_company_id())
      and not public.utente_sola_lettura(p.company_id)
      and public.commercial_ancestor_access(p.company_id,to_jsonb(p),'edit')
  )
);
do $$
declare t text;
begin
  if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
    foreach t in array array['planimetrie','planimetrie_commenti'] loop
      if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
        execute format('alter publication supabase_realtime add table public.%I',t);
      end if;
    end loop;
  end if;
end $$;
