-- Pilota locale. Mappature per azienda, confrontate con il piano effettivo a ogni scrittura.
begin;
create table if not exists public.estere_piano(
 company_id uuid primary key references public.companies,
 conti jsonb not null, versione integer not null, autore uuid not null, aggiornato timestamptz not null default now());
alter table public.estere_piano enable row level security;
revoke all on public.estere_piano from public,anon,authenticated;

create or replace function public.estere_conti(p_company uuid,p_conti jsonb default null,p_versione int default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.estere_piano; v jsonb; validi int;
begin
 if p_company is distinct from public.get_my_company_id()
 or not exists(select from public.estere_pilota where company_id=p_company and operatore=auth.uid())
 or not exists(select from public.user_roles where user_id=auth.uid() and role='company_admin')
 then raise exception 'Accesso negato'; end if;
 if p_conti is not null then
 perform 1 from public.companies where id=p_company for update;
 end if;
 select * into m from public.estere_piano where company_id=p_company;
 v:=coalesce(p_conti,m.conti,'{}'::jsonb);
 select count(distinct a.id) into validi from (values ('fornitore','passivo'),('banca','attivo'),('commissioni','costo'),('perdite','costo'),('utili','ricavo')) r(ruolo,natura)
 join public.contabilita_conti a on a.company_id=p_company and a.id::text=v->>r.ruolo and a.attivo and a.movimentabile and a.natura=r.natura;
 if p_conti is not null then
 if validi<>5 or (select count(*) from jsonb_object_keys(v))<>5 then raise exception 'Conti mancanti, duplicati o incompatibili';end if;
 if p_versione is distinct from coalesce(m.versione,0) then raise exception 'Piano modificato da un altro operatore'; end if;
 insert into public.estere_piano(company_id,conti,versione,autore) values(p_company,v,1,auth.uid())
 on conflict(company_id) do update set conti=excluded.conti,versione=estere_piano.versione+1,autore=auth.uid(),aggiornato=now() returning * into m;
 end if;
 return jsonb_build_object('versione',coalesce(m.versione,0),'valido',validi=5,'conti',v,
 'opzioni',(select jsonb_agg(jsonb_build_object('id',id,'nome',codice||' · '||descrizione,'natura',natura) order by codice)
 from public.contabilita_conti where company_id=p_company and attivo and movimentabile));
end $$;
revoke all on function public.estere_conti(uuid,jsonb,int) from public,anon;
grant execute on function public.estere_conti(uuid,jsonb,int) to authenticated;
commit;
