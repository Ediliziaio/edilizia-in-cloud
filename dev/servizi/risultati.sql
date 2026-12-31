-- Solo laboratorio locale, dopo contesto.sql.
begin;
create table if not exists eic_servizi.aperture (
 id uuid primary key, impresa uuid not null references public.companies on delete cascade,
 origine text not null, servizio text not null, data timestamptz not null default now(),
 richiesta uuid unique references public.eic_servizi_richieste on delete set null
);
revoke all on eic_servizi.aperture from public,anon,authenticated;
alter table eic_servizi.aperture add column if not exists riferimento uuid;
create index if not exists servizi_aperture_data on eic_servizi.aperture(data);
create or replace function public.servizi_per_te(azienda uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,eic_servizi as $$
 select coalesce(jsonb_agg(x || coalesce(stato.info,'{}'::jsonb) order by n) filter(where x is not null),'[]')
 from unnest(array['auto_credito','auto_enea','auto_contratto','auto_iban','auto_fornitore','auto_margine','auto_campagna','auto_visura']) with ordinality as a(evento,n)
 cross join lateral (select public.servizi_contesto(azienda,evento,null) x offset 0) as c
 left join lateral (
  select jsonb_build_object('pratica',r.id,'stato',r.stato) info
  from aperture ap join public.eic_servizi_richieste r on ap.richiesta=r.id
  where ap.impresa=azienda and r.impresa_id=azienda and ap.origine=a.evento and ap.riferimento=(x->>'fonte')::uuid and ap.servizio=x->>'servizio'
  and r.stato not in ('Rifiutata','Annullata','Rimborsata','Completata','Consegnata')
  order by r.creata desc limit 1
 ) stato on true
$$;
create or replace function public.servizi_apertura(azienda uuid, origine text, fonte uuid, visita uuid, pratica uuid default null)
returns void language plpgsql security definer set search_path=pg_catalog,eic_servizi as $$
declare s text;
begin
 s:=public.servizi_contesto(azienda,origine,fonte)->>'servizio';
 if s is null then raise insufficient_privilege;end if;
 if pratica is not null and not exists(select from public.eic_servizi_richieste r where r.id=pratica and r.impresa_id=azienda and r.autore=auth.uid() and r.dettagli->>'servizio'=s and r.creata>=now()-interval '10 minutes') then raise insufficient_privilege;end if;
 insert into aperture as a(id,impresa,origine,servizio,richiesta,riferimento) values(visita,azienda,origine,s,pratica,case when pratica is not null then fonte end)
 on conflict(id) do update set richiesta=excluded.richiesta,riferimento=excluded.riferimento where a.impresa=excluded.impresa and a.servizio=excluded.servizio and a.origine=excluded.origine and a.richiesta is null and excluded.richiesta is not null;
end $$;
create or replace function public.servizi_risultati(giorni integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,eic_servizi as $$
begin
 if auth.uid() is null or not coalesce(public.is_super_admin(auth.uid()),false) then raise insufficient_privilege;end if;
 if giorni is null or giorni not in (7,30,90) then raise invalid_parameter_value;end if;
 return (select coalesce(jsonb_agg(t order by inviate desc,aperte desc,origine),'[]') from (
 select a.origine,a.servizio,count(*) aperte,count(a.richiesta) inviate,
 count(*) filter(where r.stato in ('Completata','Consegnata')) concluse
 from aperture a left join public.eic_servizi_richieste r on r.id=a.richiesta
 where a.data>=now()-make_interval(days=>giorni) group by a.origine,a.servizio
 ) t);
end $$;
revoke all on function public.servizi_per_te(uuid),public.servizi_apertura(uuid,text,uuid,uuid,uuid),public.servizi_risultati(integer) from public,anon;
grant execute on function public.servizi_per_te(uuid),public.servizi_apertura(uuid,text,uuid,uuid,uuid),public.servizi_risultati(integer) to authenticated;
notify pgrst,'reload schema';
commit;
