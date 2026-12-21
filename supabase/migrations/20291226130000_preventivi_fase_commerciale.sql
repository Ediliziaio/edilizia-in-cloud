-- Non aggiornare il payload del computo (revisioni) né quotes.status (firma).
create table public.preventivi_fasi (
  company_id uuid not null,
  computo_id uuid,
  quote_id uuid references public.quotes(id) on delete cascade,
  documento_id uuid generated always as (coalesce(computo_id, quote_id)) stored,
  fase text not null check (fase in ('automatico','pronto','inviato','trattativa','attesa')),
  check (num_nonnulls(computo_id, quote_id) = 1),
  foreign key (company_id, computo_id) references public.computo_preventivo_drafts(company_id,id) on delete cascade,
  primary key (company_id, documento_id)
);
alter table public.preventivi_fasi enable row level security;
revoke all on public.preventivi_fasi from public, anon, authenticated;
grant select, insert, update(fase) on public.preventivi_fasi to authenticated;
grant all on public.preventivi_fasi to service_role;

-- Le policy dei documenti applicano anche la visibilità per collaboratore.
create policy fase_visibile on public.preventivi_fasi for select to authenticated using (
  exists (select 1 from public.computo_preventivo_drafts d
          where d.company_id = preventivi_fasi.company_id and d.id = computo_id)
  or exists (select 1 from public.quotes q where q.company_id = preventivi_fasi.company_id
             and q.id = preventivi_fasi.quote_id and q.deleted_at is null)
);
create policy fase_inserisci on public.preventivi_fasi for insert to authenticated with check (
  not (select public.utente_bloccato()) and
  ((select public.has_role(auth.uid(),'super_admin')) or
   company_id in (select unnest(public.aziende_con_permesso('can_edit_preventivi'))))
  and (exists (select 1 from public.computo_preventivo_drafts d
               where d.company_id = preventivi_fasi.company_id and d.id = computo_id)
       or exists (select 1 from public.quotes q where q.company_id = preventivi_fasi.company_id
                  and q.id = preventivi_fasi.quote_id and q.deleted_at is null))
);
create policy fase_modifica on public.preventivi_fasi for update to authenticated using (
  not (select public.utente_bloccato()) and
  ((select public.has_role(auth.uid(),'super_admin')) or
   company_id in (select unnest(public.aziende_con_permesso('can_edit_preventivi'))))
  and (exists (select 1 from public.computo_preventivo_drafts d
               where d.company_id = preventivi_fasi.company_id and d.id = computo_id)
       or exists (select 1 from public.quotes q where q.company_id = preventivi_fasi.company_id
                  and q.id = preventivi_fasi.quote_id and q.deleted_at is null))
);
