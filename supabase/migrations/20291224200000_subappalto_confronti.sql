-- Riferimenti economici manuali separati da contratto, fatture e SAL.
-- Una nuova versione richiede il numero successivo: due editor non si sovrascrivono.
create table if not exists public.subappalto_confronti (
  company_id uuid not null references public.companies(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  contratto_id uuid not null references public.contratti_subappalto(id) on delete cascade,
  versione integer not null check (versione > 0),
  budget numeric(14,2) check (budget >= 0 and budget < 'Infinity'::numeric),
  offerta numeric(14,2) check (offerta >= 0 and offerta < 'Infinity'::numeric),
  motivo text not null check (length(btrim(motivo)) between 3 and 400),
  autore uuid not null default auth.uid(),
  inserito_il timestamptz not null default now(),
  primary key (contratto_id, versione)
);
create index if not exists subappalto_confronti_commessa on public.subappalto_confronti(company_id,order_id);
alter table public.subappalto_confronti enable row level security;
revoke all on public.subappalto_confronti from public, anon, authenticated;
grant select,insert(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
  on public.subappalto_confronti to authenticated;
drop policy if exists confronto_perimetro on public.subappalto_confronti;
create policy confronto_perimetro on public.subappalto_confronti as restrictive for all to authenticated
using (
  not (select public.utente_bloccato()) and public.puo_vedere_costi(company_id)
  and public.has_permission_for_company((select auth.uid()),'can_view_orders', company_id)
  and public.has_permission_for_company((select auth.uid()),'can_view_subappaltatori', company_id)
  and public.has_permission_for_company((select auth.uid()),'can_view_subappaltatori_amministrazione', company_id)
  and exists (select 1 from public.contratti_subappalto c join public.orders o on o.id=c.order_id and o.company_id=c.company_id
    where c.id=subappalto_confronti.contratto_id and c.company_id=subappalto_confronti.company_id and c.order_id=subappalto_confronti.order_id)
);
drop policy if exists confronto_lettura on public.subappalto_confronti;
create policy confronto_lettura on public.subappalto_confronti for select to authenticated using (true);
drop policy if exists confronto_scrittura on public.subappalto_confronti;
create policy confronto_scrittura on public.subappalto_confronti for insert to authenticated
with check (autore=(select auth.uid()) and public.has_permission_for_company((select auth.uid()),'can_edit_orders', company_id));
