begin;
do $$ begin
 if not exists(select from public.companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
end $$;
create table if not exists public.estere_revisioni (
 company_id uuid not null check(company_id='d3000000-0000-4000-a000-000000000001'),
 lotto text not null check(lotto ~ '^[0-9a-f]{64}$'),
 versione int not null check(versione>0),
 autore uuid not null default auth.uid(),
 istante timestamptz not null default clock_timestamp(),
 decisioni jsonb not null check(jsonb_typeof(decisioni)='array' and jsonb_array_length(decisioni) between 1 and 1000 and decisioni <@ '["chiarire","allegato","escluso","aperto"]'::jsonb),
 primary key(company_id,lotto,versione)
);
alter table public.estere_revisioni enable row level security;
revoke all on public.estere_revisioni from public,anon,authenticated;
grant select,insert(company_id,lotto,versione,decisioni) on public.estere_revisioni to authenticated;
drop policy if exists revisori on public.estere_revisioni;
create policy revisori on public.estere_revisioni for all to authenticated using(
 exists(select from public.estere_pilota p where p.company_id=estere_revisioni.company_id and p.operatore=auth.uid())
 and public.puo_gestire_documento_fiscale(company_id,'integrazione_beni_ue')
 and exists(select from public.companies c where c.id=estere_revisioni.company_id and c.billing_mode='native' and c.deleted_at is null)
);
notify pgrst,'reload schema';
commit;
