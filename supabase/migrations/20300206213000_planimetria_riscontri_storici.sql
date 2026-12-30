-- Annotazioni di verifica separate dalle misure e dagli importi originali.
set local lock_timeout='3s';
create table if not exists public.planimetria_riscontri_storici(
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  order_id uuid not null references public.orders(id) on delete cascade,
  riga_id uuid not null,
  planimetria_id uuid not null,
  versione integer not null check(versione>0),
  chiave text not null check(length(chiave) between 1 and 1024),
  motivazione text not null check(length(trim(motivazione)) between 8 and 500),
  confermato boolean not null,
  autore uuid not null default auth.uid(),
  creato timestamptz not null default clock_timestamp()
);
create index if not exists riscontri_per_commessa on public.planimetria_riscontri_storici(company_id,order_id,planimetria_id,creato desc);
alter table public.planimetria_riscontri_storici enable row level security;
revoke all on public.planimetria_riscontri_storici from public,anon,authenticated;
grant select on public.planimetria_riscontri_storici to authenticated;
grant insert(company_id,order_id,riga_id,planimetria_id,versione,chiave,motivazione,confermato)
 on public.planimetria_riscontri_storici to authenticated;
drop policy if exists riscontro_leggi on public.planimetria_riscontri_storici;
create policy riscontro_leggi on public.planimetria_riscontri_storici for select to authenticated using(
 company_id=(select public.get_my_company_id())
 and exists(select from public.orders o where o.id=planimetria_riscontri_storici.order_id
   and o.company_id=planimetria_riscontri_storici.company_id)
 and exists(select from public.planimetrie p where p.id=planimetria_riscontri_storici.planimetria_id
   and p.order_id=planimetria_riscontri_storici.order_id and p.company_id=planimetria_riscontri_storici.company_id and p.deleted_at is null)
 and exists(select from public.order_items i where i.id=planimetria_riscontri_storici.riga_id and i.order_id=planimetria_riscontri_storici.order_id)
);
drop policy if exists riscontro_aggiungi on public.planimetria_riscontri_storici;
create policy riscontro_aggiungi on public.planimetria_riscontri_storici for insert to authenticated with check(
 company_id=(select public.get_my_company_id()) and autore=(select auth.uid())
 and not public.utente_sola_lettura(company_id)
 and public.has_permission_for_company((select auth.uid()),'can_edit_orders',company_id)
 and exists(select from public.orders o join public.order_items i on i.order_id=o.id
   where o.id=planimetria_riscontri_storici.order_id and o.company_id=planimetria_riscontri_storici.company_id
   and i.id=planimetria_riscontri_storici.riga_id and public.commercial_ancestor_access(o.company_id,to_jsonb(o),'edit'))
 and exists(select from public.planimetrie p join public.planimetrie_versioni v on v.planimetria_id=p.id and v.company_id=p.company_id
   where p.id=planimetria_riscontri_storici.planimetria_id and p.order_id=planimetria_riscontri_storici.order_id
   and p.company_id=planimetria_riscontri_storici.company_id and p.deleted_at is null and v.numero=planimetria_riscontri_storici.versione
   and jsonb_typeof(v.quantita->planimetria_riscontri_storici.chiave->'valore')='number'
   and public.commercial_ancestor_access(p.company_id,to_jsonb(p),'edit'))
);
