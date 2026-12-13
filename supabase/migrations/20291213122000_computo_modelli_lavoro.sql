-- Modelli di lavoro con costi riservati. Ogni salvataggio aggiunge una versione.
create table public.computo_modelli_lavoro (
 company_id uuid not null references public.companies(id) on delete cascade,
 nome text not null check (nome=btrim(nome) and char_length(nome) between 1 and 100),
 versione integer not null check (versione>0),
 contenuto jsonb not null check (
   jsonb_typeof(contenuto)='object' and contenuto ?& array['righe','misure']
   and jsonb_typeof(contenuto->'misure')='object'
   and jsonb_typeof(contenuto->'righe')='array'
   and jsonb_array_length(contenuto->'righe') between 1 and 200
   and octet_length(contenuto::text)<=524288),
 created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid(),
 primary key (company_id,nome,versione)
);
create unique index computo_modelli_nome_versione on public.computo_modelli_lavoro(company_id,lower(nome),versione desc);
alter table public.computo_modelli_lavoro enable row level security;
revoke all on public.computo_modelli_lavoro from public,anon,authenticated;
grant select,insert(company_id,nome,versione,contenuto) on public.computo_modelli_lavoro to authenticated;

create policy modelli_ufficio on public.computo_modelli_lavoro as restrictive for all to authenticated
using (
 (select auth.uid()) is not null and not (select public.utente_bloccato())
 and not (select public.e_solo_campo()) and not (select public.utente_e_cliente_esterno())
 and public.user_can_access_company(company_id)
 and public.has_permission_for_company((select auth.uid()),'can_view_preventivi',company_id)
 and public.has_permission_for_company((select auth.uid()),'can_view_costs',company_id)
 and public.has_permission_for_company((select auth.uid()),'can_view_margins',company_id)
 and exists(select 1 from public.resolve_company_feature(company_id,'preventivi_analisi_costi') f
   where f.is_enabled and f.access_level::text='enabled')
);
create policy modelli_leggi on public.computo_modelli_lavoro for select to authenticated using (true);
create policy modelli_salva on public.computo_modelli_lavoro for insert to authenticated with check (
 created_by=(select auth.uid()) and not public.utente_sola_lettura(company_id)
 and public.has_permission_for_company((select auth.uid()),'can_edit_preventivi',company_id)
);
create function private.verifica_versione_modello_lavoro() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.versione <> coalesce((select max(m.versione) from public.computo_modelli_lavoro m
   where m.company_id=new.company_id and lower(m.nome)=lower(new.nome)),0)+1 then
   raise exception 'Versione superata' using errcode='40001';
 end if;
 return new;
end $$;
revoke all on function private.verifica_versione_modello_lavoro() from public,anon,authenticated;
create trigger computo_modelli_versione before insert on public.computo_modelli_lavoro
for each row execute function private.verifica_versione_modello_lavoro();
